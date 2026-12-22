"""Follow-up questions: rewrite "giải thích kỹ hơn đi" into a standalone question.

Retrieval searches by the question text alone, so a follow-up must first name its
topic. The LLM rewrites it from the recent messages. The history is used only for
that: the answer still comes from, and cites, evidence retrieved for this turn.
"""

import re
from collections.abc import Iterable
from typing import Any

from app.ai.answer_validator import AnswerValidator

# Three question/answer pairs.
HISTORY_MESSAGES = 6
_MAX_MESSAGE_LENGTH = 600
# A longer message is taken to carry its own topic, so it is not rewritten.
MAX_QUESTION_LENGTH = 1000
REWRITE_TIMEOUT_SECONDS = 20.0

_CITATION = re.compile(r"\s*[\[【［]\d+[\]】］]")
_QUOTES = "\"'“”`"


def _escape(text: str) -> str:
    return text.replace("<", "&lt;").replace(">", "&gt;")


def rewrite_prompt(history: Iterable[Any], question: str) -> str:
    """Format the recent messages, oldest first, and the new message."""
    lines = []
    for message in history:
        role = getattr(message.role, "value", message.role)
        speaker = "Sinh viên" if role == "user" else "Trợ lý"
        text = " ".join(_CITATION.sub("", message.content).split())
        if len(text) > _MAX_MESSAGE_LENGTH:
            text = text[:_MAX_MESSAGE_LENGTH] + "…"
        lines.append(f"{speaker}: {_escape(text)}")
    transcript = "\n".join(lines)
    return (
        f"<conversation>\n{transcript}\n</conversation>\n\n"
        f"<message>\n{_escape(question.strip())}\n</message>"
    )


def accepted_question(raw: str) -> str | None:
    """Return the rewritten question, or ``None`` if it must not be used."""
    text = raw.strip().strip(_QUOTES).strip()
    if (
        not text
        or len(text) > MAX_QUESTION_LENGTH
        or "\n" in text
        or any(
            pattern.search(text)
            for pattern in AnswerValidator.INJECTION_OR_LEAK_PATTERNS
        )
    ):
        return None
    return text
