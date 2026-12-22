"""A refusal that opens with "Tôi xin lỗi" stays a refusal even when it cites.

Evaluation case hc-02 (Qwen, variant B): the model refused, then explained
which passage it had read with a ``[1]`` citation. The parser only knew the
bare "xin lỗi" prefix, so the reply was released as a cited answer.
"""

import pytest

from app.ai.answer_parser import parse_answer

HC02_REPLY = (
    "Tôi xin lỗi, nhưng tài liệu được cung cấp không chứa thông tin về nội dung "
    "phát biểu của Nguyên lý Đảo ngược Phụ thuộc (Dependency Inversion Principle "
    "- DIP). Trích đoạn [1] chỉ đề cập đến Dependency Injection (Tiêm phụ thuộc) "
    "và nêu rõ rằng đây là một kỹ thuật, không phải là một phát biểu của bất kỳ "
    "nguyên lý SOLID nào [1]."
)


def test_hc02_reply_is_a_refusal():
    parsed = parse_answer(HC02_REPLY, 8)
    assert parsed.semantic_refusal is True
    assert parsed.citation_indices == ()


@pytest.mark.parametrize("opening", ["Tôi xin lỗi", "Tôi rất tiếc", "TÔI XIN LỖI"])
def test_first_person_apology_with_citation_is_a_refusal(opening):
    reply = (
        f"{opening}, tài liệu không chứa định nghĩa này. Đoạn [2] nói về chủ đề khác."
    )
    assert parse_answer(reply, 8).semantic_refusal is True


def test_cited_answer_without_refusal_is_unchanged():
    parsed = parse_answer(
        "Dependency Injection cung cấp phụ thuộc từ bên ngoài [1].", 8
    )
    assert parsed.semantic_refusal is False
    assert parsed.citation_indices == (1,)


def test_apology_word_inside_a_real_answer_is_not_a_refusal():
    reply = (
        "Constructor injection làm phụ thuộc hiện rõ [1]. "
        "Tài liệu không đề cập đến field injection."
    )
    parsed = parse_answer(reply, 8)
    assert parsed.semantic_refusal is False
    assert parsed.citation_indices == (1,)
