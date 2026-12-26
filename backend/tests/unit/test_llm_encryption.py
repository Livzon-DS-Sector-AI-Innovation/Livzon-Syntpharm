"""Unit tests for LLM API key encryption fail-closed & e2e ephemeral key behavior."""

from types import SimpleNamespace

import pytest

from app.core.llm import encryption
from app.core.llm.exceptions import LLMConfigError


def test_encrypt_fails_closed_without_key_in_non_e2e_envs(monkeypatch: pytest.MonkeyPatch) -> None:
    """production / development 缺少 ENCRYPTION_KEY 时拒绝明文写入。"""
    monkeypatch.setattr(encryption, "_e2e_ephemeral_fernet", None)

    for env in ("production", "development", "test"):
        monkeypatch.setattr(
            "app.core.config.get_settings",
            lambda _env=env: SimpleNamespace(ENCRYPTION_KEY=None, APP_ENV=_env),
        )
        with pytest.raises(LLMConfigError, match="ENCRYPTION_KEY"):
            encryption.encrypt_api_key("sk-secret-key")


def test_encrypt_and_decrypt_use_ephemeral_fernet_in_e2e(monkeypatch: pytest.MonkeyPatch) -> None:
    """e2e 模式未配 ENCRYPTION_KEY 时使用进程内临时 Fernet 密钥，仍密文落库且可往返解密。"""
    monkeypatch.setattr(encryption, "_e2e_ephemeral_fernet", None)
    monkeypatch.setattr(
        "app.core.config.get_settings",
        lambda: SimpleNamespace(ENCRYPTION_KEY=None, APP_ENV="e2e"),
    )

    encrypted = encryption.encrypt_api_key("sk-e2e-secret-12345")
    assert encrypted != "sk-e2e-secret-12345"
    assert encryption.decrypt_api_key(encrypted) == "sk-e2e-secret-12345"
