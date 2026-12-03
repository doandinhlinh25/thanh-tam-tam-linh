# RET-REVERIFY-06C — Targeted Within-Grace Request Draining Re-verification

## 1. Executive summary

**Verdict: RET-REVERIFY-06C COMPLETE — BOUNDED WITHIN-GRACE DRAINING VERIFIED — WAITING FOR REVIEW.**

The corrected client completed its 5-second control request and the one valid primary request with the expected HTTP 200 response and complete 41-byte synthetic body. The primary request was directly observed active before Compose stop. SIGTERM was initiated about 0.44 seconds after the server workload-start marker; the workload completed about 4.56 seconds after stop, well inside Uvicorn's configured 15-second graceful timeout. The client reported no connect/read/total timeout, verified exact Content-Length and exact body, and then observed EOF on the same active connection. FastAPI application cleanup and ASGI lifespan shutdown completed. Compose stop returned 0 after about 5.016 seconds; Docker recorded SIGTERM and container exit 143, with OOM false.

The exit 143 is consistent with the installed Uvicorn 0.54.0 signal capture/restore/re-raise behavior after the server shutdown sequence. It is not evidence of failed cleanup by itself. No implementation defect was confirmed.

The first primary attempt was INVALID SYNC because the host poller counted earlier control markers. It did not send SIGTERM; it was not counted as a pass. The single allowed corrected rerun used start/completion marker counts relative to a pre-launch baseline and passed. Two preflight launches also failed before serving due temporary harness configuration/import-path issues; both task-owned Compose resources were cleaned. No repository runtime files were changed.

## 2. Scope and previous finding

This was verification-only. No production source, test, config, Dockerfile/Compose, dependency, contract, ADR, historical report, or implementation documentation was modified. No real Chat, Document, Tenant/Auth, database, vector, LLM, collector, or external telemetry service was called. OTLP remained disabled. No full test suite was run.

Prior C-01 had a 5-second workload but about 4.008-second client read timeout and therefore lacked complete client response evidence. This task directly addresses that verification gap.

Disposition:
- RET-QE06B-001: RESOLVED FOR OBSERVED DEFAULT IDLE PATH, preserved as required; this targeted run adds in-flight evidence without changing the finding's broader scope.
- RET-QE06C-001: evidence supports RESOLVED BY CORRECTED VERIFICATION; disposition is proposed and awaits user review.
- NORMAL BOUNDED IN-FLIGHT DRAINING: VERIFIED for the synthetic 5-second request and this local Docker topology.
- REAL RETRIEVAL WORKLOAD SHUTDOWN: NOT TESTED.

## 3. Git, worktree and artifact inventory

- Worktree: D:/Software Engineer/thanh-tam-tam-linh-retrieval
- Branch: feat/retrieval-service-mvp
- HEAD: fa481e1abad589512f52ad58c44977eac2a8496b
- The branch and expected HEAD matched before runtime operations. No checkout/reset/fetch/pull or branch operation occurred.
- Four worktrees were present: main Chat persistence (caf6f0d), docs (e94d6a6), Chat authorization (bf9e5cb), and Retrieval (fa481e1). Other worktrees were not accessed for mutation.
- Git-visible pre-run inventory covered 162 relevant paths: 63 tracked (including repository guidance) and 99 pre-existing untracked artifacts across Retrieval source/tests/docs, OpenAPI, ADR, reports and handoffs. A separate recursive physical SHA-256 manifest contained 3,468 relevant files, including ignored/generated files. Existing untracked work was preserved.
- Service-local ignored coverage artifacts were fingerprinted separately: .coverage = 122,880 bytes, SHA-256 6AE68D5833087B69E360B4BE209B98E31F75431BC9B8AC7E7D3DC2EFC9E8A012; coverage.json = 125,715 bytes, SHA-256 60D1E2D49DA72877F121D49301EEC9CB3C333FE6B721AF1C2C4130748A45C44B.
- Post-run comparison found no changed or missing pre-run manifest entries. Only this report and its handoff were added. Coverage hashes are unchanged.
- Final Git state is recorded below.

Previous software baseline from RET-FIX-06B-OBS (403 tests, 94.36% statement coverage, 87.76% branch coverage) was not rerun and is not claimed as a current test result.

## 4. Docker image provenance and effective runtime

Docker client/engine 29.7.2, Compose 5.4.0, context desktop-linux; Linux/amd64.

Reused image retrieval-service:ret-fix06b-obs-9d8514746635, image ID:
sha256:0daecc47377d60dc04def93b4b6efbb19f76c8aa9104e00b15896eb15cce6e0e

Installed versions: Python 3.13.7, Uvicorn 0.54.0, FastAPI 0.165.0, Starlette 1.10.0. These versions matched the accepted image baseline and lockfile evidence. The following image source hashes matched the worktree:
- app/server.py: d8fd399b54d09ccbb923c5d773d36a0e34b81cdddfad2dfc114c890b53bc3471
- app/main.py: b0913b33cde7432672782a50b0da4a5f7c7865d4339641d4e594638231981399
- app/core/config.py: 2e12582fb5a1d8fbf2e0db0041067dc5ad7f9af19f39e26ea6a613a84dac489d
- app/observability/tracing.py: fda6af936675c4b7f3ad96177f40d6aed538d9bac7a98eb47c23bb44b4d0ca5
- app/observability/logging.py: afa1de1f1cde18b9c5975d717f5c1a0dcf8c00b10e113d8500a395518628b661

The successful container used that image ID, UID/GID 10001, read-only root filesystem, init enabled, cap-drop ALL, no-new-privileges, 1 CPU, 512 MiB memory, PID limit 128, and no published host port. Compose used the internal retrieval_private network, whose repository definition is internal. Effective bind was 0.0.0.0:8002; Uvicorn graceful timeout 15s; container stop grace 30s. OTLP endpoint was empty. No image rebuild or pull was performed.

Two temporary startup attempts are disclosed: first the override inherited canonical retrieval-service:infra-test and failed to import the app; second used the approved image but the temporary script's import path omitted /app. Both failed before test probes and were cleaned. The override was corrected outside the repository, then the successful runtime's inspected image ID matched the approved image.

## 5. Source inspection

Repository evidence:
- services/retrieval-service/app/server.py:7-28 launches one Uvicorn worker with lifespan enabled and settings-driven graceful timeout.
- services/retrieval-service/app/core/config.py:28-41 sets 15-second graceful timeout, 2.5-second force-flush timeout, 3.5-second telemetry shutdown timeout, and 5-second safety margin.
- services/retrieval-service/app/main.py:73-142 performs tracing cleanup in lifespan finally and logs completed/cancelled/failed outcomes.
- services/retrieval-service/app/observability/tracing.py:142-162 logs NoOp/disabled cleanup as skipped and NOT_REQUIRED. OTLP-enabled path was not exercised.
- services/retrieval-service/compose.infrastructure-test.yaml:9,28-40 defines init, expose without host publication, read-only root, dropped capabilities, resource limits, and 30-second stop grace; the retrieval_private network is internal.
- services/retrieval-service/app/api/routes/observability.py:8-11 defines /internal/metrics. The first smoke probe incorrectly asked for /metrics and got 404; corrected smoke used the actual route and passed.

Actual installed Uvicorn 0.54.0 source was inspected in the pinned image:
- uvicorn/server.py:281-311 closes listeners/connections, waits up to the configured graceful timeout, cancels tasks after timeout, then invokes lifespan shutdown.
- uvicorn/server.py:331-356 captures the signal, restores original handlers, then raises the captured signal. This explains exit 143 in the observed topology.
- uvicorn/protocols/http/h11_impl.py:254-260 registers request tasks; :336-345 disables keep-alive on active cycles during shutdown; :409-435 handles ASGI task completion and fallback errors.
The successful request completed before the graceful timeout, so the timeout/cancellation path was not entered.

## 6. Corrected diagnostic harness and timeout validation

The harness was temporary under the system TEMP directory, not mounted from the repository. The retrieval container used a temporary Python ASGI wrapper around the actual app. It forwarded all production HTTP paths to the app and forwarded lifespan messages unchanged while observing outbound lifespan messages. Only the fixed diagnostic path was intercepted. The fixed request required one synthetic bearer credential, read a synthetic body, waited cooperatively for 5 seconds, and returned a fixed 200 response. It did not create actor authorization, retrieval evidence, a Document call, or a production endpoint.

Client used Python standard-library raw sockets; no dependency was added:
- connect timeout 3 seconds, applied to socket.create_connection only;
- after connection, read timeout explicitly set to 45 seconds;
- total deadline 50 seconds from monotonic start, checked before every blocking read;
- no shared 4-second timeout, HTTPX hidden timeout, pool timeout, or retry;
- response parser required HTTP status, Content-Length, exact full body length and exact expected bytes;
- primary client then made a bounded post-response read and observed EOF on the same connection.

The normal control completed in 5.011512s, with status 200, Content-Length 41 and exact body. No timeout or truncation occurred. This is the control evidence that the corrected client can wait beyond the former ~4-second defect.

The actual temporary harness listing is included in the appendix below. The synthetic bearer value is omitted; the runtime.env file was deleted during cleanup.

## 7. Runtime matrix and primary timeline

| Check | Result | Evidence |
|---|---|---|
| R-01 corrected client control | PASS | Request completed 5.011512s; status 200; length 41; body exact; no deadline expiry. |
| R-02 fail-closed smoke | PASS after correcting route path | live 200; ready 503; internal metrics 200; missing/invalid bearer 401 SERVICE_UNAUTHENTICATED; valid bearer + valid search 503 ACTOR_VERIFICATION_UNAVAILABLE. No search success/evidence. |
| R-03 active request at stop | PASS | New-run marker counts changed from started=2/completed=2 to started=3/completed=2. Server emitted DIAG_WORKLOAD_STARTED and WAITING; no completion marker existed before stop. |
| R-04 complete response | PASS | Client received HTTP 200, Content-Length 41, exact expected synthetic body; completion after 5.026808s; no timeout; no truncation. |
| R-05 same active connection | PASS for this HTTP/1.1 path | Same socket delivered complete response, then observed EOF during shutdown. |
| R-06 application lifecycle | PASS, OTLP disabled | application_shutdown_started → telemetry shutdown started/skipped (noop_provider, not_required) → application_shutdown_completed; ASGI lifespan.shutdown.complete observed. |
| R-07 container termination | PASS, bounded | Compose stop exit 0, ~5016.36 ms; Docker event kill signal 15 → stop → die exit 143; OOMKilled false, State.Error empty. |
| R-08 privacy | PASS for this run | Explicit scan of retrieval/client logs for bearer token and synthetic query/tenant/course/actor/raw-body sentinels found no matches. Values are not reproduced here. |
| R-09 cleanup/integrity | PASS | Task containers/networks/temp files removed; pre-run manifest unchanged; only two docs added. |

UTC primary sequence:
- Client request sent: 2026-11-28 14:31:07.898200.
- Server workload started: 14:31:07.922806; waiting marker: 14:31:07.923765.
- Host observed the new active marker at 14:31:08.347853; Compose stop invocation began at 14:31:08.365114. The workload had run about 0.442s, leaving about 4.56s of its fixed 5-second sleep.
- Workload completed: 14:31:12.924045 (about 5.0012s after its own start and about 4.559s after stop invocation).
- Response started/completed server-side: 14:31:12.924710 / 14:31:12.924919.
- Client received response headers/body completion: 14:31:12.924830 / 14:31:12.924918. Client-reported total duration: 5.026808s.
- Lifespan shutdown began at 14:31:13.006876; telemetry NoOp cleanup skipped at 14:31:13.017133; application shutdown completed at 14:31:13.019092; ASGI lifespan shutdown complete observed at 14:31:13.027536.
- Docker container finished at 14:31:13.077553. Compose stop command returned in 5.016s. Event timestamps and process clocks are treated at their recorded precision; no sub-millisecond causal inference is required.

Docker also recorded one healthcheck exec exiting 1 after listener shutdown began. This is consistent with the liveness probe running against a service stopping; the in-flight diagnostic request completed and the app/lifespan then completed. It is not counted as the client request or as a retrieval failure.

## 8. Invalid attempts and previous C-02

- Prior C-01 from RET-VERIFY-06C remains invalid because its client read deadline preceded the 5-second workload.
- This task's first primary launch did not stop the container: marker polling counted old control markers. It completed normally and is INVALID SYNC. The corrected single rerun used per-run marker-count deltas and did send stop while the new request was active.
- Initial smoke used /metrics (404); source inspection established /internal/metrics. Corrected smoke passed. No production route was changed.
- Two startup attempts described above terminated before application readiness and did not execute control or primary probes.
- Previous C-02 over-grace 25-second scenario remains PRESERVED as previously verified; it was not rerun.

## 9. Cleanup, artifacts and final Git state

The task-owned Compose project was stopped with its configured 30-second grace and brought down without volumes or image removal. Explicit task client container was removed. Final checks found zero containers and zero networks with this project prefix; no diagnostic process remained. A redundant post-cleanup log archival command referenced an earlier startup container ID and returned no-such-object; the successful primary command had already captured the relevant runtime markers, client result, sentinel scan, and bounded Docker events before cleanup, so this did not remove primary evidence. Temporary harness and synthetic runtime.env were removed after copying the sanitized harness listing into this report. The temporary project environment was process-local; no persistent user environment variable was changed.

Post-run SHA comparison: all 3,468 pre-run physical manifest entries are present and unchanged; coverage file hashes are unchanged; exactly two permitted documentation files were added. git diff --check returned 0; the two untracked docs were separately checked for trailing whitespace. No tests were rerun.

Final Git:
- Branch/HEAD unchanged: feat/retrieval-service-mvp @ fa481e1abad589512f52ad58c44977eac2a8496b.
- Existing RET deliverables remain untracked and preserved.
- New files only: docs/reports/2026-11-28/2026-11-28-ret-reverify-06c.md and docs/handoffs/2026-11-28-ret-reverify-06c.md.
- No commit, push, PR, merge, deployment, or implementation change.

## 10. Findings, gates and recommended next action

No confirmed production defect was found in this bounded synthetic, OTLP-disabled, local Docker scenario. Proposed disposition for RET-QE06C-001 is RESOLVED BY CORRECTED VERIFICATION, pending review. RET-QE06B-001 remains RESOLVED FOR OBSERVED DEFAULT IDLE PATH only.

Keep all broader gates:
- TARGET DEPLOYMENT GATE: OPEN
- RETRIEVAL RUNTIME READINESS: BLOCKED
- PRODUCTION ACTOR DELEGATION: BLOCKED
- DOCUMENT PROVIDER CONTRACT: BLOCKED
- REAL RUNTIME E2E: NOT TESTED
- RET-REV02-02: OPEN
- TARGET METRICS ACL: PENDING
- OTLP ACTIVATION GATE: NOT SATISFIED
- OTLP-ENABLED SHUTDOWN: NOT TESTED
- REAL RETRIEVAL WORKLOAD SHUTDOWN: NOT TESTED
- DISTRIBUTED CANCELLATION: NOT TESTED
- WORST-CASE SHUTDOWN: NOT VERIFIED

Recommended next action: user review this targeted evidence and decide whether to accept the bounded within-grace finding disposition. No RET-VERIFY-06D or RET-COOK-07/08 is started.

## Appendix A — Temporary diagnostic ASGI wrapper (sanitized)
```python
import sys
if "/app" not in sys.path: sys.path.insert(0, "/app")
import asyncio, hmac, json
from datetime import datetime, timezone
import uvicorn
from app.core.config import get_settings
from app.main import app as production_app
from app.observability.logging import configure_logging
EXPECTED_BODY=b"synthetic-within-grace-response-complete\n"
DIAG_PATH="/__diag__/workload/within-grace"
settings=get_settings()
token=settings.chat_to_retrieval_service_token.get_secret_value()
def emit(event, **fields):
    print("DIAG_EVENT "+json.dumps({"event":event,"timestamp_utc":datetime.now(timezone.utc).isoformat(),**fields},separators=(",",":")),flush=True)
class DiagnosticASGI:
    async def __call__(self, scope, receive, send):
        if scope["type"]=="lifespan":
            async def observe(message):
                if message.get("type","").startswith("lifespan."): emit("ASGI_LIFESPAN_OUTBOUND",message_type=message["type"])
                await send(message)
            await production_app(scope,receive,observe)
            return
        if scope["type"]!="http" or scope.get("path")!=DIAG_PATH:
            await production_app(scope,receive,send); return
        body=bytearray()
        while True:
            message=await receive()
            if message["type"]=="http.disconnect":
                emit("DIAG_CLIENT_DISCONNECT_BEFORE_WORK",outcome="disconnected"); return
            body.extend(message.get("body",b""))
            if not message.get("more_body",False): break
        auth=[v for k,v in scope.get("headers",[]) if k.lower()==b"authorization"]
        expected=b"Bearer "+token.encode("ascii")
        if len(auth)!=1 or not hmac.compare_digest(auth[0],expected) or not body:
            emit("DIAG_AUTH_REJECTED",outcome="rejected")
            payload=b"diagnostic authorization rejected\n"
            await send({"type":"http.response.start","status":401,"headers":[(b"content-type",b"text/plain"),(b"content-length",str(len(payload)).encode())]})
            await send({"type":"http.response.body","body":payload,"more_body":False}); return
        emit("DIAG_WORKLOAD_STARTED",duration_seconds=5,request_body_bytes=len(body))
        try:
            emit("DIAG_WORKLOAD_WAITING",outcome="waiting")
            await asyncio.sleep(5)
            emit("DIAG_WORKLOAD_COMPLETED",outcome="completed")
            await send({"type":"http.response.start","status":200,"headers":[(b"content-type",b"text/plain"),(b"content-length",str(len(EXPECTED_BODY)).encode()),(b"connection",b"keep-alive")]})
            emit("DIAG_RESPONSE_STARTED",status=200,content_length=len(EXPECTED_BODY))
            await send({"type":"http.response.body","body":EXPECTED_BODY,"more_body":False})
            emit("DIAG_RESPONSE_COMPLETED",outcome="completed")
        except asyncio.CancelledError:
            emit("DIAG_WORKLOAD_CANCELLED",outcome="cancelled"); raise
        finally: emit("DIAG_HANDLER_FINALIZER_COMPLETED",outcome="completed")
configure_logging(settings.log_level)
uvicorn.run(DiagnosticASGI(),host=settings.retrieval_http_host,port=settings.retrieval_http_port,workers=1,http="h11",h11_max_incomplete_event_size=settings.retrieval_http_h11_max_incomplete_event_size,limit_concurrency=settings.retrieval_http_max_concurrency,backlog=settings.retrieval_http_backlog,timeout_keep_alive=settings.retrieval_http_keepalive_seconds,timeout_graceful_shutdown=settings.retrieval_http_graceful_shutdown_seconds,proxy_headers=False,access_log=False,server_header=False,date_header=False,use_colors=False,log_config=None,lifespan="on")



```

## Appendix B — Temporary raw-socket client

```python
import json, os, socket, sys, time
from datetime import datetime, timezone
from urllib.error import HTTPError
from urllib.request import Request, urlopen
HOST="retrieval"; PORT=8002; TOKEN=os.environ["CHAT_TO_RETRIEVAL_SERVICE_TOKEN"]
BODY=json.dumps({"query":"RET06C_QUERY_SENTINEL","tenant_id":"RET06C_TENANT_SENTINEL","course_id":"RET06C_COURSE_SENTINEL","actor_user_id":"RET06C_ACTOR_SENTINEL","raw_body":"RET06C_RAW_BODY_SENTINEL"},separators=(",",":")).encode()
EXPECTED_BODY=b"synthetic-within-grace-response-complete\n"
CONNECT_TIMEOUT=3.0; READ_TIMEOUT=45.0; TOTAL_DEADLINE=50.0
def utc(): return datetime.now(timezone.utc).isoformat()
def smoke():
    base=f"http://{HOST}:{PORT}"; result={}
    for path in ("/health/live","/health/ready","/internal/metrics"):
        try:
            with urlopen(base+path,timeout=3) as r: result[path]=r.status
        except HTTPError as e: result[path]=e.code
    payload=json.dumps({"request_id":"synthetic-smoke","scope":"course_only","tenant_id":"RET06C_TENANT_SENTINEL","course_id":"RET06C_COURSE_SENTINEL","actor_user_id":"RET06C_ACTOR_SENTINEL","action":"chat:ask","query":"RET06C_QUERY_SENTINEL","pipeline_variant":"A"}).encode()
    url=base+"/internal/v1/retrieval/search"
    for label,auth in (("missing",None),("invalid","Bearer invalid-synthetic"),("valid","Bearer "+TOKEN)):
        headers={"Content-Type":"application/json"}
        if auth: headers["Authorization"]=auth
        req=Request(url,data=payload,headers=headers,method="POST")
        try:
            with urlopen(req,timeout=3) as r: result[label]=(r.status,"")
        except HTTPError as e:
            body=e.read().decode("utf-8",errors="replace")
            try: code=json.loads(body)["error"]["errorCode"]
            except Exception: code=""
            result[label]=(e.code,code)
    print(json.dumps({"mode":"smoke","results":result},sort_keys=True),flush=True)
    assert result["/health/live"]==200 and result["/health/ready"]==503 and result["/internal/metrics"]==200
    assert result["missing"]==(401,"SERVICE_UNAUTHENTICATED") and result["invalid"]==(401,"SERVICE_UNAUTHENTICATED")
    assert result["valid"]==(503,"ACTOR_VERIFICATION_UNAVAILABLE")
def request(mode):
    started=time.monotonic(); deadline=started+TOTAL_DEADLINE; started_utc=utc()
    s=socket.create_connection((HOST,PORT),timeout=CONNECT_TIMEOUT); s.settimeout(READ_TIMEOUT)
    req=(f"POST /__diag__/workload/within-grace HTTP/1.1\r\nHost: {HOST}:{PORT}\r\nAuthorization: Bearer {TOKEN}\r\nContent-Type: application/json\r\nContent-Length: {len(BODY)}\r\nConnection: keep-alive\r\n\r\n").encode("ascii")+BODY
    s.sendall(req)
    print(json.dumps({"mode":mode,"event":"request_sent","timestamp_utc":started_utc,"connect_timeout_s":CONNECT_TIMEOUT,"read_timeout_s":READ_TIMEOUT,"total_deadline_s":TOTAL_DEADLINE}),flush=True)
    buf=bytearray(); end=-1
    try:
        while end<0:
            left=deadline-time.monotonic()
            if left<=0: raise TimeoutError("total deadline before response headers")
            s.settimeout(min(READ_TIMEOUT,left)); part=s.recv(4096)
            if not part: raise ConnectionError("EOF before response headers")
            buf.extend(part); end=buf.find(b"\r\n\r\n")
        headers_utc=utc(); lines=bytes(buf[:end]).decode("iso-8859-1").split("\r\n")
        status=int(lines[0].split()[1]); hs={}
        for line in lines[1:]:
            name,value=line.split(":",1); hs[name.strip().lower()]=value.strip()
        if "content-length" not in hs: raise ValueError("missing Content-Length")
        length=int(hs["content-length"]); body=bytearray(buf[end+4:])
        while len(body)<length:
            left=deadline-time.monotonic()
            if left<=0: raise TimeoutError("total deadline before complete body")
            s.settimeout(min(READ_TIMEOUT,left)); part=s.recv(min(4096,length-len(body)))
            if not part: raise ConnectionError("premature EOF before Content-Length")
            body.extend(part)
        if len(body)!=length: raise ValueError("body framing mismatch")
        body_utc=utc(); ok=status==200 and length==len(EXPECTED_BODY) and bytes(body)==EXPECTED_BODY
        print(json.dumps({"mode":mode,"event":"response_complete","status":status,"content_length":length,"body_matches_expected":bytes(body)==EXPECTED_BODY,"response_complete":True,"request_duration_s":round(time.monotonic()-started,6),"response_headers_received_utc":headers_utc,"response_body_complete_utc":body_utc,"client_deadline_expired":False}),flush=True)
        if mode=="primary":
            s.settimeout(min(2.0,max(0.1,deadline-time.monotonic())))
            try: tail=s.recv(1); state="eof" if tail==b"" else "unexpected_extra_data"
            except socket.timeout: state="still_open_after_2s"
            print(json.dumps({"mode":mode,"event":"post_response_connection","state":state}),flush=True)
        if not ok: raise AssertionError("unexpected synthetic response")
    finally: s.close()
mode=sys.argv[1]
if mode=="smoke": smoke()
elif mode in {"control","primary"}: request(mode)
else: raise SystemExit("unknown mode")


```

## Appendix C — Temporary Compose override

```yaml
services:
  retrieval:
    image: retrieval-service:ret-fix06b-obs-9d8514746635
    entrypoint: ["/app/.venv/bin/python", "/diag/diag_server.py"]
    volumes:
      - "C:/Users/Admin/AppData/Local/Temp/retrieval-reverify06c-0296266c852b4cfe98e7cfe7a62752c8/asgi:/diag:ro"
  test-client:
    image: "retrieval-service:ret-fix06b-obs-9d8514746635"
    entrypoint: ["/app/.venv/bin/python", "/diag/client.py"]
    user: "10001:10001"
    volumes:
      - "C:/Users/Admin/AppData/Local/Temp/retrieval-reverify06c-0296266c852b4cfe98e7cfe7a62752c8/client:/diag:ro"
    read_only: true
    tmpfs:
      - /tmp:rw,noexec,nosuid,size=16777216
    cap_drop:
      - ALL
    security_opt:
      - no-new-privileges:true
    cpus: 1.0
    mem_limit: 512m
    pids_limit: 128


```


