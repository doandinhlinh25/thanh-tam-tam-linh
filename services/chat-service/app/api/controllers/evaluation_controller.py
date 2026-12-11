"""Course-scoped AI evaluation management. Execution advances only on authorized POSTs."""

import asyncio
from uuid import uuid4

from fastapi import APIRouter, Depends, Query, Request, Response

from app.api.controllers.feedback_review_controller import OperationsRoute
from app.core.exceptions import (
    AppBaseException,
    ForbiddenException,
)
from app.dependencies import _session_cookie, get_uow
from app.domain.value_objects.tenant_context import TenantContext
from app.integrations.auth_actor_delegation.context import DelegationIssueContext
from app.repositories.mongodb.evaluation_repository import (
    EvaluationRepository,
    public_run,
    public_set,
)
from app.schemas.evaluation import AdvanceRun, CreateSet, StartRun, UpdateSet
from app.services.evaluation_authorization import evaluation_scope
from app.services.evaluation_export import export_run
from app.services.evaluation_metrics import score_case
from app.services.evaluation_runtime import LiveEvaluationRuntime
from app.services.feedback_review_service import ReportingUnavailable

router = APIRouter(
    prefix="/api/v1/tenants/{tenant_id}",
    route_class=OperationsRoute,
    tags=["Evaluation"],
)
_UOW = Depends(get_uow)


def enabled(request):
    if not getattr(request.app.state.settings, "EVALUATION_MANAGEMENT_ENABLED", False):
        error = ForbiddenException("Evaluation management is disabled")
        error.error_code = "FEATURE_DISABLED"
        raise error


def envelope(data):
    return {"successful": True, "data": data, "error": None}


async def recheck(request, tenant, course, original, *, write=False):
    current = await evaluation_scope(request, tenant, course, write=write)
    if (
        current["actorId"] != original["actorId"]
        or current["scopeFingerprint"] != original["scopeFingerprint"]
    ):
        raise ForbiddenException("Evaluation authorization changed")


async def scoped_row(request, tenant, identifier, repo, *, kind, write=False):
    # Resolve trusted actor/tenant before fetching any identifier.
    enabled(request)
    scope = await evaluation_scope(request, tenant, write=write)
    row = await (
        repo.get_set(tenant, identifier)
        if kind == "set"
        else repo.get_run(tenant, identifier)
    )
    if row["courseId"] not in {c["id"] for c in scope["courses"]}:
        from app.core.exceptions import NotFoundException

        raise NotFoundException("Evaluation resource not found")
    # Use an exact-course scope so unrelated course changes cannot alter a proof.
    scope = await evaluation_scope(request, tenant, row["courseId"], write=write)
    return row, scope


@router.get("/evaluation-sets")
async def list_sets(
    request: Request,
    tenant_id: str,
    q: str = "",
    courseId: str | None = None,
    page: int = Query(1, ge=1, le=10000),
    pageSize: int = Query(20, ge=1, le=100),
    uow=_UOW,
):
    enabled(request)
    scope = await evaluation_scope(request, tenant_id, courseId)
    result = await EvaluationRepository(uow).page(
        "sets", tenant_id, [c["id"] for c in scope["courses"]], page, pageSize, q=q
    )
    await recheck(request, tenant_id, courseId, scope)
    return envelope(result)


@router.post("/evaluation-sets", status_code=201)
async def create_set(request: Request, tenant_id: str, payload: CreateSet, uow=_UOW):
    enabled(request)
    scope = await evaluation_scope(request, tenant_id, payload.courseId, write=True)
    row = await EvaluationRepository(uow).create_set(
        tenant_id, scope["actorId"], payload, request.headers.get("idempotency-key", "")
    )
    await recheck(request, tenant_id, row["courseId"], scope, write=True)
    return envelope(public_set(row))


@router.get("/evaluation-sets/{set_id}")
async def get_set(request: Request, tenant_id: str, set_id: str, uow=_UOW):
    row, scope = await scoped_row(
        request, tenant_id, set_id, EvaluationRepository(uow), kind="set"
    )
    await recheck(request, tenant_id, row["courseId"], scope)
    return envelope(public_set(row))


@router.put("/evaluation-sets/{set_id}")
async def update_set(
    request: Request, tenant_id: str, set_id: str, payload: UpdateSet, uow=_UOW
):
    repo = EvaluationRepository(uow)
    row, scope = await scoped_row(
        request, tenant_id, set_id, repo, kind="set", write=True
    )
    result = await repo.update_set(tenant_id, set_id, payload)
    await recheck(request, tenant_id, row["courseId"], scope, write=True)
    return envelope(public_set(result))


@router.delete("/evaluation-sets/{set_id}", status_code=204)
async def delete_set(
    request: Request,
    tenant_id: str,
    set_id: str,
    revision: int = Query(..., ge=1),
    uow=_UOW,
):
    repo = EvaluationRepository(uow)
    row, scope = await scoped_row(
        request, tenant_id, set_id, repo, kind="set", write=True
    )
    await repo.delete_set(tenant_id, set_id, revision)
    await recheck(request, tenant_id, row["courseId"], scope, write=True)
    return Response(status_code=204)


@router.post("/evaluation-sets/{set_id}/runs", status_code=202)
async def start_run(
    request: Request, tenant_id: str, set_id: str, payload: StartRun, uow=_UOW
):
    repo = EvaluationRepository(uow)
    row, scope = await scoped_row(
        request, tenant_id, set_id, repo, kind="set", write=True
    )
    LiveEvaluationRuntime(request.app.state).ready()
    await require_chat_permission(request, tenant_id, row["courseId"], scope["actorId"])
    result = await repo.start(
        tenant_id,
        scope["actorId"],
        row,
        payload.setRevision,
        request.headers.get("idempotency-key", ""),
    )
    await recheck(request, tenant_id, row["courseId"], scope, write=True)
    return envelope(public_run(result))


@router.get("/evaluation-runs")
async def list_runs(
    request: Request,
    tenant_id: str,
    courseId: str | None = None,
    setId: str | None = None,
    page: int = Query(1, ge=1, le=10000),
    pageSize: int = Query(20, ge=1, le=100),
    uow=_UOW,
):
    enabled(request)
    scope = await evaluation_scope(request, tenant_id, courseId)
    result = await EvaluationRepository(uow).page(
        "runs",
        tenant_id,
        [c["id"] for c in scope["courses"]],
        page,
        pageSize,
        set_id=setId,
    )
    await recheck(request, tenant_id, courseId, scope)
    return envelope(result)


@router.get("/evaluation-runs/{run_id}")
async def get_run(request: Request, tenant_id: str, run_id: str, uow=_UOW):
    row, scope = await scoped_row(
        request, tenant_id, run_id, EvaluationRepository(uow), kind="run"
    )
    await recheck(request, tenant_id, row["courseId"], scope)
    return envelope(public_run(row))


async def require_chat_permission(request, tenant, course, actor):
    client = getattr(request.app.state, "tenant_authorization_client", None)
    if client is None:
        raise ReportingUnavailable("Chat authorization is unavailable")
    result = await client.check_course(
        tenant_id=tenant,
        course_id=course,
        action="chat:ask",
        session_cookie=_session_cookie(request),
    )
    if result.data.user_id != actor or result.data.tenant_id != tenant:
        raise ReportingUnavailable("Invalid chat authorization response")


@router.post("/evaluation-runs/{run_id}/advance")
async def advance_run(
    request: Request, tenant_id: str, run_id: str, payload: AdvanceRun, uow=_UOW
):
    repo = EvaluationRepository(uow)
    row, scope = await scoped_row(
        request, tenant_id, run_id, repo, kind="run", write=True
    )
    runtime = LiveEvaluationRuntime(request.app.state)
    runtime.ready()
    await require_chat_permission(request, tenant_id, row["courseId"], scope["actorId"])
    row, token = await repo.claim(
        tenant_id,
        run_id,
        payload.expectedIndex,
        request.app.state.settings.EVALUATION_DAILY_CASE_LIMIT,
    )
    if token is None:
        await recheck(request, tenant_id, row["courseId"], scope, write=True)
        return envelope(public_run(row))
    question = row["cases"][payload.expectedIndex]["question"]
    delegation = DelegationIssueContext(
        tenant_id=tenant_id,
        course_id=row["courseId"],
        actor_user_id=scope["actorId"],
        request_id=str(uuid4()),
        session_cookie=_session_cookie(request),
        csrf_token=request.headers["x-csrf-token"],
    )
    context = TenantContext(
        tenant_id=tenant_id,
        user_id=scope["actorId"],
        course_id=row["courseId"],
        request_id=delegation.request_id,
    )
    try:
        result = await runtime.run(question, context, delegation)
        # Never persist a newly generated answer after membership/role revocation.
        await recheck(request, tenant_id, row["courseId"], scope, write=True)
    except (Exception, asyncio.CancelledError) as error:
        code = (
            "CASE_INTERRUPTED"
            if isinstance(error, asyncio.CancelledError)
            else "CASE_TIMEOUT"
            if isinstance(error, TimeoutError)
            else "EVALUATION_CASE_FAILED"
        )
        known = getattr(error, "error_code", getattr(error, "code", None))
        if known in {
            "SESSION_INVALID",
            "ACCESS_DENIED",
            "FORBIDDEN",
            "DEPENDENCY_UNAVAILABLE",
            "LLM_PROVIDER_UNAVAILABLE",
            "LLM_PROVIDER_RATE_LIMITED",
            "LLM_UPSTREAM_TIMEOUT",
            "LLM_PROVIDER_AUTH_FAILED",
        }:
            code = known
        result = {"status": "error", "errorCode": code, "answer": None}
        result["metrics"] = score_case(question, result)
        if isinstance(error, (asyncio.CancelledError, AppBaseException)):
            await repo.finish(tenant_id, run_id, token, result)
            raise
    result["metrics"] = score_case(question, result)
    final = await repo.finish(tenant_id, run_id, token, result)
    await recheck(request, tenant_id, row["courseId"], scope, write=True)
    return envelope(public_run(final))


@router.post("/evaluation-runs/{run_id}/cancel")
async def cancel_run(request: Request, tenant_id: str, run_id: str, uow=_UOW):
    repo = EvaluationRepository(uow)
    row, scope = await scoped_row(
        request, tenant_id, run_id, repo, kind="run", write=True
    )
    final = await repo.cancel(tenant_id, run_id)
    await recheck(request, tenant_id, row["courseId"], scope, write=True)
    return envelope(public_run(final))


@router.get("/evaluation-runs/{run_id}/export")
async def export_result(
    request: Request,
    tenant_id: str,
    run_id: str,
    format: str = Query("json", pattern="^(json|csv)$"),
    uow=_UOW,
):
    row, scope = await scoped_row(
        request, tenant_id, run_id, EvaluationRepository(uow), kind="run"
    )
    body = export_run(public_run(row), format)
    await recheck(request, tenant_id, row["courseId"], scope)
    return Response(
        body,
        media_type="application/json"
        if format == "json"
        else "text/csv; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="evaluation-{run_id}.{format}"',
            "X-Content-Type-Options": "nosniff",
        },
    )
