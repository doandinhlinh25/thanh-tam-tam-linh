import re

_TOKEN68_PATTERN = re.compile(r"[A-Za-z0-9._~+/\-]+=*")


def is_token68(value: object) -> bool:
    """Return whether a non-empty string matches the ASCII HTTP token68 grammar."""
    return isinstance(value, str) and _TOKEN68_PATTERN.fullmatch(value) is not None
