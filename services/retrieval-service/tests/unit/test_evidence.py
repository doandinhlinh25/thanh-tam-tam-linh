import hashlib
import json
from dataclasses import replace

import pytest

from app.clients.document_schemas import DocumentCandidateResult
from app.core.actor_context import VerifiedActorContext
from app.core.errors import ServiceError
from app.retrieval.evidence import (
    build_evidence_candidates,
    canonical_evidence_payload,
    generate_evidence_id,
)


def candidate(**overrides: object) -> DocumentCandidateResult:
    values: dict[str, object] = {
        "tenant_id": "tenant-a",
        "course_id": "course-a",
        "chunk_id": "chunk-a",
        "document_id": "document-a",
        "document_version": 1,
        "document_name": "lecture.pdf",
        "page_from": 1,
        "page_to": 2,
        "text": "Evidence text",
        "retrieval_score": 0.5,
        "rank": 9,
    }
    values.update(overrides)
    return DocumentCandidateResult(**values)


def actor(**overrides: str) -> VerifiedActorContext:
    values = {
        "tenant_id": "tenant-a",
        "course_id": "course-a",
        "actor_user_id": "user-a",
        "action": "chat:ask",
    }
    values.update(overrides)
    return VerifiedActorContext(**values)


def evidence_id(item: DocumentCandidateResult | None = None, **kwargs: object) -> str:
    return generate_evidence_id(
        request_id=kwargs.pop("request_id", "req-a"),
        actor_context=kwargs.pop("actor_context", actor()),
        candidate=kwargs.pop("candidate", item or candidate()),
        index_version=kwargs.pop("index_version", "idx-v1"),
    )


def test_evidence_id_matches_stable_golden_sha256_vector():
    item = candidate()
    payload = canonical_evidence_payload(
        request_id="req-a",
        actor_context=actor(),
        candidate=item,
        index_version="idx-v1",
    )
    canonical = json.dumps(
        payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False
    ).encode("utf-8")
    assert (
        hashlib.sha256(canonical).hexdigest()
        == "c7828c4c54996ab329cd2b07b04ad788295b88369f3d766fe449f1925e268321"
    )
    assert (
        evidence_id(item) == "ev1_c7828c4c54996ab329cd2b07b04ad788295b88369f3d766fe449f1925e268321"
    )


@pytest.mark.parametrize(
    "kwargs",
    [
        {"request_id": "req-b"},
        {"actor_context": actor(tenant_id="tenant-b")},
        {"actor_context": actor(course_id="course-b")},
        {"candidate": candidate(chunk_id="chunk-b")},
        {"candidate": candidate(document_id="document-b")},
        {"candidate": candidate(document_version=2)},
        {"candidate": candidate(page_from=2, page_to=3)},
        {"index_version": "idx-v2"},
    ],
)
def test_evidence_id_binds_each_identity_field(kwargs):
    assert evidence_id() != evidence_id(**kwargs)


@pytest.mark.parametrize(
    "overrides",
    [
        {"rank": 2},
        {"retrieval_score": 0.99},
        {"document_name": "display-name-does-not-identify-source.pdf"},
        {"text": "snapshot text is persisted separately"},
    ],
)
def test_evidence_id_is_independent_of_ranking_score_and_nonidentity_content(overrides):
    assert evidence_id() == evidence_id(replace(candidate(), **overrides))


def test_unicode_and_delimiter_values_are_serialized_without_ambiguity():
    first = candidate(chunk_id="a|b", document_id="文書:一")
    second = candidate(chunk_id="a", document_id="b|文書:一")
    assert evidence_id(first) != evidence_id(second)
    assert evidence_id(candidate(chunk_id="節-é", document_id="文書")) == evidence_id(
        candidate(chunk_id="節-é", document_id="文書")
    )


def test_mapping_preserves_provenance_text_score_and_assigns_contiguous_rank():
    items = (candidate(rank=8), candidate(chunk_id="chunk-b", rank=2, retrieval_score=-3.5))
    mapped = build_evidence_candidates(
        items,
        request_id="req-a",
        actor_context=actor(),
        index_version="idx-v1",
    )
    assert mapped[0].rank == 1
    assert mapped[1].rank == 2
    assert mapped[0].document_name == "lecture.pdf"
    assert mapped[0].text == "Evidence text"
    assert mapped[0].retrieval_score == 0.5
    assert mapped[1].retrieval_score == -3.5
    assert mapped[0].document_version == 1
    assert mapped[0].page_from == 1 and mapped[0].page_to == 2
    assert len({item.evidence_id for item in mapped}) == 2


def test_empty_mapping_is_empty():
    assert (
        build_evidence_candidates(
            (), request_id="req-a", actor_context=actor(), index_version="idx-v1"
        )
        == []
    )


def test_evidence_id_collision_rejects_result(monkeypatch):
    monkeypatch.setattr("app.retrieval.evidence.generate_evidence_id", lambda **_kwargs: "ev1_same")
    with pytest.raises(ServiceError) as exc_info:
        build_evidence_candidates(
            (candidate(chunk_id="a"), candidate(chunk_id="b")),
            request_id="req-a",
            actor_context=actor(),
            index_version="idx-v1",
        )
    assert exc_info.value.status_code == 500
    assert exc_info.value.error_code == "INTERNAL_ERROR"
