import asyncio
import json
import logging
import secrets
import uuid
from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Cookie, Depends, Header, Query, Request
from fastapi.responses import RedirectResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.deps import PermissionContext, RequiredUser, require_permission
from app.core.exceptions import (
    AppException,
    BadRequestException,
    DuplicateException,
    ForbiddenException,
    NotFoundException,
    UnauthorizedException,
)
from app.core.jobs import submit_job
from app.core.response import build_response
from app.platform.audit.service import record_audit_log
from app.platform.identity.models import User
from app.platform.identity.repository import DepartmentRepository, LoginLogRepository, UserRepository
from app.platform.identity.schemas import (
    ChangePasswordApiResponse,
    ChangePasswordData,
    ChangePasswordRequest,
    CurrentUserApiResponse,
    DepartmentApiResponse,
    DepartmentListApiResponse,
    DepartmentResponse,
    DepartmentTreeNode,
    EnsureIdentityUserApiResponse,
    EnsureIdentityUserData,
    EnsureIdentityUserRequest,
    FeishuBindRequest,
    FeishuCardCallbackResponse,
    FeishuConfigApiResponse,
    FeishuConfigUpsert,
    FeishuDiagnosticApiResponse,
    FeishuH5ConfigApiResponse,
    FeishuH5ConfigData,
    FeishuH5LoginApiResponse,
    FeishuH5LoginRequest,
    LocalLoginApiResponse,
    LocalLoginRequest,
    LocalUserCreate,
    LoginLogListApiResponse,
    PasswordResetApiResponse,
    PasswordResetData,
    PasswordResetRequest,
    PersonnelItem,
    PersonnelListApiResponse,
    PersonnelListResponse,
    RoleBrief,
    SessionListApiResponse,
    SessionRevokeApiResponse,
    SyncAllTriggerApiResponse,
    SyncDepartmentsTriggerApiResponse,
    SyncMembersTriggerApiResponse,
    TestLoginResponse,
    TestLoginUser,
    TokenResponse,
    UserBatchDeleteApiResponse,
    UserBatchDeleteData,
    UserBatchDeleteRequest,
    UserBatchFailure,
    UserBatchStatusApiResponse,
    UserBatchStatusData,
    UserBatchStatusRequest,
    UserBindFeishuApiResponse,
    UserCreateApiResponse,
    UserCreateData,
    UserDeleteApiResponse,
    UserDeleteData,
    UserLookupItem,
    UserLookupListApiResponse,
    UserLookupListResponse,
    UserManagementApiResponse,
    UserManagementItem,
    UserManagementListApiResponse,
    UserManagementListResponse,
    UserManagementUpdate,
    UserResponse,
    UserUnbindFeishuApiResponse,
)
from app.platform.permission.public_api import get_role_briefs_by_user_ids
from app.shared.config_reader import get_module_setting_bool
from app.shared.module_registry import BUSINESS_MODULES

# 模块编码 → 中文名（用户列表角色列的提示文案用，不额外 join 表）
_MODULE_NAME_BY_CODE = {module.code: module.name for module in BUSINESS_MODULES}

logger = logging.getLogger(__name__)

auth_router = APIRouter(prefix="/auth", tags=["认证"])
user_router = APIRouter(tags=["用户信息"])
dept_router = APIRouter(prefix="/departments", tags=["组织架构"])
personnel_router = APIRouter(prefix="/personnel", tags=["人员名单"])
sync_router = APIRouter(prefix="/sync", tags=["飞书同步"])


def _client_ip(request: Request) -> str | None:
    """取真实客户端 IP。

    浏览器请求先到 Next.js（`src/proxy.ts` 转发 `/api/v1/*`），所以后端的
    `request.client.host` 是前端容器的地址。这里优先取代理透传的
    X-Forwarded-For 第一跳（最靠近用户的地址），否则退回 X-Real-IP / 直连地址。
    """
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        first = forwarded.split(",")[0].strip()
        if first:
            return first[:64]
    real_ip = request.headers.get("x-real-ip")
    if real_ip and real_ip.strip():
        return real_ip.strip()[:64]
    return request.client.host if request.client else None


# ── Auth (SSO) ──────────────────────────────────────────────────────


@auth_router.post("/test-login", summary="E2E 测试登录（仅开发/测试环境）", response_model=TestLoginResponse)
async def test_login(
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
    x_e2e_secret: str | None = Header(None, alias="X-E2E-Secret"),
) -> TestLoginResponse:
    """Return a JWT for the e2e test user. Requires APP_ENV=test/e2e + X-E2E-Secret header."""
    if settings.APP_ENV not in ("test", "e2e"):
        raise AppException(status_code=404)

    if not settings.E2E_AUTH_SECRET:
        raise AppException(status_code=404)

    expected_secret = settings.E2E_AUTH_SECRET
    if x_e2e_secret != expected_secret:
        raise AppException(status_code=404)

    from app.platform.identity.service import get_or_create_e2e_user, issue_jwt
    from app.platform.permission.public_api import ensure_superadmin

    user = await get_or_create_e2e_user(db)
    # E2E 用例覆盖全部业务模块，逐个授权既脆弱又难维护：直接给测试账号挂超管（幂等）。
    # 只有 APP_ENV=test/e2e 且携带正确 X-E2E-Secret 才能走到这里。
    if user.username:
        await ensure_superadmin(db, user.username)
    await db.commit()
    token = await issue_jwt(user, db)
    return TestLoginResponse(token=token, user=TestLoginUser(id=user.id, name=user.name))


@auth_router.post("/local/login", summary="本地账号密码登录", response_model=LocalLoginApiResponse)
async def local_login(
    payload: LocalLoginRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> LocalLoginApiResponse:
    """本地账号密码登录，成功返回 JWT（与飞书登录共用同一套 token）。

    统一错误消息「账号或密码错误」，避免账号枚举。
    """
    from datetime import timedelta

    from app.platform.identity.repository import LoginLogRepository
    from app.platform.identity.service import (
        get_lockout_policy,
        issue_jwt,
        verify_password,
    )

    repo = UserRepository()
    log_repo = LoginLogRepository()
    ip_address = _client_ip(request)
    user_agent = request.headers.get("user-agent")

    user = await repo.get_by_login_identifier(db, payload.username)

    # 账号不存在 / 已禁用 / 无密码（如飞书账号）→ 统一拒绝
    if user is None or user.status == "disabled" or not user.password_hash:
        await log_repo.create(
            db,
            status="failed",
            login_type="local",
            # 记下尝试登录的账号：页面「按账号搜索」才能搜到失败的登录尝试
            user_name=payload.username[:100],
            ip_address=ip_address,
            user_agent=user_agent,
            error_message=f"账号不存在或不可用: {payload.username[:64]}",
        )
        await db.commit()
        raise UnauthorizedException("账号或密码错误")

    # 账号已锁定 → 直接拒绝（锁定期间不计数、不再验证密码）
    if user.locked_until is not None and user.locked_until > datetime.now(UTC):
        raise UnauthorizedException("登录失败次数过多，账号已临时锁定，请稍后再试")

    max_failures, lockout_seconds = await get_lockout_policy(db)
    if not verify_password(payload.password, user.password_hash):
        user.failed_login_attempts = (user.failed_login_attempts or 0) + 1
        if user.failed_login_attempts >= max_failures:
            user.locked_until = datetime.now(UTC) + timedelta(seconds=lockout_seconds)
            user.failed_login_attempts = 0
        await log_repo.create(
            db,
            user_id=user.id,
            user_name=user.name,
            status="failed",
            login_type="local",
            ip_address=ip_address,
            user_agent=user_agent,
            error_message="密码错误",
        )
        await db.commit()
        raise UnauthorizedException("账号或密码错误")

    user.failed_login_attempts = 0
    user.locked_until = None
    user.last_login_at = datetime.now(UTC)
    token = await issue_jwt(user, db)
    await _record_login_session(token, user, ip_address, user_agent)
    await log_repo.create(
        db,
        user_id=user.id,
        user_name=user.name,
        status="success",
        login_type="local",
        ip_address=ip_address,
        user_agent=user_agent,
    )
    await db.commit()

    return LocalLoginApiResponse(
        data=TokenResponse(access_token=token, user=UserResponse.model_validate(user)),
    )


# ── 飞书网页应用免登（H5） ───────────────────────────────────────────

# 开关放在运行时配置（core.module_settings → identity.H5_LOGIN_ENABLED），
# 运营可在 Web UI 灰度/关停，不需要改部署环境变量重启。缺行时默认开启（与旧行为一致）。
_H5_LOGIN_SETTING_MODULE = "identity"
_H5_LOGIN_SETTING_KEY = "H5_LOGIN_ENABLED"

# 登录请求内的总预算：外部链路（v2 兑换 → app_access_token → v1 兑换 → user_info）
# 任一步卡住都必须在这个时间内收口，避免 HTTP 请求长时间挂起。
_H5_LOGIN_BUDGET_SECONDS = 5.0


async def _h5_login_enabled() -> bool:
    return await get_module_setting_bool(_H5_LOGIN_SETTING_MODULE, _H5_LOGIN_SETTING_KEY, True)


async def _record_h5_login_failure(
    db: AsyncSession,
    log_repo: LoginLogRepository,
    *,
    ip_address: str | None,
    user_agent: str | None,
    error_message: str,
) -> None:
    """回滚未完成事务并写一条失败登录日志；日志写不进去也不改变登录错误的返回。"""
    await db.rollback()
    try:
        await log_repo.create(
            db,
            status="failed",
            login_type="feishu_h5",
            ip_address=ip_address,
            user_agent=user_agent,
            error_message=error_message,
        )
        await db.commit()
    except Exception:
        logger.exception(
            "Failed to record feishu_h5 login failure",
            extra={"biz_module": "identity", "ip_address": ip_address, "user_agent": user_agent},
        )


@auth_router.get(
    "/h5/config",
    summary="飞书网页应用免登配置（公开）",
    response_model=FeishuH5ConfigApiResponse,
)
async def feishu_h5_config() -> FeishuH5ConfigApiResponse:
    """前端判断是否具备免登条件用。只返回 App ID（可公开），不返回 App Secret。"""
    platform_cfg = get_settings().feishu.platform
    enabled = bool(await _h5_login_enabled() and platform_cfg.app_id)
    return FeishuH5ConfigApiResponse(
        data=FeishuH5ConfigData(enabled=enabled, app_id=platform_cfg.app_id if enabled else ""),
    )


@auth_router.post(
    "/h5/login",
    summary="飞书网页应用免登登录",
    response_model=FeishuH5LoginApiResponse,
)
async def feishu_h5_login(
    payload: FeishuH5LoginRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> FeishuH5LoginApiResponse:
    """用 H5 JSSDK 取到的登录预授权码完成登录（免账号密码、免授权页跳转）。

    公开接口：登录前没有 token，身份由飞书下发的 code 证明；code 一次性、5 分钟有效。
    """
    from app.platform.identity.service import AccountDeletedError, handle_oauth_callback

    if not await _h5_login_enabled():
        raise NotFoundException("未启用飞书网页应用免登")

    ip_address = _client_ip(request)
    user_agent = request.headers.get("user-agent")
    log_repo = LoginLogRepository()
    log_extra = {"biz_module": "identity", "ip_address": ip_address, "user_agent": user_agent}

    try:
        async with asyncio.timeout(_H5_LOGIN_BUDGET_SECONDS):
            user, token = await handle_oauth_callback(db, payload.code, preauth_code=True)
    except TimeoutError:
        # 外部链路超出请求预算：按可重试失败处理，不让请求继续挂住
        error_message = "飞书响应超时，请重试"
        logger.exception("Feishu H5 login timed out", extra=log_extra)
        await _record_h5_login_failure(
            db,
            log_repo,
            ip_address=ip_address,
            user_agent=user_agent,
            error_message=error_message,
        )
        raise UnauthorizedException(error_message) from None
    except Exception as exc:
        # 区分可解释的拒绝原因，避免前端一律显示「登录失败」让用户反复试
        if isinstance(exc, AccountDeletedError):
            error_message = "账号已被删除，请联系管理员处理"
            http_exc: AppException = UnauthorizedException(error_message)
        elif isinstance(exc, PermissionError):
            error_message = f"账号已被禁用: {exc}"
            http_exc = ForbiddenException(error_message)
        else:
            error_message = "飞书免登失败，请改用飞书授权登录"
            http_exc = UnauthorizedException(error_message)
            logger.exception("Feishu H5 login failed", extra=log_extra)

        await _record_h5_login_failure(
            db,
            log_repo,
            ip_address=ip_address,
            user_agent=user_agent,
            error_message=error_message,
        )
        raise http_exc from exc

    await log_repo.create(
        db,
        user_id=user.id,
        user_name=user.name,
        status="success",
        login_type="feishu_h5",
        ip_address=ip_address,
        user_agent=user_agent,
    )
    await db.commit()

    # 会话登记（踢下线用）
    await _record_login_session(token, user, ip_address, user_agent)

    return FeishuH5LoginApiResponse(
        data=TokenResponse(access_token=token, user=UserResponse.model_validate(user)),
    )


@auth_router.get("/login", summary="发起飞书 SSO 登录")
async def login(request: Request) -> RedirectResponse:
    """Generate state token and redirect user to Feishu authorization page.

    state 同时写进短时 httpOnly cookie（`oauth_state`），回调时与 query 里的 state
    做双击提交比对 —— 只校验 JWT 签名无法防「把受害者浏览器导向攻击者 code」的 CSRF。
    """
    from app.platform.identity.service import generate_state_token
    from app.platform.integrations.feishu.oauth import FeishuOAuthClient

    state = generate_state_token()
    oauth = FeishuOAuthClient.from_settings()
    authorize_url = oauth.build_authorize_url(state)
    response = RedirectResponse(url=authorize_url, status_code=302)
    response.set_cookie(
        "oauth_state",
        state,
        max_age=300,
        httponly=True,
        samesite="lax",
        secure=request.url.scheme == "https",
        path="/api/v1/identity/auth",
    )
    return response


@auth_router.get("/callback", summary="飞书 SSO 回调")
async def auth_callback(
    request: Request,
    code: str = Query(...),
    state: str = Query(...),
    db: AsyncSession = Depends(get_db),
) -> RedirectResponse:
    """Handle the OAuth callback from Feishu.

    Exchanges code for tokens, upserts user, generates JWT, then redirects
    to the frontend with the token as a query parameter.
    """
    from app.platform.identity.repository import LoginLogRepository
    from app.platform.identity.service import (
        AccountDeletedError,
        handle_oauth_callback,
        validate_state_token,
    )

    ip_address = _client_ip(request)
    user_agent = request.headers.get("user-agent")
    log_repo = LoginLogRepository()

    # Validate state for CSRF protection：签名/有效期 + 与本次会话的 cookie 比对
    cookie_state = request.cookies.get("oauth_state") or ""
    state_matches = bool(cookie_state) and secrets.compare_digest(cookie_state, state)
    if not state_matches or not validate_state_token(state):
        await log_repo.create(
            db,
            status="failed",
            login_type="feishu_sso",
            ip_address=ip_address,
            user_agent=user_agent,
            error_message="invalid_state: 登录状态已过期",
        )
        await db.commit()
        response = RedirectResponse(url="/login?error=invalid_state", status_code=302)
        response.delete_cookie("oauth_state", path="/api/v1/identity/auth")
        return response

    try:
        user, token = await handle_oauth_callback(db, code)
    except Exception as exc:
        # 区分可解释的拒绝原因，避免一律显示「登录失败，请重试」让用户反复试
        if isinstance(exc, AccountDeletedError):
            error_code = "account_deleted"
            error_message = "账号已被删除，请联系管理员处理"
            logger.exception("OAuth callback rejected: account deleted")
        elif isinstance(exc, PermissionError):
            error_code = "account_disabled"
            error_message = f"账号已被禁用: {exc}"
            logger.exception("OAuth callback rejected: account disabled")
        else:
            error_code = "callback_failed"
            error_message = f"OAuth回调失败: {exc}"
            logger.exception("OAuth callback failed")

        # Rollback any pending transaction before logging the failure
        await db.rollback()
        try:
            await log_repo.create(
                db,
                status="failed",
                login_type="feishu_sso",
                ip_address=ip_address,
                user_agent=user_agent,
                error_message=error_message,
            )
            await db.commit()
        except Exception as log_exc:
            logger.exception("Failed to record login failure: %s", log_exc)
        return RedirectResponse(
            url=f"/login?error={error_code}",
            status_code=302,
        )

    # Record successful login
    await log_repo.create(
        db,
        user_id=user.id,
        user_name=user.name,
        status="success",
        login_type="feishu_sso",
        ip_address=ip_address,
        user_agent=user_agent,
    )
    await db.commit()

    # 会话登记（踢下线用）
    await _record_login_session(token, user, ip_address, user_agent)

    # Redirect to frontend with token
    return RedirectResponse(
        url=f"/auth/callback?token={token}",
        status_code=302,
    )


@auth_router.get("/logout", summary="登出")
async def logout(
    request: Request,
    auth_token: str | None = Cookie(default=None),
) -> RedirectResponse:
    """登出：吊销当前 token 的会话（写入吊销黑名单）后跳登录页。

    前端仍负责清 cookie；这里补上「服务端失效」——否则退出登录后 token 在剩余
    有效期内依然可用（Redis 不可用时只记日志，不阻塞登出）。
    """
    token = None
    auth = request.headers.get("Authorization", "")
    if auth.startswith("Bearer "):
        token = auth.removeprefix("Bearer ")
    token = token or auth_token

    if token:
        try:
            import jwt as pyjwt

            from app.platform.identity.session import revoke_session

            payload = pyjwt.decode(token, get_settings().SECRET_KEY, algorithms=["HS256"])
            jti = payload.get("jti")
            if jti:
                await revoke_session(jti)
        except Exception:
            logger.warning("登出时吊销会话失败（不阻塞登出）", exc_info=True)

    return RedirectResponse(
        url="/login",
        status_code=302,
    )


# ── Current User ────────────────────────────────────────────────────


@user_router.get("/me", summary="获取当前登录用户信息", response_model=CurrentUserApiResponse)
async def get_me(
    current_user: RequiredUser,
    db: AsyncSession = Depends(get_db),
) -> Any:
    """Return the currently authenticated user's profile.

    Authentication via Bearer header or auth_token cookie.

    #219：姓名 / 手机 / 邮箱 / 部门 / 职务 / 工号 / 头像以 HR 员工档案为准，
    账号表只提供认证字段。逐字段「HR 有值才覆盖」——HR 档案存在但某字段尚未
    同步（如部门为空、last_synced_at 为空）时必须回退登录快照，否则个人中心
    会被空值清空，与用户管理列表的口径也不一致。
    """
    payload = UserResponse.model_validate(current_user)
    open_id = (current_user.feishu_open_id or "").strip()
    if open_id:
        from app.modules.hr.public_api import get_profile_by_open_id

        profile = await get_profile_by_open_id(db, open_id)
        if profile is not None:
            department_names = profile.get("department_names") or []
            payload = payload.model_copy(
                update={
                    "name": profile.get("name") or payload.name,
                    "mobile": profile.get("mobile") or payload.mobile,
                    "email": profile.get("email") or payload.email,
                    "department": (department_names[-1] if department_names else None) or payload.department,
                    "position": profile.get("job_title_name") or payload.position,
                    "employee_no": profile.get("employee_no") or payload.employee_no,
                    "avatar_url": profile.get("avatar_url") or payload.avatar_url,
                }
            )
    return build_response(data=payload.model_dump())


# ── Departments ─────────────────────────────────────────────────────


def _build_department_tree(
    depts: list[Any],
    parent_id: str | None = None,
) -> list[DepartmentTreeNode]:
    """递归构建部门树。"""
    result: list[DepartmentTreeNode] = []
    for d in depts:
        if d.parent_feishu_department_id == parent_id or (parent_id is None and not d.parent_feishu_department_id):
            node = DepartmentTreeNode(
                id=d.id,
                feishu_department_id=d.feishu_department_id,
                name=d.name,
                member_count=d.member_count,
                leader_user_id=d.leader_user_id,
                order=d.order,
                children=_build_department_tree(
                    depts,
                    d.feishu_department_id,
                ),
            )
            result.append(node)
    return result


@dept_router.get("", summary="获取部门列表 / 组织架构树", response_model=DepartmentListApiResponse)
async def list_departments(
    current_user: RequiredUser,
    tree: bool = Query(False, description="是否返回树形结构"),
    db: AsyncSession = Depends(get_db),
) -> Any:
    """获取所有部门。传 ?tree=true 返回层级组织架构树。"""
    repo = DepartmentRepository()
    depts = await repo.list_all(db)

    if tree:
        nodes = _build_department_tree(depts, parent_id=None)
        return build_response(data=[n.model_dump() for n in nodes])

    return build_response(
        data=[DepartmentResponse.model_validate(d).model_dump() for d in depts],
    )


@dept_router.get("/{dept_id}", summary="获取部门详情", response_model=DepartmentApiResponse)
async def get_department(
    dept_id: str,
    current_user: RequiredUser,
    db: AsyncSession = Depends(get_db),
) -> Any:
    """按 open_department_id 获取单个部门详情。"""
    repo = DepartmentRepository()
    dept = await repo.get_by_feishu_id(db, dept_id)
    if dept is None:
        raise NotFoundException("部门")
    return build_response(data=DepartmentResponse.model_validate(dept).model_dump())


# ── Personnel ───────────────────────────────────────────────────────


@personnel_router.get("", response_model=PersonnelListApiResponse, summary="获取人员名单")
async def list_personnel(
    current_user: RequiredUser,
    department_id: str | None = Query(None, description="按部门 ID 筛选"),
    keyword: str | None = Query(None, description="按姓名搜索"),
    feishu_bound_only: bool = Query(False, description="仅返回已绑定飞书身份的用户"),
    offset: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    db: AsyncSession = Depends(get_db),
) -> Any:
    """分页获取所有人员名单，支持按部门和姓名筛选。"""
    repo = UserRepository()
    users, total = await repo.list_all(
        db,
        department_id=department_id,
        keyword=keyword,
        feishu_bound_only=feishu_bound_only,
        offset=offset,
        limit=limit,
    )

    items = [PersonnelItem.model_validate(u).model_dump() for u in users]
    resp = PersonnelListResponse(
        items=items,
        total=total,
        offset=offset,
        limit=limit,
    )
    return build_response(data=resp.model_dump())


# ── Sync ────────────────────────────────────────────────────────────


@sync_router.post(
    "/departments",
    summary="触发飞书组织架构同步（异步）",
    response_model=SyncDepartmentsTriggerApiResponse,
)
async def trigger_sync_departments(
    ctx: PermissionContext = Depends(require_permission("platform:config:manage")),
    settings: Settings = Depends(get_settings),
) -> Any:
    """POST 触发一次飞书组织架构同步，后台执行不阻塞，立即返回。"""
    # root_id 允许为空：为空时由 get_all_departments 自动从「应用可见范围内的部门」出发
    # （应用可见范围通常不含根部门 "0"，硬编码 "0" 会报 40004 no dept authority error）
    from app.shared.module_settings import get_platform_setting

    root_id = (await get_platform_setting("identity", "FEISHU_SYNC_ROOT_DEPT_ID", "")).strip() or None

    from app.platform.integrations.feishu.sync import sync_departments

    await submit_job("identity.sync-departments", lambda _job_id: sync_departments(root_id))
    logger.info("Department sync triggered for root=%s", root_id or "(自动：可见范围内的部门)")
    return build_response(
        data={"message": "组织架构同步已触发", "root_dept_id": root_id or "auto"},
    )


@sync_router.post(
    "/members",
    summary="触发飞书成员同步（异步）",
    response_model=SyncMembersTriggerApiResponse,
)
async def trigger_sync_members(
    ctx: PermissionContext = Depends(require_permission("platform:config:manage")),
    settings: Settings = Depends(get_settings),
) -> Any:
    """POST 触发一次飞书成员同步，后台执行不阻塞，立即返回。"""
    # target_id 允许为空：为空时由 sync_members 自动从「应用可见范围内的部门」出发
    from app.shared.module_settings import get_platform_setting

    target_id = (await get_platform_setting("identity", "FEISHU_SYNC_MEMBER_DEPT_ID", "")).strip() or None

    from app.platform.integrations.feishu.sync import sync_members

    await submit_job("identity.sync-members", lambda _job_id: sync_members(target_id))
    logger.info("Member sync triggered for target=%s", target_id or "(自动)")
    return build_response(
        data={"message": "成员同步已触发", "target_dept_id": target_id or "auto"},
    )


@sync_router.post(
    "/all",
    summary="同步 Livzon 助手飞书通讯录（部门 + 成员，后台执行）",
    response_model=SyncAllTriggerApiResponse,
)
async def trigger_sync_all(
    ctx: PermissionContext = Depends(require_permission("platform:config:manage")),
) -> Any:
    """POST 触发一次「部门 + 成员」全量同步。

    全量同步耗时较长（数百人约 50 秒），按项目规范走后台任务、不阻塞请求；
    结果写入飞书配置的 last_sync_status / last_sync_message / last_synced_at。
    """
    from app.platform.identity.service import sync_livzon_feishu_contacts_all

    await submit_job("identity.sync-all", lambda _job_id: sync_livzon_feishu_contacts_all())
    logger.info("Livzon Feishu contacts sync (departments + members) triggered")
    return build_response(
        data={
            "status": "ok",
            "message": "通讯录同步已在后台开始（部门 + 成员），约 1 分钟后刷新本页查看结果。",
        },
    )


# 用户管理页的「同步飞书用户信息」入口已下线（#219）：
# 人员属性统一以 HR 员工档案为唯一来源、在列表接口实时装配，
# 不再保留「把飞书写回 identity.users」的入口，避免两套口径并存。
# 组织与人员同步请走 HR 模块：POST /api/v1/hr/org/sync。


# ── Livzon Feishu Config ──────────────────────────────────────────

feishu_config_router = APIRouter(prefix="/feishu-config", tags=["Livzon 飞书配置"])


@feishu_config_router.get("", summary="获取 Livzon 飞书配置", response_model=FeishuConfigApiResponse)
async def get_feishu_config(
    ctx: PermissionContext = Depends(require_permission("platform:config:read")),
    db: AsyncSession = Depends(get_db),
) -> FeishuConfigApiResponse:
    """获取当前 Livzon 飞书配置"""
    from app.platform.identity.service import get_livzon_feishu_config_response

    config = await get_livzon_feishu_config_response(db)
    return FeishuConfigApiResponse(data=config)


@feishu_config_router.put("", summary="保存 Livzon 飞书配置", response_model=FeishuConfigApiResponse)
async def save_feishu_config(
    payload: FeishuConfigUpsert,
    ctx: PermissionContext = Depends(require_permission("platform:config:manage")),
    db: AsyncSession = Depends(get_db),
) -> FeishuConfigApiResponse:
    """保存 Livzon 飞书配置"""
    from app.platform.identity.service import save_livzon_feishu_config

    config = await save_livzon_feishu_config(db, payload)
    await db.commit()
    return FeishuConfigApiResponse(data=config)


@feishu_config_router.post("/test", summary="测试 Livzon 飞书配置", response_model=FeishuDiagnosticApiResponse)
async def test_feishu_config(
    ctx: PermissionContext = Depends(require_permission("platform:config:manage")),
    payload: FeishuConfigUpsert | None = None,
    db: AsyncSession = Depends(get_db),
) -> FeishuDiagnosticApiResponse:
    """测试 Livzon 飞书配置连接"""
    from app.platform.identity.service import diagnose_livzon_feishu_config

    result = await diagnose_livzon_feishu_config(db, payload)
    return FeishuDiagnosticApiResponse(data=result)


feishu_callback_router = APIRouter(prefix="/feishu", tags=["飞书回调"])


@feishu_callback_router.post(
    "/card-callback",
    summary="飞书交互卡片 HTTP 回调（公开签名校验）",
    response_model=FeishuCardCallbackResponse,
    response_model_exclude_none=True,
)
async def feishu_card_callback(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> FeishuCardCallbackResponse:
    """接收飞书交互卡片 HTTP 回调（无用户 JWT，改由 Encrypt Key 签名 + Verification Token 校验）."""
    from app.platform.identity.service import handle_livzon_feishu_card_callback

    raw_body = await request.body()
    try:
        parsed = json.loads(raw_body.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise BadRequestException("飞书回调请求体必须为合法 JSON") from exc
    if not isinstance(parsed, dict):
        raise BadRequestException("飞书回调请求体必须为 JSON 对象")

    result = await handle_livzon_feishu_card_callback(
        db,
        payload=parsed,
        raw_body=raw_body,
        timestamp=request.headers.get("X-Lark-Request-Timestamp"),
        nonce=request.headers.get("X-Lark-Request-Nonce"),
        signature=request.headers.get("X-Lark-Signature"),
    )
    await db.commit()
    return FeishuCardCallbackResponse.model_validate(result)


# ── Login Logs ─────────────────────────────────────────────────────

login_log_router = APIRouter(prefix="/login-logs", tags=["登录记录"])


@login_log_router.get("", summary="查询登录记录", response_model=LoginLogListApiResponse)
async def list_login_logs(
    ctx: PermissionContext = Depends(require_permission("platform:audit:read")),
    status: str | None = Query(None, description="筛选状态：success / failed"),
    keyword: str | None = Query(None, description="按账号搜索"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
) -> Any:
    """分页查询登录记录，支持按状态和账号筛选。"""
    from app.platform.identity.repository import LoginLogRepository
    from app.platform.identity.schemas import LoginLogListResponse, LoginLogResponse

    repo = LoginLogRepository()
    logs, total = await repo.list_logs(
        db,
        status=status,
        keyword=keyword,
        page=page,
        page_size=page_size,
    )

    # 头像一次性批量取（登录记录表只存 user_name，头像在 identity.users 上）：
    # 失败登录可能没有 user_id，此时留空由前端按姓名首字兜底。
    from sqlalchemy import select

    log_user_ids = {log.user_id for log in logs if log.user_id is not None}
    avatar_by_user_id: dict[uuid.UUID, str | None] = {}
    if log_user_ids:
        avatar_rows = await db.execute(
            select(User.id, User.avatar_thumb, User.avatar_url).where(User.id.in_(log_user_ids))
        )
        avatar_by_user_id = {row[0]: row[1] or row[2] for row in avatar_rows.all()}

    items = []
    for log in logs:
        payload = LoginLogResponse.model_validate(log).model_dump()
        payload["avatar_url"] = avatar_by_user_id.get(log.user_id) if log.user_id else None
        items.append(payload)
    resp = LoginLogListResponse(
        items=items,
        total=total,
        page=page,
        page_size=page_size,
    )
    return build_response(data=resp.model_dump())


# ── 用户管理（管理页）──────────────────────────────────────────────


@user_router.get("/users", summary="用户管理列表", response_model=UserManagementListApiResponse)
async def list_users_management(
    ctx: PermissionContext = Depends(require_permission("platform:user:read")),
    keyword: str | None = Query(None, description="按姓名/账号/邮箱/手机号搜索"),
    status: str | None = Query(None, description="按状态筛选"),
    auth_source: str | None = Query(None, description="按账号来源筛选：local / feishu"),
    unbound_only: bool = Query(False, description="仅返回未绑定飞书身份的账号"),
    must_change_password: bool | None = Query(None, description="按「待改密」筛选"),
    offset: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
) -> Any:
    repo = UserRepository()
    # 超管账号只对超管可见：非超管即使有 platform:user:read，也不返回超管行
    # （否则会泄露超管姓名、联系方式与所持角色）。
    from app.platform.permission.public_api import list_superuser_user_ids, user_is_superuser

    super_ids = set(await list_superuser_user_ids(db))
    exclude_user_ids = None if await user_is_superuser(db, ctx.user) else list(super_ids)

    # #219：列表展示值以 HR 档案为准，搜索也要覆盖 HR 侧命中的人（姓名/工号/手机号），
    # 否则会出现「列表显示 HR 新姓名却搜不到」。两次查询均为百级 IN 查询，无 N+1。
    from app.modules.hr.public_api import get_profiles_by_open_ids, search_profile_open_ids

    keyword_open_ids = await search_profile_open_ids(db, keyword) if keyword else []
    users, total = await repo.list_users(
        db,
        keyword=keyword,
        keyword_open_ids=keyword_open_ids,
        status=status,
        auth_source=auth_source,
        unbound_only=unbound_only,
        must_change_password=must_change_password,
        exclude_user_ids=exclude_user_ids,
        offset=offset,
        limit=limit,
    )
    items = []
    user_ids = [u.id for u in users]
    roles_map = await repo.get_roles_for_users(db, user_ids)
    role_briefs_map = await get_role_briefs_by_user_ids(db, user_ids)
    # 需要已移出的历史档案来区分「在职」与「已离职/调出」，故 include_inactive=True
    profiles = await get_profiles_by_open_ids(
        db,
        [u.feishu_open_id or "" for u in users],
        include_inactive=True,
    )
    for u in users:
        item = UserManagementItem.model_validate(u)
        item.roles = roles_map.get(u.id, [])
        item.role_details = [
            RoleBrief(
                id=brief.id,
                name=brief.name,
                module_code=brief.module_code,
                module_name=_MODULE_NAME_BY_CODE.get(brief.module_code or ""),
            )
            for brief in role_briefs_map.get(u.id, [])
        ]
        # 批量操作的复选框据此置灰（前端体验层，后端批量接口仍逐条校验）
        item.is_superuser = u.id in super_ids
        profile = profiles.get((u.feishu_open_id or "").strip())
        if profile is not None:
            # 姓名/联系方式/工号/部门/职务/头像都以 HR 为唯一来源，本地列仅作缺值回退
            item.name = profile.get("name") or item.name
            item.mobile = profile.get("mobile") or item.mobile
            item.email = profile.get("email") or item.email
            item.employee_no = profile.get("employee_no") or item.employee_no
            item.position = profile.get("job_title_name") or item.position
            department_names = profile.get("department_names") or []
            item.department = department_names[-1] if department_names else item.department
            # 头像同样以 HR 为准：前端优先消费 avatar_thumb，本地旧快照不能覆盖 HR 值
            avatar = profile.get("avatar_url") or item.avatar_url
            item.avatar_url = avatar
            item.avatar_thumb = avatar or item.avatar_thumb
            item.has_profile = True
            # 在职口径：先用 HR 的 is_current 近似（staff_status 上游尚未落值）
            if profile.get("is_current"):
                item.employment_status = "active"
                item.employment_label = "在职"
            else:
                item.employment_status = "left"
                item.employment_label = "已离职/调出"
        else:
            item.has_profile = False
            item.employment_status = None
            item.employment_label = "未建档案"
        items.append(item.model_dump())
    resp = UserManagementListResponse(items=items, total=total, offset=offset, limit=limit)
    return build_response(data=resp.model_dump())


@user_router.get(
    "/users/lookup",
    summary="人员下拉（仅启用账号）",
    response_model=UserLookupListApiResponse,
)
async def lookup_users(
    current_user: RequiredUser,
    keyword: str | None = Query(None, description="按姓名/账号/工号/手机号搜索"),
    feishu_bound_only: bool = Query(False, description="仅返回已绑定飞书身份的账号"),
    offset: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
) -> Any:
    """选人组件的数据源：只返回「HR 在册且已有系统账号」的启用人员。

    与「用户管理」列表的区别：
    - 固定 ``status=active``：停用账号不参与任何选人；
    - 只列 HR 在册档案（``hr.employee_profiles.is_current=true``）对应的账号：
      已离职/调出、以及没有 HR 档案的本地账号（如 admin、测试账号）都不参与选人；
    - 只返回展示字段（姓名 / 账号 / 部门 / 职务 / 头像），不含联系方式与角色；
    - 沿用同一条保护规则：非超管调用时看不到超管账号；
    - ``feishu_bound_only=true`` 时只返回已绑定飞书身份的账号（审批人、整改负责人
      等需要收飞书通知的场景用），口径与 ``identity/personnel`` 一致。

    准入只要求登录（不再挂 ``platform:person:lookup``）：选人下拉是各业务模块、
    模块负责人授权页的基础能力，挂平台级权限码会让负责人必须先持有一枚与本事
    无关的平台权限才能维护本模块角色与授权。
    """
    from app.platform.permission.public_api import list_superuser_user_ids, user_is_superuser

    repo = UserRepository()
    super_ids = set(await list_superuser_user_ids(db))
    exclude_user_ids = None if await user_is_superuser(db, current_user) else list(super_ids)

    # 展示值与搜索口径都以 HR 档案为准（与用户管理列表一致）：
    # 否则会出现「列表显示 HR 新姓名，按新姓名却搜不到」。
    from app.modules.hr.public_api import get_profiles_by_open_ids, search_profile_open_ids

    keyword_open_ids = await search_profile_open_ids(db, keyword) if keyword else []
    users, total = await repo.list_users(
        db,
        keyword=keyword,
        keyword_open_ids=keyword_open_ids,
        status="active",
        exclude_user_ids=exclude_user_ids,
        feishu_bound_only=feishu_bound_only,
        hr_in_service_only=True,
        offset=offset,
        limit=limit,
    )
    profiles = await get_profiles_by_open_ids(db, [u.feishu_open_id or "" for u in users])
    items: list[UserLookupItem] = []
    for u in users:
        profile = profiles.get((u.feishu_open_id or "").strip())
        name = u.name
        department = u.department
        position = u.position
        avatar_url = u.avatar_url
        if profile is not None:
            name = profile.get("name") or name
            position = profile.get("job_title_name") or position
            department_names = profile.get("department_names") or []
            department = department_names[-1] if department_names else department
            avatar_url = profile.get("avatar_url") or avatar_url
        items.append(
            UserLookupItem(
                id=u.id,
                name=name,
                username=u.username,
                department=department,
                position=position,
                avatar_url=avatar_url,
            )
        )
    resp = UserLookupListResponse(items=items, total=total)
    return build_response(data=resp.model_dump())


@user_router.post(
    "/ensure-by-profile",
    summary="按 HR 员工档案预建/复用平台账号（登录前授权用）",
    response_model=EnsureIdentityUserApiResponse,
)
async def ensure_user_by_employee_profile(
    payload: EnsureIdentityUserRequest,
    ctx: PermissionContext = Depends(require_permission("platform:user:manage")),
    db: AsyncSession = Depends(get_db),
) -> Any:
    """幂等地把 HR 员工物化成平台账号，返回 ``user_id`` 供授权挂载。

    被授权人可能从未登录过；首次飞书登录会按 ``feishu_open_id`` 认领同一行。
    """
    from app.platform.identity.service import ensure_identity_user as _ensure_identity_user

    user = await _ensure_identity_user(db, payload.employee_profile_id)
    return build_response(data=EnsureIdentityUserData(user_id=user.id).model_dump(mode="json"))


@user_router.post(
    "/users",
    summary="新建本地用户（初始密码留空则自动生成）",
    response_model=UserCreateApiResponse,
)
async def create_user_management(
    payload: LocalUserCreate,
    ctx: PermissionContext = Depends(require_permission("platform:user:manage")),
    db: AsyncSession = Depends(get_db),
) -> Any:
    """新建本地账号。

    - `password` 留空：后端生成 12 位随机密码，明文只在本次响应里返回一次（不落库）；
    - 传了 `password`：按管理员指定值设置，响应不含明文；
    - 两种情况都置 `must_change_password`，用户首次登录必须自行改密 —— 一次性密码
      不应该变成长期凭据。
    """
    from app.platform.identity.service import (
        generate_random_password,
        hash_password,
        validate_password_strength,
    )

    repo = UserRepository()
    existing = await repo.get_by_username(db, payload.username)
    if existing is not None:
        raise DuplicateException("账号", payload.username)

    generated: str | None = None
    if payload.password:
        strength_error = validate_password_strength(payload.password)
        if strength_error:
            raise BadRequestException(strength_error)
        password = payload.password
    else:
        generated = generate_random_password()
        password = generated

    user = await repo.create(
        db,
        name=payload.name,
        username=payload.username,
        password_hash=hash_password(password),
        email=payload.email,
        mobile=payload.mobile,
        employee_no=payload.employee_no,
        department=payload.department,
        position=payload.position,
        status=payload.status,
        auth_source="local",
        must_change_password=True,
    )
    # 审计只记「是否自动生成」，绝不记录密码明文
    await record_audit_log(
        db,
        user=ctx.user,
        action="user.create",
        resource_type="user",
        resource_id=user.id,
        new_value={
            "username": payload.username,
            "name": payload.name,
            "status": payload.status,
            "password_generated": generated is not None,
        },
    )
    await db.commit()
    data = UserCreateData.model_validate(user).model_copy(update={"initial_password": generated})
    return build_response(data=data.model_dump())


@user_router.put("/users/{user_id}", summary="更新用户", response_model=UserManagementApiResponse)
async def update_user_management(
    user_id: uuid.UUID,
    payload: UserManagementUpdate,
    ctx: PermissionContext = Depends(require_permission("platform:user:manage")),
    db: AsyncSession = Depends(get_db),
) -> Any:
    from app.core.exceptions import NotFoundException

    repo = UserRepository()
    user = await repo.get_by_id(db, user_id)
    if user is None:
        raise NotFoundException("用户")

    # 超管保护 + 防越级：非超管不能操作超管账号；下级管理员只能管理权限严格低于自己的账号
    from app.platform.permission.public_api import guard_manage_target

    await guard_manage_target(db, actor=ctx.user, target=user)

    # 防自我提权：不能修改自己的账号状态
    if user.id == ctx.user.id and payload.status is not None and payload.status != user.status:
        raise ForbiddenException("不能修改自己的状态")

    # 已绑定飞书的账号：人员资料以飞书为准（每次登录自动同步，手工改了也会被覆盖），
    # 因此禁止手工修改；状态属于平台侧管理字段，仍允许修改
    # （状态另有表格上的「启用 / 禁用」按钮）。
    if user.feishu_open_id or user.feishu_user_id:
        managed_fields = {
            "name": "姓名",
            "email": "邮箱",
            "mobile": "手机号",
            "employee_no": "工号",
            "department": "部门",
            "position": "职位",
        }
        changed_labels = [
            label
            for field_name, label in managed_fields.items()
            if getattr(payload, field_name) is not None and getattr(payload, field_name) != getattr(user, field_name)
        ]
        if changed_labels:
            raise ForbiddenException(
                f"该账号已绑定飞书，{'、'.join(changed_labels)}由飞书自动同步，不能手工修改",
            )

    # 登录用户名创建后不允许修改：它是登录凭据与审计追溯的锚点，改名会让历史记录难以对应
    if payload.username is not None and payload.username.strip() != (user.username or ""):
        raise ForbiddenException("账号创建后不允许修改，如需更换请新建账号")

    if payload.name is not None:
        user.name = payload.name
    if payload.email is not None:
        user.email = payload.email
    if payload.mobile is not None:
        user.mobile = payload.mobile
    if payload.employee_no is not None:
        user.employee_no = payload.employee_no
    if payload.department is not None:
        user.department = payload.department
    if payload.position is not None:
        user.position = payload.position

    # 停用超管账号受「至少保留 2 名生效超管」约束（与删除、撤销授权同口径）
    status_changed = payload.status is not None and payload.status != user.status
    if status_changed and payload.status == "disabled":
        from app.platform.permission.public_api import assert_superadmin_disable_allowed

        await assert_superadmin_disable_allowed(db, user.id)

    if payload.status is not None:
        user.status = payload.status

    await record_audit_log(
        db,
        user=ctx.user,
        action="user.update",
        resource_type="user",
        resource_id=user.id,
        old_value={"username": user.username, "name": user.name, "status": user.status},
        new_value={
            "username": user.username,
            "name": payload.name if payload.name is not None else user.name,
            "status": payload.status if payload.status is not None else user.status,
        },
    )
    await db.commit()

    # 状态变更后立即失效权限缓存；停用还要吊销现有会话，避免旧 token 继续按原权限放行。
    if status_changed:
        from app.platform.permission.public_api import evict_user_permission_cache

        if payload.status == "disabled":
            from app.platform.identity.session import revoke_all_user_sessions

            try:
                await revoke_all_user_sessions(user.id)
            except Exception:
                logger.warning("停用账号后吊销会话失败 user_id=%s", user.id, exc_info=True)
        await evict_user_permission_cache(user.id)

    return build_response(data=UserManagementItem.model_validate(user).model_dump())


@user_router.post(
    "/users/batch-status",
    summary="批量启用 / 禁用账号",
    response_model=UserBatchStatusApiResponse,
)
async def batch_update_user_status(
    payload: UserBatchStatusRequest,
    ctx: PermissionContext = Depends(require_permission("platform:user:manage")),
    db: AsyncSession = Depends(get_db),
) -> Any:
    """批量启用 / 禁用账号（单次最多 100 个）。

    逐条复用单条更新的保护规则：不能改自己、不能操作系统内置账号、非超管不能操作
    超管或权限更高的账号。失败条目不影响其他条目，结果里返回失败原因。
    状态与目标一致的条目按幂等处理（计入成功，不写审计）。
    """
    from app.platform.identity.service import SYSTEM_ADMIN_USERNAME
    from app.platform.permission.public_api import (
        assert_superadmin_disable_allowed,
        evict_user_permission_cache,
        guard_manage_target,
    )

    repo = UserRepository()
    succeeded: list[uuid.UUID] = []
    failed: list[UserBatchFailure] = []
    changed_user_ids: set[uuid.UUID] = set()
    disabled_user_ids: set[uuid.UUID] = set()

    # dict.fromkeys 去重且保持顺序：前端重复选同一条不应重复处理
    for user_id in dict.fromkeys(payload.user_ids):
        user = await repo.get_by_id(db, user_id)
        if user is None:
            failed.append(UserBatchFailure(id=user_id, reason="账号不存在或已删除"))
            continue
        if user.id == ctx.user.id:
            failed.append(UserBatchFailure(id=user.id, username=user.username, reason="不能修改自己的状态"))
            continue
        if (user.username or "").strip().lower() == SYSTEM_ADMIN_USERNAME.lower():
            failed.append(UserBatchFailure(id=user.id, username=user.username, reason="系统内置账号不允许批量修改"))
            continue

        try:
            await guard_manage_target(db, actor=ctx.user, target=user)
        except ForbiddenException as exc:
            failed.append(
                UserBatchFailure(id=user.id, username=user.username, reason=exc.message or "无权操作该账号"),
            )
            continue

        if user.status == payload.status:
            succeeded.append(user.id)
            continue

        # 批量停用同样受「至少保留 2 名生效超管」约束
        if payload.status == "disabled" and user.status != "disabled":
            try:
                await assert_superadmin_disable_allowed(db, user.id)
            except ForbiddenException as exc:
                failed.append(
                    UserBatchFailure(id=user.id, username=user.username, reason=exc.message or "无法停用该账号"),
                )
                continue

        old_status = user.status
        user.status = payload.status
        user.updated_by = ctx.user.id
        # flush 让同批后续的「至少保留 2 名超管」判断能看到本次停用
        await db.flush()
        changed_user_ids.add(user.id)
        if payload.status == "disabled":
            disabled_user_ids.add(user.id)
        await record_audit_log(
            db,
            user=ctx.user,
            action="user.update",
            resource_type="user",
            resource_id=user.id,
            old_value={"username": user.username, "status": old_status},
            new_value={"username": user.username, "status": payload.status, "batch": True},
        )
        succeeded.append(user.id)

    await db.commit()

    # 状态变更后立即失效权限缓存；停用还要吊销现有会话，避免旧 token 继续按原权限放行。
    for user_id in changed_user_ids:
        if user_id in disabled_user_ids:
            from app.platform.identity.session import revoke_all_user_sessions

            try:
                await revoke_all_user_sessions(user_id)
            except Exception:
                logger.warning("批量停用账号后吊销会话失败 user_id=%s", user_id, exc_info=True)
        await evict_user_permission_cache(user_id)

    return build_response(data=UserBatchStatusData(succeeded=succeeded, failed=failed).model_dump())


@user_router.post(
    "/users/batch-delete",
    summary="批量删除账号（仅超级管理员，软删除）",
    response_model=UserBatchDeleteApiResponse,
)
async def batch_delete_users(
    payload: UserBatchDeleteRequest,
    ctx: PermissionContext = Depends(require_permission("platform:user:manage")),
    db: AsyncSession = Depends(get_db),
) -> Any:
    """批量删除账号（单次最多 100 个）。

    逐条复用单条删除的全部护栏：仅超级管理员、不能删自己、不能删系统内置账号、
    不能删引导账号、不能删最后一个超级管理员。失败条目不影响其他条目，结果里返回失败原因。
    删除动作与单条删除一致：软删除 + 清空角色授权 + 审计；会话在提交后吊销，
    Redis 不可用时只降级为「会话未吊销」，不回滚已完成的删除。
    """
    from app.platform.identity.service import (
        BOOTSTRAP_ACCOUNT_DELETE_FORBIDDEN,
        SYSTEM_ADMIN_USERNAME,
        is_bootstrap_username,
    )
    from app.platform.identity.session import revoke_all_user_sessions
    from app.platform.permission.public_api import (
        assert_superadmin_removal_allowed,
        revoke_all_user_grants,
        user_is_superuser,
    )

    if not await user_is_superuser(db, ctx.user):
        raise ForbiddenException("只有超级管理员可以删除账号")

    repo = UserRepository()
    succeeded: list[uuid.UUID] = []
    failed: list[UserBatchFailure] = []
    deleted_ids: list[uuid.UUID] = []

    # dict.fromkeys 去重且保持顺序：前端重复选同一条不应重复处理
    for user_id in dict.fromkeys(payload.user_ids):
        user = await repo.get_by_id(db, user_id)
        if user is None:
            failed.append(UserBatchFailure(id=user_id, reason="账号不存在或已删除"))
            continue
        if user.id == ctx.user.id:
            failed.append(UserBatchFailure(id=user.id, username=user.username, reason="不能删除当前登录账号"))
            continue
        if (user.username or "").strip().lower() == SYSTEM_ADMIN_USERNAME.lower():
            failed.append(UserBatchFailure(id=user.id, username=user.username, reason="系统内置账号不允许删除"))
            continue
        if is_bootstrap_username(user.username):
            failed.append(
                UserBatchFailure(
                    id=user.id,
                    username=user.username,
                    reason=BOOTSTRAP_ACCOUNT_DELETE_FORBIDDEN,
                )
            )
            continue

        try:
            await assert_superadmin_removal_allowed(db, user.id)
        except ForbiddenException as exc:
            failed.append(UserBatchFailure(id=user.id, username=user.username, reason=str(exc)))
            continue

        old_value = {
            "username": user.username,
            "name": user.name,
            "status": user.status,
            "auth_source": user.auth_source,
        }
        # soft_delete_user 内部 flush：同批后续的「最后一个超管」判断能看到本次删除
        await repo.soft_delete_user(db, user, operator_id=ctx.user.id)
        revoked_grants = await revoke_all_user_grants(db, user.id)
        await record_audit_log(
            db,
            user=ctx.user,
            action="user.delete",
            resource_type="user",
            resource_id=user.id,
            old_value=old_value,
            new_value={
                "is_deleted": True,
                "status": "disabled",
                "revoked_grants": revoked_grants,
                "batch": True,
            },
        )
        succeeded.append(user.id)
        deleted_ids.append(user.id)

    await db.commit()

    # 会话存放在 Redis，提交成功之后再吊销：事务回滚时不应把用户误踢下线。
    for deleted_id in deleted_ids:
        try:
            await revoke_all_user_sessions(deleted_id)
        except Exception:
            logger.warning("批量删除账号后吊销会话失败 user_id=%s", deleted_id, exc_info=True)

    return build_response(data=UserBatchDeleteData(succeeded=succeeded, failed=failed).model_dump())


@user_router.delete(
    "/users/{user_id}",
    summary="删除用户（仅超级管理员，软删除）",
    response_model=UserDeleteApiResponse,
)
async def delete_user_management(
    user_id: uuid.UUID,
    ctx: PermissionContext = Depends(require_permission("platform:user:manage")),
    db: AsyncSession = Depends(get_db),
) -> Any:
    """删除账号：软删除 + 禁用，并清空角色授权、吊销在线会话。

    「仅超级管理员」在 handler 内显式判定：`platform:user:manage` 同时授予普通账号
    管理员（如 admin_account_manager），只靠权限码拦不住。

    账号名不会被释放——`uq_identity_users_username` 不区分 `is_deleted`，删除后同名
    账号无法重建；如需复用名称，请另建新名（或后续做改名迁移）。

    软删行仍占用飞书身份唯一约束，因此本人再次飞书登录时会**原地复活该行**
    （`auth_source=feishu` 时）：复活后零权限，需管理员重新授予角色。要彻底阻断
    登录请改用「禁用」，不要用「删除」。
    """
    from app.core.exceptions import NotFoundException
    from app.platform.identity.service import (
        BOOTSTRAP_ACCOUNT_DELETE_FORBIDDEN,
        SYSTEM_ADMIN_USERNAME,
        is_bootstrap_username,
    )
    from app.platform.identity.session import revoke_all_user_sessions
    from app.platform.permission.public_api import (
        assert_superadmin_removal_allowed,
        revoke_all_user_grants,
        user_is_superuser,
    )

    if not await user_is_superuser(db, ctx.user):
        raise ForbiddenException("只有超级管理员可以删除账号")

    repo = UserRepository()
    user = await repo.get_by_id(db, user_id)
    if user is None:
        raise NotFoundException("用户")

    if user.id == ctx.user.id:
        raise ForbiddenException("不能删除当前登录账号")
    if (user.username or "").strip().lower() == SYSTEM_ADMIN_USERNAME.lower():
        raise ForbiddenException("系统内置账号不允许删除")
    if is_bootstrap_username(user.username):
        # 软删不释放用户名：删掉引导账号会让下次启动撞 uq_identity_users_username。
        raise ForbiddenException(BOOTSTRAP_ACCOUNT_DELETE_FORBIDDEN)

    await assert_superadmin_removal_allowed(db, user.id)

    old_value = {
        "username": user.username,
        "name": user.name,
        "status": user.status,
        "auth_source": user.auth_source,
    }
    await repo.soft_delete_user(db, user, operator_id=ctx.user.id)
    revoked_grants = await revoke_all_user_grants(db, user.id)
    await record_audit_log(
        db,
        user=ctx.user,
        action="user.delete",
        resource_type="user",
        resource_id=user.id,
        old_value=old_value,
        new_value={"is_deleted": True, "status": "disabled", "revoked_grants": revoked_grants},
    )
    await db.commit()

    # 会话存放在 Redis，提交成功之后再吊销：事务回滚时不应把用户误踢下线。
    # Redis 不可用时只降级为「会话未吊销」，不能让已完成的删除返回失败。
    try:
        revoked_sessions = await revoke_all_user_sessions(user.id)
    except Exception:
        logger.warning("删除账号后吊销会话失败 user_id=%s", user.id, exc_info=True)
        revoked_sessions = 0

    return build_response(
        data=UserDeleteData(
            id=user.id,
            username=user.username,
            revoked_grants=revoked_grants,
            revoked_sessions=revoked_sessions,
        )
    )


@user_router.post(
    "/users/{user_id}/reset-password",
    summary="重置用户密码（留空则随机生成，明文只返回一次）",
    response_model=PasswordResetApiResponse,
)
async def reset_user_password(
    user_id: uuid.UUID,
    payload: PasswordResetRequest,
    ctx: PermissionContext = Depends(require_permission("platform:user:manage")),
    db: AsyncSession = Depends(get_db),
) -> Any:
    """管理员重置密码。

    - 不传 `password`：随机生成，明文在响应里**只返回一次**（不落库），前端弹窗展示；
    - 传 `password`：按管理员指定值设置，响应不含明文；
    - 两种情况都把账号标记为「首登需改密」；
    - 超级管理员账号不允许被他人重置 —— 其密码只能由本人登录后自助修改。
    """
    from app.core.exceptions import NotFoundException
    from app.platform.identity.service import reset_password_by_admin
    from app.platform.permission.public_api import guard_manage_target, user_is_superuser

    repo = UserRepository()
    user = await repo.get_by_id(db, user_id)
    if user is None:
        raise NotFoundException("用户")

    if await user_is_superuser(db, user):
        raise ForbiddenException("超级管理员的密码只能由本人登录后修改")

    # 分级校验：只能重置权限严格低于自己的账号，防止低级管理员重置上级口令后接管账号
    await guard_manage_target(db, actor=ctx.user, target=user)

    generated = await reset_password_by_admin(
        db,
        user=user,
        password=payload.password,
        operator_id=ctx.user.id,
    )
    # 审计：只记录「谁重置了谁的口令」与方式，**绝不记录密码明文**
    await record_audit_log(
        db,
        user=ctx.user,
        action="user.reset_password",
        resource_type="user",
        resource_id=user.id,
        new_value={"random": generated is not None},
    )
    await db.commit()

    # 通知绑定了飞书的用户（卡片不含明文密码，失败静默降级）
    await _notify_password_reset(user)

    return build_response(
        data=PasswordResetData(
            message=(
                "已生成新密码，请立即复制（只显示这一次）" if generated else "密码已重置，该用户下次登录需修改密码"
            ),
            password=generated or None,
        )
    )


async def _notify_password_reset(user: User) -> None:
    """重置密码后通知用户（仅限绑定了飞书的账号；失败静默降级，不影响重置结果）。

    通知**不含明文密码**：明文只在重置响应的弹窗里展示一次，由管理员转交。
    卡片只告知「密码已重置 + 首次登录需改密」，用户可用飞书一键登录。
    """
    open_id = user.feishu_open_id
    if not open_id:
        return
    try:
        from app.platform.integrations.feishu.notification import send_user_card

        content = (
            "你的平台账号密码已由管理员重置。\n\n"
            "**首次登录后需立即设置新密码。**\n"
            "登录方式：\n- 飞书一键登录\n- 账号密码登录（新密码请向管理员获取）"
        )
        await send_user_card(open_id, "账号密码已重置", content)
    except Exception:
        logger.exception("重置密码后发送飞书通知失败（不影响重置结果）")


async def _record_login_session(token: str, user: User, ip_address: str | None, user_agent: str | None) -> None:
    """登录成功后把 jti 登记到 Redis 会话索引（供「踢下线」用）。失败只记日志。"""
    try:
        import jwt as pyjwt

        from app.platform.identity.session import record_session

        payload = pyjwt.decode(token, get_settings().SECRET_KEY, algorithms=["HS256"])
        await record_session(jti=payload["jti"], user=user, ip_address=ip_address, user_agent=user_agent)
    except Exception:
        logger.warning("记录登录会话失败", exc_info=True)


@user_router.get("/sessions", summary="在线会话列表", response_model=SessionListApiResponse)
async def list_sessions(
    ctx: PermissionContext = Depends(require_permission("platform:user:read")),
) -> Any:
    """列出全部在线会话（账号管理员可看，用于识别并踢掉异常会话）。"""
    from app.platform.identity.session import list_all_sessions

    return build_response(data=await list_all_sessions())


@user_router.delete("/sessions/{jti}", summary="吊销会话（踢下线）", response_model=SessionRevokeApiResponse)
async def revoke_session_api(
    jti: str,
    ctx: PermissionContext = Depends(require_permission("platform:user:manage")),
) -> Any:
    from app.platform.identity.session import revoke_session

    await revoke_session(jti)
    return build_response(data={"revoked": True})


@user_router.delete("/users/{user_id}/sessions", summary="吊销某用户全部会话", response_model=SessionRevokeApiResponse)
async def revoke_user_sessions(
    user_id: uuid.UUID,
    ctx: PermissionContext = Depends(require_permission("platform:user:manage")),
    db: AsyncSession = Depends(get_db),
) -> Any:
    from app.core.exceptions import NotFoundException
    from app.platform.identity.session import revoke_all_user_sessions
    from app.platform.permission.public_api import guard_manage_target

    user = await UserRepository().get_by_id(db, user_id)
    if user is None:
        raise NotFoundException("用户")
    # 分级校验：只能踢权限严格低于自己的账号，防止低级管理员把上级踢下线
    await guard_manage_target(db, actor=ctx.user, target=user, resource_label="会话")
    count = await revoke_all_user_sessions(user.id)
    return build_response(data={"revoked": count})


@user_router.post(
    "/me/password",
    summary="修改当前登录用户的密码（自助改密）",
    response_model=ChangePasswordApiResponse,
)
async def change_my_password(
    payload: ChangePasswordRequest,
    current_user: RequiredUser,
    db: AsyncSession = Depends(get_db),
) -> Any:
    """当前登录用户自助改密：校验原密码 → 更新 → 清除强制改密标记。

    只要求「已登录」，不挂权限码（已在 `registry.EXEMPT_ROUTES` 登记豁免绑定兜底）。
    """
    from app.platform.identity.service import change_own_password

    await change_own_password(
        db,
        user=current_user,
        old_password=payload.old_password,
        new_password=payload.new_password,
    )
    await record_audit_log(
        db,
        user=current_user,
        action="user.change_password",
        resource_type="user",
        resource_id=current_user.id,
    )
    await db.commit()
    return build_response(data=ChangePasswordData(message="密码已修改"))


@user_router.post("/users/{user_id}/bind-feishu", summary="绑定飞书用户", response_model=UserBindFeishuApiResponse)
async def bind_user_feishu(
    user_id: uuid.UUID,
    payload: FeishuBindRequest,
    ctx: PermissionContext = Depends(require_permission("platform:user:manage")),
    db: AsyncSession = Depends(get_db),
) -> Any:
    """把一条飞书用户记录合并进该账号：迁角色授权 + 迁飞书身份 + 软删原记录。

    ⚠️ 产品要求（2026-10-13）：**管理端界面不再提供「绑定飞书」入口** ——
    管理员只能解绑，不能替用户绑定；绑定由用户本人首次飞书登录时自动完成
    （见 `handle_oauth_callback`）。本接口保留，以便后续「系统自动合并重复账号」
    等场景调用；若需彻底禁止人工调用，可把依赖换成更高权限码或直接下线。
    """
    from app.core.exceptions import NotFoundException
    from app.platform.identity.service import bind_feishu_user

    repo = UserRepository()
    target = await repo.get_by_id(db, user_id)
    if target is None:
        raise NotFoundException("用户")
    # 超管保护 + 防越级
    from app.platform.permission.public_api import guard_manage_target

    await guard_manage_target(db, actor=ctx.user, target=target)
    if target.feishu_open_id or target.feishu_user_id:
        raise BadRequestException("该账号已绑定飞书身份，请先解绑")
    if payload.source_user_id == user_id:
        raise BadRequestException("不能绑定到账号自身")

    source = await repo.get_by_id(db, payload.source_user_id)
    if source is None:
        raise NotFoundException("飞书用户")
    if not (source.feishu_open_id or source.feishu_user_id):
        raise BadRequestException("所选记录不是飞书用户（缺少飞书标识）")

    result = await bind_feishu_user(db, target=target, source=source, operator_id=ctx.user.id)
    data = UserManagementItem.model_validate(target).model_dump()
    data["bind_result"] = result
    return build_response(data=data)


@user_router.delete("/users/{user_id}/bind-feishu", summary="解绑飞书用户", response_model=UserUnbindFeishuApiResponse)
async def unbind_user_feishu(
    user_id: uuid.UUID,
    ctx: PermissionContext = Depends(require_permission("platform:user:manage")),
    db: AsyncSession = Depends(get_db),
) -> Any:
    """解绑飞书身份。

    - 由飞书首次登录自动创建的账号（`auth_source=feishu`）：解绑即**软删除**该账号，
      因为它没有本地密码，解绑后已无可用登录身份；
    - 本地创建后绑定飞书的账号：只清空飞书字段，账号本体与角色授权保留。
    """
    from app.core.exceptions import NotFoundException
    from app.platform.identity.service import unbind_feishu_user

    repo = UserRepository()
    user = await repo.get_by_id(db, user_id)
    if user is None:
        raise NotFoundException("用户")
    # 超管保护 + 防越级
    from app.platform.permission.public_api import guard_manage_target

    await guard_manage_target(db, actor=ctx.user, target=user)
    if not (user.feishu_open_id or user.feishu_user_id):
        raise BadRequestException("该账号未绑定飞书身份")
    if user.id == ctx.user.id:
        raise ForbiddenException("不能解绑当前登录账号的飞书身份，请让其他管理员操作")

    delete_account = user.auth_source == "feishu"
    if delete_account:
        from app.platform.permission.public_api import assert_superadmin_removal_allowed

        await assert_superadmin_removal_allowed(db, user.id)

    await unbind_feishu_user(
        db,
        user=user,
        operator_id=ctx.user.id,
        delete_account=delete_account,
    )
    await record_audit_log(
        db,
        user=ctx.user,
        action="user.unbind_feishu",
        resource_type="user",
        resource_id=user.id,
        new_value={"account_deleted": delete_account},
    )
    await db.commit()
    data = UserManagementItem.model_validate(user).model_dump()
    data["account_deleted"] = delete_account
    return build_response(data=data)
