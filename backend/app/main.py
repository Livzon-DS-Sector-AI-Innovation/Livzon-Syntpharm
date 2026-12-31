# ruff: noqa: E402, I001
import asyncio
import importlib
import logging
import os
from collections.abc import AsyncGenerator, Coroutine
from contextlib import asynccontextmanager
from typing import Any
from urllib.parse import urlsplit

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy.exc import IntegrityError
from starlette.datastructures import MutableHeaders
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.types import ASGIApp, Message, Receive, Scope, Send

# Ensure platform models are registered in SQLAlchemy metadata
from app.platform.audit import models as _audit_models  # noqa: F401
from app.platform.identity import models as _identity_models  # noqa: F401
from app.platform.permission import models as _permission_models  # noqa: F401
from app.api.router import api_router
from app.core.config import get_settings
from app.core.exceptions import AppException
from app.core.llm.exceptions import (
    LLMFeatureConfigError,
    LLMOutputError,
    LLMProviderError,
    LLMRateLimitError,
)
from app.core.response import error_response
from app.platform.audit import AuditMiddleware
from app.platform.audit.access_service import record_denied_access
from app.platform.permission.middleware import PermissionBindingMiddleware
from app.platform.system.api_switch_middleware import ApiSwitchMiddleware
from app.shared.ocr_service import init_ocr
from app.shared.file_conversion import init_file_conversion

settings = get_settings()

logging.basicConfig(
    level=logging.DEBUG if settings.DEBUG else logging.INFO,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
)

# 运行日志内存环形缓冲（供「系统运维 → 日志管理」查看，不落盘）
from app.core.log_buffer import install_log_buffer  # noqa: E402

install_log_buffer()

# 抑制第三方库的 DEBUG 日志噪音
logging.getLogger("sqlalchemy").setLevel(logging.WARNING)
logging.getLogger("sqlalchemy.engine").setLevel(logging.WARNING)
logging.getLogger("httpx").setLevel(logging.WARNING)
logging.getLogger("httpcore").setLevel(logging.WARNING)
logging.getLogger("websockets").setLevel(logging.WARNING)

logger = logging.getLogger(__name__)

# ── MCP 服务初始化（模块级别，确保 lifespan 可合并）──
from app.modules.equipment import mcp_tools  # noqa: E402, F401 — 触发 @mcp.tool() 注册
from app.platform.mcp.middleware import build_mcp_middleware  # noqa: E402
from app.platform.mcp.server import get_mcp_app  # noqa: E402

mcp_middleware = build_mcp_middleware()
mcp_asgi = get_mcp_app(path="/", middleware=mcp_middleware)


async def _run_bg_coro(bg_task: str, coro: Coroutine[Any, Any, Any]) -> None:
    """运行后台协程并兜底捕获未处理异常，避免后台任务静默失败。"""
    try:
        await coro
    except asyncio.CancelledError:
        raise
    except Exception:
        logger.exception(
            "Background task %s failed with unhandled exception",
            bg_task,
            extra={"biz_module": "app.main", "bg_task": bg_task},
        )


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None, None]:
    """Application lifespan — auto-start all registered background workers."""
    logger.info(
        "Starting %s (%s)",
        settings.APP_NAME,
        settings.APP_ENV,
        extra={"biz_module": "app.main", "app_env": settings.APP_ENV},
    )

    # Initialize OCR service in background (model loading is heavy)
    asyncio.create_task(_run_bg_coro("init_ocr", asyncio.to_thread(init_ocr)))

    # Initialize file conversion service (libreoffice CLI wrapper, no-op)
    init_file_conversion()

    # Import all modules to trigger their __init__.py and register workers
    for _module_name in (
        "app.modules.energy",
        "app.modules.equipment",
        "app.modules.registration.regulatory_tracker",
        "app.modules.safety",
        "app.platform.identity",
        "app.platform.integrations.feishu",
    ):
        importlib.import_module(_module_name)

    # Auto-seed required configuration data
    from app.core.seed import run_seeds

    await run_seeds()

    # 同步权限注册表（权限码 / 内置角色 / 接口绑定）
    # 权限表尚未迁移时降级为告警，不阻塞启动
    from app.platform.permission.service.management import sync_registry

    try:
        await sync_registry()
    except Exception:
        logger.exception(
            "Permission registry sync failed (non-fatal, 权限表可能未迁移)",
            extra={"biz_module": "app.main", "stage": "sync_registry"},
        )

    # 加载 API 启停开关（禁用清单，内存判定）
    from app.platform.system.api_switch_service import load_switches

    try:
        await load_switches()
    except Exception:
        logger.exception("API 开关加载失败 (non-fatal)", extra={"biz_module": "app.main", "stage": "load_switches"})

    # Start all registered background workers
    from app.shared.lifecycle import BackgroundWorker, get_all_workers

    workers = get_all_workers()
    tasks: list[tuple[BackgroundWorker, asyncio.Task[None]]] = []

    async def _run_worker(target: BackgroundWorker) -> None:
        try:
            await target.start()
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception(
                "Background worker %s failed with unhandled exception",
                target.name,
                extra={"biz_module": "app.main", "worker_name": target.name},
            )

    for worker in workers:
        logger.info(
            "Starting background worker: %s", worker.name, extra={"biz_module": "app.main", "worker_name": worker.name}
        )
        task = asyncio.create_task(_run_worker(worker))
        tasks.append((worker, task))

    # Start unified scheduler engine (for DB-driven generators)
    from app.platform.identity.service import bootstrap_local_users

    await bootstrap_local_users()

    # 给初始管理员挂 super_admin 角色
    from app.platform.permission.service.management import bootstrap_initial_superadmin

    try:
        await bootstrap_initial_superadmin()
    except Exception:
        logger.exception(
            "Bootstrap superadmin failed (non-fatal)",
            extra={"biz_module": "app.main", "stage": "bootstrap_superadmin"},
        )

    from app.modules.warehouse.feishu_events import register_feishu_event_handlers

    register_feishu_event_handlers()

    from app.platform.identity.scheduler import (
        member_sync_loop,
    )

    # regulatory_tracker 的调度引擎由其 background worker（regulatory_tracker.scheduler）
    # 负责初始化并运行；energy 采集由其 background worker（energy.__init__）负责启动。
    # 这里不再重复启动，避免定时任务被执行两遍。
    member_task = asyncio.create_task(_run_bg_coro("member_sync_loop", member_sync_loop()))

    # 设备模块维护计划自动生成 + 工单超时扫描：走统一 SchedulerEngine
    try:
        from app.modules.equipment.scheduler import register as register_equipment_scheduler

        register_equipment_scheduler()
    except Exception:
        logger.exception("设备模块定时任务注册失败", extra={"biz_module": "app.main", "stage": "equipment_scheduler"})

    # 审计日志过期清理：走 SchedulerEngine（可在「系统运维 → 定时任务」里看到并开关）
    try:
        from app.platform.audit.cleanup import register as register_audit_cleanup

        register_audit_cleanup()
    except Exception:
        logger.exception("审计日志过期清理任务注册失败", extra={"biz_module": "app.main", "stage": "audit_cleanup"})

    # HR 组织架构每日 00:00（Asia/Shanghai）飞书同步
    try:
        from app.modules.hr.org_scheduler import register as register_hr_org_sync

        register_hr_org_sync()
    except Exception:
        logger.exception("HR 组织架构同步任务注册失败", extra={"biz_module": "app.main", "stage": "hr_org_sync"})
    # HR 离职流程定时任务（5m 增量同步 / 每日 01:00 对账 / 每小时催办）
    try:
        from app.modules.hr.offboarding_scheduler import register as register_hr_offboarding_scheduler

        register_hr_offboarding_scheduler()
    except Exception:
        logger.exception(
            "HR 离职流程定时任务注册失败",
            extra={"biz_module": "app.main", "stage": "hr_offboarding_scheduler"},
        )

    # Start reagent reminder scheduler
    try:
        from app.modules.quality.qms.reagent_reminder_scheduler import register

        register()
        logger.info(
            "Reagent reminder scheduler registered", extra={"biz_module": "app.main", "stage": "reagent_reminder"}
        )
    except Exception:
        logger.exception(
            "Failed to register reagent reminder scheduler",
            extra={"biz_module": "app.main", "stage": "reagent_reminder"},
        )

    # 偏差台账定时扫描：超期提醒 / 周确认提醒 / 生产车间未提交通报
    try:
        from app.modules.quality.qms.deviation_scheduler import register as register_deviation_scheduler

        register_deviation_scheduler()
    except Exception:
        logger.exception("偏差台账定时任务注册失败", extra={"biz_module": "app.main", "stage": "deviation_scheduler"})

    # SOP AI 定时巡检任务（此前 register() 从未被调用，动态任务永远不触发）
    try:
        from app.modules.quality.sop_ai.scheduler import register as register_sop_ai_scheduler

        register_sop_ai_scheduler()
    except Exception:
        logger.exception("SOP AI 定时任务注册失败", extra={"biz_module": "app.main", "stage": "sop_ai_scheduler"})

    # QC 设备台账：注册飞书卡片回调处理器 + SchedulerEngine 校准到期提醒定时任务
    try:
        from app.modules.quality.qc_equipment.scheduled import register as register_qc_equipment_scheduler
        from app.modules.quality.qc_equipment.service.feishu_card import (
            register_card_action_handler as register_qc_equipment_card_handler,
        )

        register_qc_equipment_card_handler()
        register_qc_equipment_scheduler()
    except Exception:
        logger.exception(
            "QC 设备台账调度/卡片处理器注册失败",
            extra={"biz_module": "app.main", "stage": "qc_equipment"},
        )

    # 校验全部 13 个业务模块的 module_settings ORM 模型已注册（保障 LLM 删除影响扫描不漏模块）
    from app.shared.module_settings import assert_all_module_settings_registered

    assert_all_module_settings_registered()

    # ── 平台级飞书 WebSocket 长连接 ──
    # 正常启动时已由 platform.feishu_ws background worker 统一启停；
    # 仅在未注册该 worker 时兜底启动，避免重复拉起第二条 WS 线程。
    if settings.feishu.platform.ws_enabled and not any(w.name == "platform.feishu_ws" for w in workers):
        from app.platform.integrations.feishu.event_handler import set_main_loop
        from app.platform.integrations.feishu.ws_client import start_ws_client

        set_main_loop(asyncio.get_running_loop())
        await start_ws_client()

    # ── 仓储模块飞书 WebSocket 长连接（模块独立应用凭据） ──
    from app.modules.warehouse.ws_client import (
        set_main_loop as set_warehouse_ws_main_loop,
    )
    from app.modules.warehouse.ws_client import (
        start_ws_from_db as start_warehouse_ws,
    )

    set_warehouse_ws_main_loop(asyncio.get_running_loop())
    await start_warehouse_ws()

    # ── 仓储原料入库定时任务（16:00 主任务 / 16:20 补偿 / 16:25 入库同步）──
    try:
        from app.modules.warehouse.inbound_scheduler import register as register_inbound_scheduler

        register_inbound_scheduler()
    except Exception:
        logger.exception(
            "仓储原料入库定时任务注册失败",
            extra={"biz_module": "app.main", "stage": "warehouse_inbound_scheduler"},
        )

    # ── 环保管理定时任务（活性炭每日 09:00 提醒 / 危废每 10 分钟对账）──
    try:
        from app.modules.environment.scheduler import register as register_environment_scheduler

        register_environment_scheduler()
    except Exception:
        logger.exception(
            "环保管理定时任务注册失败",
            extra={"biz_module": "app.main", "stage": "environment_scheduler"},
        )

    # ── 生产产量记录飞书推送失败自动重试（每 5 分钟，上限 MAX_SYNC_RETRIES 次）──
    try:
        from app.modules.production.product.product_sync_scheduler import (
            register as register_product_sync_retry,
        )

        register_product_sync_retry()
    except Exception:
        logger.exception(
            "产量记录飞书推送重试定时任务注册失败",
            extra={"biz_module": "app.main", "stage": "product_sync_retry"},
        )

    # 设备模块与安全模块飞书 WebSocket 均已由各自模块的 register_background_worker 托管启停与热重连。

    # ── 环保模块专属飞书事件订阅（危废群消息 & 多维表格变更）──
    from app.modules.environment.feishu_sync import start_env_ws

    asyncio.create_task(_run_bg_coro("environment_feishu_ws", start_env_ws()))

    # ── Livzon 助手飞书交互卡片回调（开发环境可用 WebSocket 长连接）──
    if settings.LIVZON_FEISHU_CARD_CALLBACK_WS_ENABLED:
        from app.platform.identity.feishu_card_ws import start_livzon_card_ws

        asyncio.create_task(_run_bg_coro("livzon_card_ws", start_livzon_card_ws()))

    # ── 统一调度引擎 ──
    # 定时任务由各模块的 background worker 注册并运行：regulatory_tracker.scheduler
    # 已把 daily_sync_task / daily_ai_analysis_task / InspectionScheduleGenerator 登记到
    # 全局注册表并启动引擎。这里**不再重复创建引擎**，否则这些任务会被执行两遍。
    from app.platform.scheduler.registry import get_global_registry

    _global_registry = get_global_registry()

    logger.info(
        "Background tasks started (%d workers, %d generators)",
        len(workers),
        len(_global_registry.generators) if _global_registry else 0,
        extra={
            "biz_module": "app.main",
            "worker_count": len(workers),
            "generator_count": len(_global_registry.generators) if _global_registry else 0,
        },
    )

    yield

    # Shutdown: stop all workers in reverse order
    logger.info("Shutting down %s", settings.APP_NAME, extra={"biz_module": "app.main", "stage": "shutdown"})

    # 调度引擎由 regulatory_tracker.scheduler 这个 background worker 负责停止
    # （见下方 worker 循环），这里不再单独停引擎。

    # Stop all background workers
    for worker, task in reversed(tasks):
        logger.info(
            "Stopping background worker: %s",
            worker.name,
            extra={"biz_module": "app.main", "worker_name": worker.name},
        )
        if worker.stop:
            try:
                result = worker.stop()
                # Check if it's an awaitable (async function)
                if asyncio.iscoroutine(result):
                    await asyncio.wait_for(result, timeout=5)
            except (TimeoutError, asyncio.CancelledError):
                logger.exception(
                    "Worker %s stop timed out",
                    worker.name,
                    extra={"biz_module": "app.main", "worker_name": worker.name},
                )
        task.cancel()

    logger.info("Shutdown complete", extra={"biz_module": "app.main", "stage": "shutdown"})

    from app.modules.warehouse.ws_client import stop_ws as stop_warehouse_ws

    await stop_warehouse_ws()

    member_task.cancel()

    # 停止平台级飞书 WebSocket
    from app.platform.integrations.feishu.ws_client import stop_ws_client

    stop_ws_client()

    logger.info("Shutting down %s", settings.APP_NAME, extra={"biz_module": "app.main", "stage": "shutdown_final"})


from fastmcp.utilities.lifespan import combine_lifespans  # noqa: E402


class UTF8JSONResponse(JSONResponse):
    """统一声明 UTF-8 的 JSON 响应。

    FastAPI 默认响应头是 `application/json`（不带 charset）；响应体含中文时
    （例如错误提示「数据重复，该记录已存在」），部分客户端 / 代理会按
    ISO-8859-1 解析 → 显示成「æ•°æ®é‡å¤」这类乱码。显式带 charset 可避免。
    """

    media_type = "application/json; charset=utf-8"


app: FastAPI = FastAPI(
    title=settings.APP_NAME,
    description="原料药事业部工厂基座系统",
    version="0.1.0",
    lifespan=combine_lifespans(lifespan, mcp_asgi.lifespan),
    docs_url="/docs" if not settings.is_production else None,
    redoc_url="/redoc" if not settings.is_production else None,
    default_response_class=UTF8JSONResponse,
)

__all__ = ["app"]

# CORS configuration: explicit origins, no silent fallbacks in production
if settings.is_production:
    if not settings.FRONTEND_URL:
        raise RuntimeError("FRONTEND_URL must be set in production")
    allow_origins = [settings.FRONTEND_URL]
else:
    # 开发环境：来源全部由配置决定，代码里不再写死开发地址
    allow_origins = [url for url in dict.fromkeys((settings.FRONTEND_URL, settings.DEV_FRONTEND_URL)) if url]
app.add_middleware(
    CORSMiddleware,
    allow_origins=allow_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.add_middleware(AuditMiddleware)
app.add_middleware(PermissionBindingMiddleware)
# 最后 add = 最外层 = 最先执行：被禁用的接口直接 403，不再走后续判定
app.add_middleware(ApiSwitchMiddleware)


class RelativeRedirectMiddleware:
    """将 3xx 重定向的绝对 Location 归一化为相对路径。

    FastAPI redirect_slashes 生成的 Location 基于容器内请求 URL（如
    http://backend:8000/...），经前端 dev 代理转发后浏览器无法解析，
    导致 307/308 循环最终 Failed to fetch。统一改写为相对路径后，
    浏览器会以自身源为基准正确跟随。

    只归一化「指向应用自身」的重定向（netloc 与请求 Host 一致）；
    指向外部站点的重定向（如飞书 OAuth 授权页）必须保持绝对地址。
    """

    REDIRECT_STATUSES = {301, 302, 303, 307, 308}

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        request_host = dict(scope["headers"]).get(b"host", b"").decode()

        async def send_wrapper(message: Message) -> None:
            if message["type"] == "http.response.start" and message["status"] in self.REDIRECT_STATUSES:
                headers = MutableHeaders(raw=message["headers"])
                location = headers.get("location", "")
                if location.startswith(("http://", "https://")) and urlsplit(location).netloc == request_host:
                    parsed = urlsplit(location)
                    relative = parsed.path
                    if parsed.query:
                        relative += f"?{parsed.query}"
                    headers["location"] = relative
            await send(message)

        await self.app(scope, receive, send_wrapper)


app.add_middleware(RelativeRedirectMiddleware)

app.include_router(api_router, prefix=settings.API_V1_PREFIX)

# 挂载静态文件目录（图片上传等）
uploads_dir = os.path.abspath(settings.UPLOAD_DIR)
os.makedirs(uploads_dir, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=uploads_dir), name="uploads")

# ── 挂载 MCP 服务（AI Agent 协议入口）──
app.mount("/mcp", mcp_asgi, name="mcp")
logger.info("MCP server mounted at /mcp", extra={"biz_module": "app.main", "mount_path": "/mcp"})


@app.exception_handler(AppException)
async def app_exception_handler(request: Request, exc: AppException) -> JSONResponse:
    if exc.status_code >= 500:
        logger.exception(
            "HTTP %d on %s %s: %s",
            exc.status_code,
            request.method,
            request.url.path,
            exc.message,
            extra={
                "biz_module": "app.main",
                "http_method": request.method,
                "http_path": request.url.path,
                "status_code": exc.status_code,
            },
        )
    if exc.status_code == 403:
        # 访问记录：谁在哪个页面尝试访问了哪个被拒接口（独立会话写入，失败不影响 403 返回）
        await record_denied_access(request)
    return error_response(
        message=exc.message,
        detail=exc.detail_msg,
        status_code=exc.status_code,
    )


@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(request: Request, exc: StarletteHTTPException) -> JSONResponse:
    if exc.status_code >= 500:
        # 这里不在 except 上下文中，logger.exception 会产生无意义的 "NoneType: None" 堆栈。
        logger.error(
            "HTTP %d on %s %s: %s",
            exc.status_code,
            request.method,
            request.url.path,
            exc.detail,
            extra={
                "biz_module": "app.main",
                "http_method": request.method,
                "http_path": request.url.path,
                "status_code": exc.status_code,
            },
        )
    return error_response(
        message=str(exc.detail),
        status_code=exc.status_code,
    )


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
    """422 只记录出错字段的位置与错误类型，绝不记录请求体内容。

    请求体可能包含明文密码、token、API key（登录、改密、凭证配置等接口），
    一旦写入日志即等价泄露，且日志通常会被收集到集中平台。
    """
    errors = exc.errors()
    fields = [{"loc": [str(part) for part in e.get("loc", ())], "type": e.get("type", "")} for e in errors]
    logger.warning(
        "request validation failed: method=%s path=%s fields=%s",
        request.method,
        request.url.path,
        fields,
        extra={
            "biz_module": "app.main",
            "http_method": request.method,
            "http_path": request.url.path,
            "status_code": 422,
        },
    )
    detail = "; ".join(f"{e.get('loc', [''])[-1]}: {e.get('msg', '')}" for e in errors)
    return error_response(
        message="请求参数校验失败",
        detail=detail,
        status_code=422,
    )


@app.exception_handler(IntegrityError)
async def integrity_error_handler(request: Request, exc: IntegrityError) -> JSONResponse:
    logger.exception(
        "Database integrity error occurred",
        extra={"biz_module": "app.main", "http_method": request.method, "http_path": request.url.path},
    )
    msg = str(exc.orig) if hasattr(exc, "orig") else str(exc)
    # Extract constraint info for a user-friendly message
    if "duplicate key" in msg or "unique constraint" in msg:
        return error_response(
            message="数据重复，该记录已存在",
            detail=msg,
            status_code=409,
        )
    return error_response(
        message="数据完整性错误",
        detail=msg,
        status_code=400,
    )


@app.exception_handler(LLMFeatureConfigError)
async def llm_feature_config_error_handler(request: Request, exc: LLMFeatureConfigError) -> JSONResponse:
    """AI 功能未选模型/所选模型已不可用/视觉模型未配置：明确业务错误（HTTP 400，非 500）。"""
    logger.warning(
        "LLM feature config error on %s %s: feature=%s reason=%s",
        request.method,
        request.url.path,
        exc.feature_name,
        exc.reason,
    )
    return error_response(
        message=exc.message,
        detail=exc.reason,
        status_code=400,
    )


@app.exception_handler(LLMRateLimitError)
async def llm_rate_limit_error_handler(request: Request, exc: LLMRateLimitError) -> JSONResponse:
    return error_response(
        message="AI 服务请求过于频繁，请稍后重试",
        detail=exc.message,
        status_code=429,
    )


@app.exception_handler(LLMProviderError)
async def llm_provider_error_handler(request: Request, exc: LLMProviderError) -> JSONResponse:
    logger.exception(
        "LLM provider error on %s %s: status=%s msg=%s",
        request.method,
        request.url.path,
        exc.status_code,
        exc.message,
        exc_info=exc,
    )
    return error_response(
        message=exc.message or "AI 上游服务暂时不可用，请稍后重试",
        status_code=502,
    )


@app.exception_handler(LLMOutputError)
async def llm_output_error_handler(request: Request, exc: LLMOutputError) -> JSONResponse:
    logger.exception(
        "LLM output parse error on %s %s: %s",
        request.method,
        request.url.path,
        exc.message,
        exc_info=exc,
    )
    return error_response(
        message="AI 返回内容解析失败，请稍后重试",
        detail=exc.message,
        status_code=502,
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    request_id = getattr(request.state, "request_id", None)
    logger.exception(
        "Unhandled exception on %s %s [request_id=%s]: %s",
        request.method,
        request.url.path,
        request_id,
        exc,
        extra={
            "biz_module": "app.main",
            "http_method": request.method,
            "http_path": request.url.path,
            "request_id": request_id,
        },
    )
    return error_response(
        message="服务内部错误",
        detail=f"请联系管理员，错误编号: {request_id}" if request_id else None,
        status_code=500,
        request_id=request_id,
    )


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/health/live")
async def health_live() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/health/ready")
async def health_ready() -> dict[str, str]:
    from sqlalchemy import text

    from app.core.database import engine

    async with engine.connect() as conn:
        await conn.execute(text("SELECT 1"))

    return {"status": "ok"}
