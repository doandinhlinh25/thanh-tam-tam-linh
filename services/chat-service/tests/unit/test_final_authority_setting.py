"""The exact-source verification gate is opt-in until Document ships a verifier."""

from app.core.config import Settings


def test_final_authority_is_disabled_by_default(monkeypatch):
    monkeypatch.delenv("CHAT_REQUIRE_FINAL_AUTHORITY", raising=False)
    assert Settings(_env_file=None).CHAT_REQUIRE_FINAL_AUTHORITY is False


def test_final_authority_can_be_enabled_by_environment(monkeypatch):
    monkeypatch.setenv("CHAT_REQUIRE_FINAL_AUTHORITY", "true")
    assert Settings(_env_file=None).CHAT_REQUIRE_FINAL_AUTHORITY is True
