"""Strict parser for plain text answers with numeric evidence citations."""

import re
from dataclasses import dataclass

from app.ai.answer_validator import AnswerValidator


@dataclass(frozen=True)
class ParsedAnswer:
    text: str
    citation_indices: tuple[int, ...]
    semantic_refusal: bool = False


def parse_answer(raw: str, candidate_count: int) -> ParsedAnswer:
    if not isinstance(raw, str) or not raw.strip():
        raise ValueError("empty answer")
    text = raw.strip()
    token_pattern = re.compile(
        r"\[([^\]]*)\]|【([^】]*)】|［([^］]*)］|"
        r"\((\s*\d+(?:\s*[-–—]\s*\d+|\s*,\s*\d+)*\s*)\)"
    )
    matches = list(token_pattern.finditer(text))
    if not matches:
        raise ValueError("malformed citation")
    tokens = [
        next(group for group in match.groups() if group is not None)
        for match in matches
    ]
    remainder = text
    for match in reversed(matches):
        remainder = remainder[: match.start()] + remainder[match.end() :]
    if re.search(r"[\[\]【】［］]", remainder):
        raise ValueError("malformed citation")
    indices: list[int] = []
    for token in tokens:
        if not re.fullmatch(r"\s*\d+(?:\s*[-–—]\s*\d+|\s*,\s*\d+)*\s*", token):
            raise ValueError("malformed citation")
        for part in re.split(r"\s*,\s*", token.strip()):
            bounds = re.split(r"\s*[-–—]\s*", part)
            if len(bounds) == 1:
                values = [int(bounds[0])]
            else:
                start, end = map(int, bounds)
                if start < 1 or end < start or end - start > 20:
                    raise ValueError("invalid citation range")
                values = list(range(start, end + 1))
            indices.extend(value for value in values if value not in indices)
    refusal = any(
        marker in text.casefold() for marker in AnswerValidator.REFUSAL_INDICATORS
    )
    if refusal:
        return ParsedAnswer(text=text, citation_indices=(), semantic_refusal=True)
    if not indices or any(index < 1 or index > candidate_count for index in indices):
        raise ValueError("citation is absent or out of range")
    return ParsedAnswer(text=text, citation_indices=tuple(indices))
