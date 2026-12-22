"""Free conversation: messages that need no course knowledge and no citation.

The LLM writes these replies in a separate call that never sees course evidence
and must answer ``KNOWLEDGE`` when a message needs facts. Such messages keep the
cited-or-refused path. ``conversational_reply`` recognizes obvious social messages
without an LLM, so they skip retrieval, and gives a fixed reply for when the LLM
is unavailable.
"""

import re
import unicodedata

from app.ai.answer_validator import AnswerValidator

CONVERSATIONAL = "conversational"

_MAX_REPLY_LENGTH = 1000
_BRACKETS = re.compile(r"[\[\]【】［］]")

# Longer messages are never purely social; the bound also keeps matching cheap.
_MAX_LENGTH = 120

# Patterns run on lowercase text without diacritics or punctuation (see _normalize).
_ADDRESS = (
    r"(?:cac ban|ban|bot|ad|admin|thay|co|em|anh|chi|moi nguoi|ca nha|"
    r"tro ly(?: ai| ao)?|there|everyone|you)"
)
_PARTICLE = r"(?:nhe|nha|nhieu|a|oi|nhieu lam|rat nhieu|very much|so much|a lot)"
_TAIL = rf"(?: {_ADDRESS})?(?: {_PARTICLE})*"

_GREETING = (
    rf"(?:(?:xin )?chao(?: buoi)?(?: (?:sang|trua|chieu|toi))?|hel+o+|hi+|hey+|alo+|"
    rf"good (?:morning|afternoon|evening)){_TAIL}"
)
_THANKS = (
    rf"(?:(?:ok|oke|okay|da|vang) )?"
    rf"(?:(?:xin |minh |em )?cam on|thanks|thank you|thank|tks){_TAIL}"
)
_GOODBYE = (
    rf"(?:tam biet|bye(?: bye)?|goodbye|good night|chuc ngu ngon|hen gap lai){_TAIL}"
)
_ASK_END = r"(?: (?:vay|the|a|nhi))?"
# "Bot là gì?" can be a course question, so only "bạn" matches "là gì".
_ABOUT = (
    rf"(?:(?:(?:ban|bot) (?:la ai|ten gi|ten la gi)|ban la gi){_ASK_END}|"
    r"(?:ban|bot) (?:co the )?(?:lam|giup)(?: (?:minh|toi|em))?(?: duoc)?"
    rf"(?: nhung)? gi(?: (?:duoc|cho (?:minh|toi|em)))?{_ASK_END}|"
    r"who are you|what are you|what can you do|what is your name)"
)

# Most specific first: "chào bạn, bạn là ai" is answered as an introduction.
_KINDS = (
    ("about", re.compile(rf"\b{_ABOUT}\b")),
    ("goodbye", re.compile(rf"\b{_GOODBYE}\b")),
    ("thanks", re.compile(rf"\b{_THANKS}\b")),
    ("greeting", re.compile(rf"\b{_GREETING}\b")),
)
_SEGMENT = rf"(?:{_GREETING}|{_THANKS}|{_GOODBYE}|{_ABOUT})"
_SOCIAL_MESSAGE = re.compile(rf"{_SEGMENT}(?: {_SEGMENT}){{0,2}}")

_REPLIES = {
    "greeting": (
        "Xin chào! Mình là trợ lý học tập của môn học này. Bạn hãy hỏi về nội dung "
        "trong tài liệu môn học, mình sẽ trả lời kèm nguồn tham khảo."
    ),
    "thanks": "Không có gì! Bạn cần hỏi thêm gì về môn học thì cứ nhắn mình nhé.",
    "goodbye": "Tạm biệt bạn, chúc bạn học tốt!",
    "about": (
        "Mình là trợ lý AI của môn học này. Mình trả lời câu hỏi dựa trên tài liệu "
        "môn học và kèm nguồn tham khảo để bạn kiểm tra lại. Nếu tài liệu không có "
        "thông tin, mình sẽ nói rõ thay vì đoán."
    ),
}


def _normalize(text: str) -> str:
    decomposed = unicodedata.normalize("NFD", text.casefold().replace("đ", "d"))
    plain = "".join(char for char in decomposed if not unicodedata.combining(char))
    return " ".join(re.sub(r"[\W_]+", " ", plain).split())


def conversational_reply(message: str) -> str | None:
    """Return the fixed reply for a purely social message, otherwise ``None``."""
    if len(message) > _MAX_LENGTH:
        return None
    text = _normalize(message)
    if _SOCIAL_MESSAGE.fullmatch(text) is None:
        return None
    return next(_REPLIES[kind] for kind, pattern in _KINDS if pattern.search(text))


def accepted_reply(raw: str) -> str | None:
    """Return the LLM's conversational reply, or ``None`` if it must not be used."""
    text = raw.strip()
    if (
        not text
        or len(text) > _MAX_REPLY_LENGTH
        or "KNOWLEDGE" in text.upper()
        or _BRACKETS.search(text)
        or any(
            pattern.search(text)
            for pattern in AnswerValidator.INJECTION_OR_LEAK_PATTERNS
        )
    ):
        return None
    return text
