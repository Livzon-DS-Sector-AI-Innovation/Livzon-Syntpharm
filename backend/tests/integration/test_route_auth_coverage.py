"""派生路由表鉴权覆盖测试（全路由强制登录的唯一真实来源）。

本测试在运行时直接遍历 FastAPI 应用自身的挂载路由表，不维护任何业务路由清单：
1. 豁免集合写死在本文件（共 12 条：健康检查 ×3、登录流程 ×7、飞书签名回调 ×2），
   每条附一行理由与类别，并自证每条仍存在于挂载路由表——杜绝可被悄悄扩大的 allowlist。
2. 依赖链检查：每条非豁免路由的 FastAPI 依赖图必须到达 ``require_current_user``，
   且禁止出现只挂 ``get_current_user`` 而不强制登录的路由。
3. 无 token 实探：使用 ``anonymous_client``（仅覆写 ``get_current_user -> None`` 与 ``get_db``，
   无网络、无真实 token、无生产测试钩子）向每条非豁免路由发送真实匿名请求，
   断言全部在参数校验前返回 401。
4. 豁免路由可达性：验证健康检查、登录流程接口在无 token 时仍可到达，飞书回调无签名被拒。
"""

from __future__ import annotations

import re
from collections.abc import Iterator
from typing import Any

from fastapi.routing import APIRoute
from httpx import AsyncClient

from app.core import deps as core_deps
from app.main import app as fastapi_app
from app.platform.identity import deps as identity_deps
from app.platform.identity.deps import get_current_user, require_current_user

# 固定豁免集合：(METHOD, PATH) -> (category, rationale)
# 仅允许物理上无法携带用户 token 的接口：探针、登录流程本身、以及改为签名校验的外部回调。
EXEMPT_ROUTES: dict[tuple[str, str], tuple[str, str]] = {
    ("GET", "/health"): ("health", "基础存活探针，无用户态"),
    ("GET", "/health/live"): ("health", "容器存活探针（liveness），无用户态"),
    ("GET", "/health/ready"): ("health", "容器就绪探针（readiness），无用户态"),
    ("GET", "/api/v1/identity/auth/login"): ("auth", "飞书 SSO 登录入口，物理上在获取 token 之前"),
    ("GET", "/api/v1/identity/auth/callback"): ("auth", "飞书 SSO OAuth 回调，用于签发 token"),
    ("GET", "/api/v1/identity/auth/logout"): ("auth", "登出清理 cookie 并跳转登录页，无 token 或已过期也可访问"),
    ("POST", "/api/v1/identity/auth/test-login"): ("auth", "受 APP_ENV 与密钥守卫的 E2E 测试登录入口，用于获取 token"),
    ("POST", "/api/v1/identity/auth/local/login"): ("auth", "本地账号密码登录入口，物理上在获取 token 之前"),
    ("GET", "/api/v1/identity/auth/h5/config"): ("auth", "飞书 H5 免登前置配置（仅返回公开 App ID），位于登录之前"),
    ("POST", "/api/v1/identity/auth/h5/login"): ("auth", "飞书 H5 授权码免登登录入口，物理上在获取 token 之前"),
    (
        "POST",
        "/api/v1/hr/webhook/feishu-approval",
    ): ("webhook", "飞书服务端审批回调，无法携带用户 token，改由 HMAC 签名 + Verification Token 校验"),
    (
        "POST",
        "/api/v1/identity/feishu/card-callback",
    ): ("webhook", "飞书交互卡片 HTTP 回调，无法携带用户 token，改由 Encrypt Key 签名 + Verification Token 校验"),
}

_IGNORED_METHODS = frozenset({"HEAD", "OPTIONS"})
_PATH_PARAM_RE = re.compile(r"\{([^}]+)\}")


def _iter_mounted_http_routes() -> Iterator[tuple[str, str, Any]]:
    """遍历 FastAPI 应用实际挂载的全部 HTTP 路由（兼容顶层 APIRoute 与 _IncludedRouter）。"""
    for route in fastapi_app.routes:
        if isinstance(route, APIRoute):
            for method in sorted((route.methods or set()) - _IGNORED_METHODS):
                yield method, route.path, route
        elif hasattr(route, "effective_route_contexts"):
            for ctx in route.effective_route_contexts():
                methods = getattr(ctx, "methods", None) or set()
                if not methods or not hasattr(ctx, "dependant"):
                    continue
                for method in sorted(set(methods) - _IGNORED_METHODS):
                    yield method, ctx.path, ctx


def _collect_dependency_callables(dependant: Any, seen: set[Any] | None = None) -> set[Any]:
    if seen is None:
        seen = set()
    if dependant is None:
        return seen
    if dependant.call is not None:
        seen.add(dependant.call)
    for sub in dependant.dependencies:
        _collect_dependency_callables(sub, seen)
    return seen


def _fill_inert_path_params(path: str, param_convertors: dict[str, Any] | None = None) -> str:
    """用合法惰性值填充路径参数，确保请求能进入依赖解析阶段而不是 404。"""

    def _replace(match: re.Match[str]) -> str:
        name = match.group(1).split(":")[0]
        convertor = (param_convertors or {}).get(name)
        convertor_name = type(convertor).__name__ if convertor is not None else ""
        if "UUID" in convertor_name or name == "id" or name.endswith("_id"):
            return "00000000-0000-0000-0000-000000000000"
        if "Int" in convertor_name:
            return "1"
        if "Float" in convertor_name:
            return "1.0"
        return "test"

    return _PATH_PARAM_RE.sub(_replace, path)


def test_optional_user_and_current_user_not_exported_for_routes() -> None:
    """OptionalUser / CurrentUser 作为路由注解已被禁用，只保留底层原语 get_current_user。"""
    assert not hasattr(core_deps, "OptionalUser")
    assert not hasattr(core_deps, "CurrentUser")
    assert not hasattr(identity_deps, "OptionalUser")
    assert not hasattr(identity_deps, "CurrentUser")
    assert hasattr(core_deps, "RequiredUser")
    assert hasattr(core_deps, "get_current_user")


def test_exempt_routes_self_verify_against_mounted_table() -> None:
    """豁免集合自证：每条豁免路由仍存在于挂载路由表且符合声明类别，不会随演进腐化。"""
    mounted = {(method, path) for method, path, _ in _iter_mounted_http_routes()}

    missing = sorted(set(EXEMPT_ROUTES) - mounted)
    assert not missing, f"豁免集合包含已不存在的路由（请删除腐化条目）: {missing}"

    for (method, path), (category, rationale) in EXEMPT_ROUTES.items():
        assert rationale.strip(), f"豁免路由 {method} {path} 必须附带理由"
        if category == "health":
            assert path == "/health" or path.startswith("/health/"), f"{method} {path} 不属于健康检查"
        elif category == "auth":
            assert path.startswith("/api/v1/identity/auth/"), f"{method} {path} 不属于登录流程"
        elif category == "webhook":
            assert path in {
                "/api/v1/hr/webhook/feishu-approval",
                "/api/v1/identity/feishu/card-callback",
            }, f"{method} {path} 不属于已批准的签名回调"
        else:
            raise AssertionError(f"未知豁免类别 {category!r}: {method} {path}")


def test_every_non_exempt_route_depends_on_require_current_user() -> None:
    """每条非豁免挂载路由的依赖链必须到达 require_current_user。"""
    missing_auth: list[str] = []
    optional_only: list[str] = []
    checked = 0

    for method, path, route_obj in _iter_mounted_http_routes():
        if (method, path) in EXEMPT_ROUTES:
            continue
        checked += 1
        deps = _collect_dependency_callables(route_obj.dependant)
        endpoint = getattr(route_obj, "endpoint", None)
        ep_name = f"{endpoint.__module__}.{endpoint.__name__}" if endpoint is not None else "<unknown>"
        if require_current_user not in deps:
            if get_current_user in deps:
                optional_only.append(f"{method} {path} ({ep_name})")
            else:
                missing_auth.append(f"{method} {path} ({ep_name})")

    assert checked > 1000, f"预期挂载路由数应超过 1000，实际仅扫描到 {checked} 条（路由遍历可能失效）"
    assert not optional_only, (
        "发现仅解析身份但不强制登录的路由（禁止使用 get_current_user 代替 RequiredUser）:\n"
        + "\n".join(f"  - {item}" for item in sorted(optional_only))
    )
    assert not missing_auth, "发现未挂强制登录依赖（RequiredUser）的路由:\n" + "\n".join(
        f"  - {item}" for item in sorted(missing_auth)
    )


async def test_every_non_exempt_route_returns_401_without_token(anonymous_client: AsyncClient) -> None:
    """对每条非豁免挂载路由发送真实无 token 请求，全部必须在校验前返回 401。"""
    failures: list[str] = []
    checked = 0

    for method, path, route_obj in _iter_mounted_http_routes():
        if (method, path) in EXEMPT_ROUTES:
            continue
        checked += 1
        url = _fill_inert_path_params(path, getattr(route_obj, "param_convertors", None))
        response = await anonymous_client.request(method, url)
        if response.status_code != 401:
            failures.append(f"{method} {path} (probed {url}) -> HTTP {response.status_code}")

    assert checked > 1000, f"预期探测路由数应超过 1000，实际仅探测 {checked} 条"
    assert not failures, f"以下 {len(failures)} 条非豁免路由在无 token 请求时未返回 401:\n" + "\n".join(
        f"  - {item}" for item in sorted(failures)
    )


async def test_exempt_health_and_auth_routes_remain_reachable_without_token(
    anonymous_client: AsyncClient,
) -> None:
    """健康检查与登录流程路由在无 token 时保持可达（不会被登录门禁拦成 401）。"""
    assert (await anonymous_client.get("/health")).status_code == 200
    assert (await anonymous_client.get("/health/live")).status_code == 200
    assert (await anonymous_client.get("/health/ready")).status_code == 200

    # 飞书登录/登出/H5 配置/本地登录/受守卫 E2E test-login 不应被 require_current_user 拦为 401
    login_resp = await anonymous_client.get("/api/v1/identity/auth/login", follow_redirects=False)
    assert login_resp.status_code != 401

    logout_resp = await anonymous_client.get("/api/v1/identity/auth/logout", follow_redirects=False)
    assert logout_resp.status_code != 401

    callback_resp = await anonymous_client.get("/api/v1/identity/auth/callback", follow_redirects=False)
    assert callback_resp.status_code == 422

    h5_cfg_resp = await anonymous_client.get("/api/v1/identity/auth/h5/config")
    assert h5_cfg_resp.status_code == 200

    h5_login_resp = await anonymous_client.post("/api/v1/identity/auth/h5/login")
    assert h5_login_resp.status_code == 422

    local_login_resp = await anonymous_client.post("/api/v1/identity/auth/local/login")
    assert local_login_resp.status_code == 422

    test_login_resp = await anonymous_client.post("/api/v1/identity/auth/test-login")
    assert test_login_resp.status_code != 401

    # ISS-23：飞书交互卡片 HTTP 回调不受 JWT 401 或权限中间件 403 拦截，非法 JSON 由路由层返回 400
    card_cb_bad = await anonymous_client.post(
        "/api/v1/identity/feishu/card-callback",
        content=b"not-valid-json",
        headers={"Content-Type": "application/json"},
    )
    assert card_cb_bad.status_code == 400
