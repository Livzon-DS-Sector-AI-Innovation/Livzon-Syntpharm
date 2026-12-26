"""HR 飞书审批回调鉴权单测。

回调由飞书服务器发起、没有用户 JWT，因此鉴权完全依赖
「签名（Encrypt Key）+ verification token」，任何一环缺失都必须拒绝（fail-closed）。
"""

import hashlib
from typing import Any, cast

import pytest
from fastapi import FastAPI, HTTPException
from starlette.requests import Request

from app.modules.hr import api as hr_api

PATH = "/api/v1/hr/webhook/feishu-approval"


def _request(body: bytes, headers: dict[str, str] | None = None) -> Request:
    scope = {
        "type": "http",
        "method": "POST",
        "path": PATH,
        "headers": [(k.lower().encode(), v.encode()) for k, v in (headers or {}).items()],
        "query_string": b"",
    }
    sent = False

    async def receive() -> Any:
        nonlocal sent
        if sent:
            return {"type": "http.disconnect"}
        sent = True
        return {"type": "http.request", "body": body, "more_body": False}

    return Request(scope, receive)


def _patch_settings(monkeypatch: pytest.MonkeyPatch, *, encrypt_key: str = "", token: str = "") -> None:
    values = {
        "FEISHU_APPROVAL_ENCRYPT_KEY": encrypt_key,
        "FEISHU_APPROVAL_VERIFICATION_TOKEN": token,
    }

    async def _fake_secret(_module: str, key: str, default: str = "", **_kwargs: Any) -> str:
        return values.get(key, default)

    monkeypatch.setattr("app.shared.module_settings.get_secret_setting", _fake_secret)


def _signed_headers(
    encrypt_key: str,
    body: bytes,
    *,
    timestamp: str = "1700000000",
    nonce: str = "n1",
) -> dict[str, str]:
    signature = hashlib.sha256(f"{timestamp}{nonce}{encrypt_key}".encode() + body).hexdigest()
    return {
        "X-Lark-Request-Timestamp": timestamp,
        "X-Lark-Request-Nonce": nonce,
        "X-Lark-Signature": signature,
    }


async def test_rejects_when_nothing_configured(monkeypatch: pytest.MonkeyPatch) -> None:
    _patch_settings(monkeypatch)
    with pytest.raises(HTTPException) as exc:
        await hr_api._verify_feishu_approval_callback(_request(b"{}"), {})
    assert exc.value.status_code == 503


async def test_rejects_missing_signature_headers(monkeypatch: pytest.MonkeyPatch) -> None:
    _patch_settings(monkeypatch, encrypt_key="k")
    with pytest.raises(HTTPException) as exc:
        await hr_api._verify_feishu_approval_callback(_request(b"{}"), {})
    assert exc.value.status_code == 401


async def test_accepts_valid_signature(monkeypatch: pytest.MonkeyPatch) -> None:
    body = b'{"employee_number": "E0001"}'
    _patch_settings(monkeypatch, encrypt_key="k")
    await hr_api._verify_feishu_approval_callback(
        _request(body, _signed_headers("k", body)),
        {"employee_number": "E0001"},
    )


async def test_rejects_bad_signature(monkeypatch: pytest.MonkeyPatch) -> None:
    body = b'{"employee_number": "E0001"}'
    headers = _signed_headers("k", body)
    headers["X-Lark-Signature"] = "deadbeef"
    _patch_settings(monkeypatch, encrypt_key="k")
    with pytest.raises(HTTPException) as exc:
        await hr_api._verify_feishu_approval_callback(_request(body, headers), {})
    assert exc.value.status_code == 401


async def test_rejects_bad_verification_token(monkeypatch: pytest.MonkeyPatch) -> None:
    _patch_settings(monkeypatch, token="expected")
    with pytest.raises(HTTPException) as exc:
        await hr_api._verify_feishu_approval_callback(_request(b"{}"), {"token": "other"})
    assert exc.value.status_code == 401


async def test_accepts_valid_verification_token(monkeypatch: pytest.MonkeyPatch) -> None:
    _patch_settings(monkeypatch, token="expected")
    await hr_api._verify_feishu_approval_callback(_request(b"{}"), {"header": {"token": "expected"}})


async def test_http_webhook_rejects_unsigned_without_side_effect(
    anonymous_client: Any,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """匿名 POST 飞书审批回调不带有效签名：返回 401 且不触发员工状态翻转。"""
    called: list[str] = []

    class _SpyService:
        async def approve_employee(self, employee_number: str) -> Any:
            called.append(employee_number)
            raise AssertionError("未签名请求不应调用 approve_employee")

    from app.main import app as _raw_app

    fastapi_app = cast(FastAPI, _raw_app)
    _patch_settings(monkeypatch, encrypt_key="secret-key")
    fastapi_app.dependency_overrides[hr_api.get_employee_service] = lambda: _SpyService()
    try:
        response = await anonymous_client.post(
            PATH,
            json={"employee_number": "E0001"},
        )
    finally:
        fastapi_app.dependency_overrides.pop(hr_api.get_employee_service, None)

    assert response.status_code == 401
    assert called == []


async def test_http_webhook_accepts_valid_hmac_signature(
    anonymous_client: Any,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """带合法 HMAC-SHA256 签名（timestamp + nonce + encrypt_key + raw_body）的回调正常放行处理。"""
    approved: list[str] = []

    class _SpyService:
        async def approve_employee(self, employee_number: str) -> Any:
            approved.append(employee_number)
            raise AssertionError("url_verification 不应调用 approve_employee")

    from app.main import app as _raw_app

    fastapi_app = cast(FastAPI, _raw_app)
    _patch_settings(monkeypatch, encrypt_key="secret-key")
    raw_body = b'{"challenge": "feishu-ok-token"}'
    headers = {
        **_signed_headers("secret-key", raw_body),
        "Content-Type": "application/json",
    }

    fastapi_app.dependency_overrides[hr_api.get_employee_service] = lambda: _SpyService()
    try:
        response = await anonymous_client.post(PATH, content=raw_body, headers=headers)
    finally:
        fastapi_app.dependency_overrides.pop(hr_api.get_employee_service, None)

    assert response.status_code == 200
    assert response.json() == {"challenge": "feishu-ok-token"}
    assert approved == []
