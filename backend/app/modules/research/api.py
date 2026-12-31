"""研发项目 API 路由."""

import asyncio
import logging
import os
import uuid
from pathlib import Path
from typing import Any
from urllib.parse import quote
from uuid import UUID

from fastapi import Body, Depends, File, Form, Query, UploadFile
from fastapi.responses import FileResponse, Response, StreamingResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import storage
from app.core.config import get_settings
from app.core.database import async_session_factory, get_db
from app.core.deps import PermissionContext, RequiredUser, require_permission
from app.core.exceptions import AppException, BadRequestException, NotFoundException
from app.core.job_repository import JobRepository
from app.core.job_store import JobStore, get_job_state_or_404, start_job
from app.core.jobs import submit_job
from app.core.response import DataResponse
from app.modules.research import service
from app.modules.research.safety_assessment.api import router as safety_assessment_router
from app.modules.research.safety_assessment.schemas import TemplateFileInfo as SaTemplateFileInfo
from app.modules.research.schemas import (
    DELIVERABLE_TYPES,
    ConclusionPublishResult,
    ConclusionVersionItem,
    DeliverableUploadResult,
    EDBOOptimizeResponse,
    ExperimentCreateResult,
    ExperimentUpdateResult,
    IchRecordResponse,
    IdOnlyResult,
    OperationMessage,
    OptimizationCreateRequest,
    OptimizationMutationResult,
    OptimizationResponse,
    OptimizationUpdateRequest,
    PilotDocumentUploadResult,
    PilotWorkflowApproveResult,
    PilotWorkflowCreate,
    PilotWorkflowListResponse,
    PilotWorkflowResponse,
    PilotWorkflowStartResult,
    PilotWorkflowStepResponse,
    ProjectProgressItem,
    PublishConclusionRequest,
    RdDeliverableTemplateCreate,
    RdDeliverableTemplateResponse,
    RdDeliverableTemplateUpdate,
    RdExperimentLogCreate,
    RdExperimentLogResponse,
    RdExperimentLogUpdate,
    RdInitiationCreate,
    RdInitiationResponse,
    RdInitiationUpdate,
    RdMilestoneCreate,
    RdMilestoneResponse,
    RdMilestoneUpdate,
    RdPilotStudyCreate,
    RdPilotStudyResponse,
    RdPilotStudyUpdate,
    RdProcessValidationCreate,
    RdProcessValidationResponse,
    RdProcessValidationUpdate,
    RdProjectCreate,
    RdProjectResponse,
    RdProjectUpdate,
    RdRegistrationFilingCreate,
    RdRegistrationFilingResponse,
    RdRegistrationFilingUpdate,
    RdReportCreate,
    RdReportGenerateRequest,
    RdReportResponse,
    RdReportUpdate,
    RdResearchFindingCreate,
    RdResearchFindingResponse,
    RdResearchFindingUpdate,
    RdResearchTrackCreate,
    RdResearchTrackResponse,
    RdResearchTrackUpdate,
    RdStageDeliverableCreate,
    RdStageDeliverableResponse,
    RdStageDeliverableUpdate,
    RdStageRecordCreate,
    RdStageRecordResponse,
    RdStageRecordUpdate,
    RdTrackConclusionVersionCreate,
    ResearchEdboJobState,
    ResearchEdboJobStateApiResponse,
    ResearchIchJobState,
    ResearchIchJobStateApiResponse,
    ResearchPilotJobState,
    ResearchPilotJobStateApiResponse,
    ResearchProjectCreate,
    ResearchProjectResponse,
    ResearchProjectUpdate,
    ResearchReportJobState,
    ResearchReportJobStateApiResponse,
    ResearchRouteResponse,
    ResearchTrackDetailResponse,
    ResearchTrackListItem,
    RouteCreateRequest,
    RouteCreateResult,
    RouteExperimentCreateRequest,
    RouteExperimentUpdateRequest,
    RouteUpdateRequest,
    RouteUpdateResult,
    ScopeGenerateRequest,
    ScopeGenerateResponse,
    StageTransitionCheckResult,
    StageTransitionRequest,
    StageTransitionResult,
    StatsOverviewResponse,
)
from app.shared.module_api import create_module_router
from app.shared.module_registry import MODULES_BY_CODE
from app.shared.schemas import AsyncJobAccepted, AsyncJobAcceptedResponse, PaginationMeta
from app.shared.sql_utils import LIKE_ESCAPE, contains_pattern

logger = logging.getLogger(__name__)

router = create_module_router(MODULES_BY_CODE["research"])
# 反应安全评估体量较大，路由单独放子包，避免继续膨胀本文件
router.include_router(
    safety_assessment_router,
    prefix="/safety-assessment",
    tags=["研发-反应安全评估"],
)

# 交付物附件目录：由配置派生，不再硬编码 /tmp（容器重启即丢）。
# 历史版本写在 /tmp 下，读取时保留兜底（LEGACY_UPLOAD_DIR，可置空关闭），避免升级后旧附件直接 404。
_DELIVERABLE_SUBDIR: tuple[str, ...] = ("research", "deliverables")

# 阶段交付物附件允许的文件类型：PDF 与 Word 文档。
# 前端 Upload 的 accept 只是软提示，真正的拦截在后端（客户端可绕过）。
DELIVERABLE_ALLOWED_EXTENSIONS: tuple[str, ...] = (".pdf", ".doc", ".docx")

# 单个附件大小上限（字节），默认 50MB。
DELIVERABLE_MAX_UPLOAD_BYTES: int = 50 * 1024 * 1024


def _deliverable_upload_dir() -> str:
    """交付物附件的落盘目录（UPLOAD_DIR/research/deliverables）。"""
    return os.path.join(get_settings().UPLOAD_DIR, *_DELIVERABLE_SUBDIR)


def _legacy_deliverable_dir() -> str | None:
    """历史版本附件目录（LEGACY_UPLOAD_DIR/research/deliverables），未配置则不兜底。"""
    legacy_root = get_settings().LEGACY_UPLOAD_DIR
    return os.path.join(legacy_root, *_DELIVERABLE_SUBDIR) if legacy_root else None


def _validate_deliverable_upload(filename: str, size: int) -> str:
    """校验交付物附件的扩展名与大小，返回规范化后的文件名。

    只允许 PDF 与 Word 文档；文件名同时做路径穿越防护。
    """
    ext = os.path.splitext(filename)[1].lower()
    if ext not in DELIVERABLE_ALLOWED_EXTENSIONS:
        allowed = "、".join(DELIVERABLE_ALLOWED_EXTENSIONS)
        raise BadRequestException(f"不支持的文件类型：{ext or filename}，仅允许 {allowed}")

    if size > DELIVERABLE_MAX_UPLOAD_BYTES:
        limit_mb = DELIVERABLE_MAX_UPLOAD_BYTES // (1024 * 1024)
        raise BadRequestException(f"文件大小超过 {limit_mb}MB 上限")

    # 只取基础文件名，防止 ../ 之类的路径穿越
    safe_name = os.path.basename(filename)
    if not safe_name:
        raise BadRequestException("文件名无效")
    return safe_name


def _validate_deliverable_stage_type(stage: str, deliverable_type: str) -> None:
    """校验交付物所属阶段与交付物类型是否在配置字典内。

    历史缺陷：前端表单漏掉 stage/deliverable_type 时会提交字符串 "undefined"，
    落库后交付物不会出现在任何阶段的表格里（前端按阶段分组渲染）。
    这里在入口拦截，避免脏数据。
    """
    if stage not in DELIVERABLE_TYPES:
        raise BadRequestException(f"无效的阶段：{stage}")
    valid_types = {item["type"] for item in DELIVERABLE_TYPES[stage]}
    if deliverable_type not in valid_types:
        raise BadRequestException(f"阶段「{stage}」下无此交付物类型：{deliverable_type}")


@router.post("/projects", summary="创建研发项目")
async def create_project(
    data: ResearchProjectCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:project:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[ResearchProjectResponse]:
    project = await service.create_project(db, data)

    return DataResponse[ResearchProjectResponse](data=ResearchProjectResponse.model_validate(project))


@router.get("/projects", summary="获取研发项目列表")
async def get_projects(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:project:read")),
    stage: str | None = Query(None, description="项目阶段"),
    status: str | None = Query(None, description="项目状态"),
    keyword: str | None = Query(None, description="搜索项目编号或名称"),
    project_type: str | None = Query(None, description="项目类型过滤"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[ResearchProjectResponse]]:
    projects, total = await service.get_projects(
        db,
        stage=stage,
        status=status,
        keyword=keyword,
        project_type=project_type,
        page=page,
        page_size=page_size,
    )

    return DataResponse[list[ResearchProjectResponse]](
        data=[ResearchProjectResponse.model_validate(p) for p in projects],
        meta=PaginationMeta(page=page, page_size=page_size, total=total),
    )


@router.get("/projects/{project_id}", summary="获取研发项目详情")
async def get_project(
    project_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:project:read")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[ResearchProjectResponse]:
    project = await service.get_project(db, project_id)

    return DataResponse[ResearchProjectResponse](data=ResearchProjectResponse.model_validate(project))


@router.put("/projects/{project_id}", summary="更新研发项目")
async def update_project(
    project_id: uuid.UUID,
    data: ResearchProjectUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:project:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[ResearchProjectResponse]:
    project = await service.update_project(db, project_id, data)

    return DataResponse[ResearchProjectResponse](data=ResearchProjectResponse.model_validate(project))


@router.delete("/projects/{project_id}", summary="删除研发项目")
async def delete_project(
    project_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:project:delete")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[OperationMessage]:
    await service.delete_project(db, project_id)

    return DataResponse[OperationMessage](data={"message": "项目已删除"})


_ICH_JOB_NAMES = frozenset({"research.ich-q3c-analyze", "research.ich-combined-analyze"})
_EDBO_JOB_NAMES = frozenset({"research.edbo-optimize", "research.edbo-generate-scope"})
_PILOT_JOB_NAMES = frozenset({"research.pilot-workflow-start", "research.pilot-workflow-approve"})


@router.post(
    "/ich/q3c/analyze",
    status_code=202,
    response_model=AsyncJobAcceptedResponse,
    summary="ICH Q3C 溶剂残留分析（异步任务）",
)
async def analyze_ich_q3c(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:ich:create")),
    file: UploadFile = File(...),
    route: str = Query("oral", description="给药途径"),
) -> AsyncJobAcceptedResponse:
    file_content = await file.read()
    filename = file.filename or "unknown"

    async def _run(_job_id: UUID) -> dict[str, Any]:
        async with async_session_factory() as job_db:
            result = await service.analyze_ich_q3c(job_db, file_content, filename, route)
            return IchRecordResponse.model_validate(result).model_dump(mode="json")

    job_id = await submit_job("research.ich-q3c-analyze", _run)
    return AsyncJobAcceptedResponse(data=AsyncJobAccepted(job_id=str(job_id)))


@router.post(
    "/ich/analyze",
    status_code=202,
    response_model=AsyncJobAcceptedResponse,
    summary="ICH Q3C/Q3D 联合分析（异步任务）",
)
async def analyze_ich_combined(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:ich:create")),
    file: UploadFile = File(...),
    route: str = Query("oral", description="给药途径"),
    use_llm: bool = Query(False, description="是否使用 LLM 增强"),
) -> AsyncJobAcceptedResponse:
    file_content = await file.read()
    filename = file.filename or "unknown"

    async def _run(_job_id: UUID) -> dict[str, Any]:
        async with async_session_factory() as job_db:
            result = await service.analyze_ich_combined(job_db, file_content, filename, route, use_llm)
            return IchRecordResponse.model_validate(result).model_dump(mode="json")

    job_id = await submit_job("research.ich-combined-analyze", _run)
    return AsyncJobAcceptedResponse(data=AsyncJobAccepted(job_id=str(job_id)))


@router.get(
    "/ich/jobs/{job_id}",
    response_model=ResearchIchJobStateApiResponse,
    summary="查询 ICH 分析后台任务状态",
)
async def get_ich_job_status(
    job_id: str,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:ich:read")),
    db: AsyncSession = Depends(get_db),
) -> ResearchIchJobStateApiResponse:
    try:
        parsed_id = UUID(job_id)
    except ValueError as exc:
        raise NotFoundException("ICH 分析任务") from exc

    job = await JobRepository(db).get(parsed_id)
    if job is None or job.name not in _ICH_JOB_NAMES:
        raise NotFoundException("ICH 分析任务")

    return ResearchIchJobStateApiResponse(
        data=ResearchIchJobState.model_validate(
            {
                "job_id": str(job.id),
                "status": job.state,
                "result": job.result,
                "error": job.error,
            }
        )
    )


@router.get("/ich/records", summary="获取 ICH Q3C/Q3D 杂质识别记录列表")
async def get_ich_records(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:ich:read")),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[IchRecordResponse]]:
    records, total = await service.get_ich_records(db, page=page, page_size=page_size)

    return DataResponse[list[IchRecordResponse]](
        data=[
            {
                "id": str(r.id),
                "filename": r.filename,
                "route": r.route,
                "q3c_result": r.q3c_result,
                "q3d_result": r.q3d_result,
                "llm_used": r.llm_used,
                "notes": r.notes,
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
            for r in records
        ],
        meta=PaginationMeta(page=page, page_size=page_size, total=total),
    )


@router.get("/ich/records/{record_id}", summary="获取 ICH Q3C/Q3D 杂质识别记录详情")
async def get_ich_record(
    record_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:ich:read")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[IchRecordResponse]:
    record = await service.get_ich_record(db, record_id)

    return DataResponse[IchRecordResponse](
        data={
            "id": str(record.id),
            "filename": record.filename,
            "route": record.route,
            "q3c_result": record.q3c_result,
            "q3d_result": record.q3d_result,
            "llm_used": record.llm_used,
            "notes": record.notes,
            "created_at": record.created_at.isoformat() if record.created_at else None,
        }
    )


@router.delete("/ich/records/{record_id}", summary="删除 ICH Q3C/Q3D 杂质识别记录")
async def delete_ich_record(
    record_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:ich:delete")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[OperationMessage]:
    await service.delete_ich_record(db, record_id, current_user.id)

    return DataResponse[OperationMessage](data={"message": "记录已删除"})


@router.post(
    "/edbo/optimize",
    status_code=202,
    response_model=AsyncJobAcceptedResponse,
    summary="EDBO+ 贝叶斯优化（异步任务）",
)
async def edbo_optimize(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:optimization:create")),
    file: UploadFile = File(..., description="反应范围 CSV 文件"),
    objectives: str = Body(..., description="目标列名，逗号分隔"),
    objective_modes: str = Body("max", description="目标方向，逗号分隔（max/min）"),
    batch_size: int = Body(5, ge=1, le=100, description="建议实验数量"),
    save_prediction: bool = Body(False, description="是否保存预测文件"),
) -> AsyncJobAcceptedResponse:
    """使用 EDBO+ 进行贝叶斯反应优化（异步任务，轮询 GET /edbo/jobs/{job_id}）。"""
    obj_list = [o.strip() for o in objectives.split(",") if o.strip()]
    mode_list = [m.strip() for m in objective_modes.split(",") if m.strip()]

    if len(obj_list) != len(mode_list):
        raise BadRequestException(
            f"objectives ({len(obj_list)}) and objective_modes ({len(mode_list)}) must have the same length"
        )

    try:
        csv_content = (await file.read()).decode("utf-8")
    except UnicodeDecodeError:
        raise BadRequestException("文件编码错误：请使用 UTF-8 编码的 CSV 文件")

    async def _run(_job_id: UUID) -> dict[str, Any]:
        from app.modules.research.edbo_runner import run_edbo_optimization

        result = await run_edbo_optimization(
            csv_content=csv_content,
            objectives=obj_list,
            objective_modes=mode_list,
            batch_size=batch_size,
            save_prediction=save_prediction,
        )
        return EDBOOptimizeResponse(**result).model_dump(mode="json")

    job_id = await submit_job("research.edbo-optimize", _run)
    return AsyncJobAcceptedResponse(data=AsyncJobAccepted(job_id=str(job_id)))


@router.get(
    "/edbo/jobs/{job_id}",
    response_model=ResearchEdboJobStateApiResponse,
    summary="查询 EDBO 优化/范围生成后台任务状态",
)
async def get_edbo_job_status(
    job_id: str,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:optimization:read")),
    db: AsyncSession = Depends(get_db),
) -> ResearchEdboJobStateApiResponse:
    try:
        parsed_id = UUID(job_id)
    except ValueError as exc:
        raise NotFoundException("EDBO 任务") from exc

    job = await JobRepository(db).get(parsed_id)
    if job is None or job.name not in _EDBO_JOB_NAMES:
        raise NotFoundException("EDBO 任务")

    return ResearchEdboJobStateApiResponse(
        data=ResearchEdboJobState.model_validate(
            {
                "job_id": str(job.id),
                "status": job.state,
                "result": job.result,
                "error": job.error,
            }
        )
    )


@router.post(
    "/edbo/generate-scope",
    status_code=202,
    response_model=AsyncJobAcceptedResponse,
    summary="生成反应范围（异步任务）",
)
async def edbo_generate_scope(
    current_user: RequiredUser,
    payload: ScopeGenerateRequest,
    ctx: PermissionContext = Depends(require_permission("research:optimization:create")),
) -> AsyncJobAcceptedResponse:
    """生成反应范围 CSV（所有组合的笛卡尔积）。"""

    import io
    import itertools
    import math

    import pandas as pd

    components = payload.components
    objectives = payload.objectives
    batch_size = payload.batch_size

    logger.info(
        "generate-scope requested",
        extra={
            "biz_module": "research",
            "component_count": len(components),
            "objective_count": len(objectives),
            "batch_size": batch_size,
        },
    )

    def count_significant_digits(num):  # type: ignore[no-untyped-def]
        """Count the number of significant digits in a number."""

        if num == 0:
            return 1

        num_str = str(num).lower()

        if "e" in num_str:
            mantissa = num_str.split("e")[0].replace(".", "").lstrip("0")

            return len(mantissa)

        if "." in num_str:
            integer_part, decimal_part = num_str.split(".")

            integer_part = integer_part.lstrip("0")

            if integer_part:
                return len(integer_part) + len(decimal_part)

            else:
                decimal_part = decimal_part.lstrip("0")

                return len(decimal_part)

        else:
            return len(num_str.lstrip("0"))

    def round_to_significant_digits(num, sig_digits):  # type: ignore[no-untyped-def]
        """Round a number to the specified number of significant digits."""

        if num == 0:
            return 0

        if abs(num) == float("inf") or math.isnan(num):
            return num

        magnitude = 10 ** (sig_digits - 1 - int(math.floor(math.log10(abs(num)))))

        rounded = round(num * magnitude) / magnitude

        return rounded

    def generate_numeric_values(lower, upper, data_points):  # type: ignore[no-untyped-def]
        """Generate numeric values with proper significant digit handling."""

        if lower > upper:
            raise ValueError(f"下限 ({lower}) 不能大于上限 ({upper})")

        if data_points <= 1:
            raise ValueError("数据点数必须大于 1")

        values = []

        if data_points == 2:
            return [lower, upper]

        interval = (upper - lower) / (data_points - 1)

        # Check for extreme case: too many data points for small intervals

        if abs(lower) > 1e-15:
            relative_interval = interval / abs(lower)

            if relative_interval < 1e-6:
                raise ValueError("数据点过多，间隔过小")

        # Determine significant digits

        lower_sig_digits = count_significant_digits(lower)  # type: ignore[no-untyped-call]

        upper_sig_digits = count_significant_digits(upper)  # type: ignore[no-untyped-call]

        target_sig_digits = min(lower_sig_digits, upper_sig_digits)

        # Check if first in-between value rounds to lower limit

        first_in_between = lower + interval

        rounded_first = round_to_significant_digits(first_in_between, target_sig_digits)  # type: ignore[no-untyped-call]

        if abs(rounded_first - lower) < 1e-10:
            # Increase significant digits until different

            current_sig_digits = target_sig_digits + 1

            while current_sig_digits <= 15:
                rounded_first = round_to_significant_digits(  # type: ignore[no-untyped-call]
                    first_in_between, current_sig_digits
                )

                if abs(rounded_first - lower) > 1e-10:
                    target_sig_digits = current_sig_digits

                    break

                current_sig_digits += 1

        # Generate all values

        for i in range(data_points):
            exact_value = lower + i * interval

            if abs(exact_value) == float("inf") or math.isnan(exact_value):
                values.append(exact_value)

            else:
                rounded_value = round_to_significant_digits(  # type: ignore[no-untyped-call]
                    exact_value, target_sig_digits
                )

                values.append(rounded_value)

        return values

    # Validate input

    if not components:
        raise BadRequestException("组件定义不能为空")

    # Process each component

    processed_components = {}

    for key, value in components.items():
        if isinstance(value, list):
            # Simple list format

            processed_components[key] = value

        elif isinstance(value, dict):
            # Range definition format

            comp_type = value.get("type", "categorical")

            if comp_type == "numeric":
                lower = value.get("lower")

                upper = value.get("upper")

                data_points = value.get("data_points")

                if lower is None or upper is None or data_points is None:
                    raise BadRequestException(f"组件 '{key}' 缺少必要参数 (lower, upper, data_points)")

                try:
                    processed_components[key] = generate_numeric_values(  # type: ignore[no-untyped-call]
                        float(lower), float(upper), int(data_points)
                    )

                except ValueError as e:
                    raise BadRequestException(f"组件 '{key}': {str(e)}")

            elif comp_type == "categorical":
                cat_values = value.get("values", [])

                if not cat_values:
                    raise BadRequestException(f"组件 '{key}' 的值列表不能为空")

                processed_components[key] = cat_values

            else:
                raise BadRequestException(f"组件 '{key}' 的类型无效: {comp_type}")

        else:
            raise BadRequestException(f"组件 '{key}' 的格式无效")

    # Calculate total combinations

    n_combinations = 1

    for key, values in processed_components.items():
        n_combinations *= len(values)

    if n_combinations > 10000:
        raise BadRequestException(f"组合数量过大 ({n_combinations})，请减少组件选项")

    # Generate Cartesian product

    keys = list(processed_components.keys())

    values = [processed_components[key] for key in keys]

    scope = [dict(zip(keys, combination)) for combination in itertools.product(*values)]

    df_scope = pd.DataFrame(scope)

    # Convert to CSV (without objective columns - EDBO+ will add them)

    csv_buffer = io.StringIO()

    df_scope.to_csv(csv_buffer, index=False)

    csv_buffer.seek(0)

    scope_csv = csv_buffer.getvalue()

    # If objectives are defined, run EDBO+ to get initial sampling recommendations

    # IMPORTANT: Do NOT add objective columns with PENDING values before calling EDBO+.

    # EDBO+ detects missing objective columns and performs initial sampling automatically.

    # If we add PENDING columns first, EDBO+ thinks the scope already exists and refuses to run.

    logger.info(
        "Checking objectives for EDBO scope generation",
        extra={"biz_module": "research", "objective_count": len(objectives)},
    )

    async def _run_scope(_job_id: UUID) -> dict[str, Any]:
        if objectives:
            logger.info(
                "Calling EDBO+ for initial sampling",
                extra={"biz_module": "research", "objective_count": len(objectives), "batch_size": batch_size},
            )
            try:
                from app.modules.research.edbo_runner import run_edbo_optimization

                objective_modes = ["max"] * len(objectives)
                result = await run_edbo_optimization(
                    csv_content=scope_csv,
                    objectives=objectives,
                    objective_modes=objective_modes,
                    batch_size=batch_size,
                    save_prediction=False,
                )
                result_csv = result.get("csv_data", scope_csv)
                return ScopeGenerateResponse(
                    csv_data=result_csv,
                    row_count=len(scope),
                    columns=keys + objectives + ["priority"],
                    recommended_experiments=result_csv,
                    optimization_completed=True,
                ).model_dump(mode="json")
            except Exception as e:
                logger.exception(
                    "EDBO+ optimization failed",
                    extra={"biz_module": "research", "objective_count": len(objectives), "batch_size": batch_size},
                )
                for obj in objectives:
                    df_scope[obj] = "PENDING"
                fallback_buffer = io.StringIO()
                df_scope.to_csv(fallback_buffer, index=False)
                fallback_buffer.seek(0)
                return ScopeGenerateResponse(
                    csv_data=fallback_buffer.getvalue(),
                    row_count=len(scope),
                    columns=keys + objectives,
                    optimization_completed=False,
                    optimization_error=str(e),
                ).model_dump(mode="json")

        return ScopeGenerateResponse(
            csv_data=scope_csv,
            row_count=len(scope),
            columns=keys,
            optimization_completed=False,
        ).model_dump(mode="json")

    job_id = await submit_job("research.edbo-generate-scope", _run_scope)
    return AsyncJobAcceptedResponse(data=AsyncJobAccepted(job_id=str(job_id)))


# ===== Pilot Workflow API =====


import uuid as uuid_module  # noqa: E402

from app.modules.research import repository as pilot_repo  # noqa: E402
from app.modules.research.pilot_workflow.engine import (  # noqa: E402
    approve_step as approve_step_engine,
)
from app.modules.research.pilot_workflow.engine import (  # noqa: E402
    start_workflow as start_workflow_engine,
)


@router.post("/pilot/workflow", summary="创建中试研究")
async def create_pilot_workflow(
    data: PilotWorkflowCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:pilot-workflow:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PilotWorkflowResponse]:
    workflow_data = data.model_dump()

    workflow = await pilot_repo.create_workflow(db, workflow_data)

    await db.flush()

    # 构建响应（不含步骤）

    response_data = PilotWorkflowResponse.model_validate(workflow)

    response_data.steps = []

    return DataResponse[PilotWorkflowResponse](data=response_data)


@router.get("/pilot/workflow", summary="获取中试研究列表")
async def get_pilot_workflows(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:pilot-workflow:read")),
    status: str | None = Query(None, description="状态筛选"),
    keyword: str | None = Query(None, description="搜索产品名称"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[PilotWorkflowListResponse]]:
    workflows, total = await pilot_repo.get_workflows(
        db, status=status, keyword=keyword, page=page, page_size=page_size
    )

    # 获取每个工作流的步骤数

    items = []

    for wf in workflows:
        steps = await pilot_repo.get_workflow_steps(db, wf.id)

        completed = sum(1 for s in steps if s.status == "completed")

        item = PilotWorkflowListResponse.model_validate(wf)

        item.step_count = len(steps)

        item.completed_step_count = completed

        items.append(item)

    return DataResponse[list[PilotWorkflowListResponse]](
        data=items,
        meta=PaginationMeta(page=page, page_size=page_size, total=total),
    )


@router.get("/pilot/workflow/{workflow_id}", summary="获取工作流详情")
async def get_pilot_workflow_detail(
    workflow_id: uuid_module.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:pilot-workflow:read")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PilotWorkflowResponse]:
    workflow = await pilot_repo.get_workflow_by_id(db, workflow_id)

    if not workflow:
        raise NotFoundException("工作流")

    steps = await pilot_repo.get_workflow_steps(db, workflow_id)

    response_data = PilotWorkflowResponse.model_validate(workflow)

    response_data.steps = [PilotWorkflowStepResponse.model_validate(s) for s in steps]

    return DataResponse[PilotWorkflowResponse](data=response_data)


@router.post(
    "/pilot/workflow/{workflow_id}/start",
    status_code=202,
    response_model=AsyncJobAcceptedResponse,
    summary="启动工作流执行（异步任务）",
)
async def start_pilot_workflow(
    workflow_id: uuid_module.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:pilot-workflow:submit")),
    db: AsyncSession = Depends(get_db),
) -> AsyncJobAcceptedResponse:
    workflow = await pilot_repo.get_workflow_by_id(db, workflow_id)

    if not workflow:
        raise NotFoundException("工作流")

    if workflow.status != "pending":
        raise BadRequestException(f"工作流状态为 {workflow.status}，无法启动")

    async def _run(_job_id: UUID) -> dict[str, Any]:
        await start_workflow_engine(workflow_id)
        return PilotWorkflowStartResult(message="工作流已启动", workflow_id=str(workflow_id)).model_dump(mode="json")

    job_id = await submit_job("research.pilot-workflow-start", _run)
    return AsyncJobAcceptedResponse(data=AsyncJobAccepted(job_id=str(job_id)))


@router.post(
    "/pilot/workflow/{workflow_id}/approve",
    status_code=202,
    response_model=AsyncJobAcceptedResponse,
    summary="确认当前步骤并执行下一步（异步任务）",
)
async def approve_pilot_workflow_step(
    workflow_id: uuid_module.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:pilot-workflow:approve")),
    db: AsyncSession = Depends(get_db),
) -> AsyncJobAcceptedResponse:
    workflow = await pilot_repo.get_workflow_by_id(db, workflow_id)
    if not workflow:
        raise NotFoundException("工作流")

    async def _run(_job_id: UUID) -> dict[str, Any]:
        result = await approve_step_engine(workflow_id)
        if "error" in result:
            raise RuntimeError(str(result["error"]))
        return PilotWorkflowApproveResult.model_validate(result).model_dump(mode="json")

    job_id = await submit_job("research.pilot-workflow-approve", _run)
    return AsyncJobAcceptedResponse(data=AsyncJobAccepted(job_id=str(job_id)))


@router.get(
    "/pilot/jobs/{job_id}",
    response_model=ResearchPilotJobStateApiResponse,
    summary="查询中试工作流异步任务状态",
)
async def get_pilot_job_status(
    job_id: str,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:pilot-workflow:read")),
    db: AsyncSession = Depends(get_db),
) -> ResearchPilotJobStateApiResponse:
    try:
        parsed_id = UUID(job_id)
    except ValueError as exc:
        raise NotFoundException("中试工作流任务") from exc

    job = await JobRepository(db).get(parsed_id)
    if job is None or job.name not in _PILOT_JOB_NAMES:
        raise NotFoundException("中试工作流任务")

    return ResearchPilotJobStateApiResponse(
        data=ResearchPilotJobState.model_validate(
            {
                "job_id": str(job.id),
                "status": job.state,
                "result": job.result,
                "error": job.error,
            }
        )
    )


@router.get("/pilot/workflow/{workflow_id}/steps/{step_id}", summary="获取步骤详情")
async def get_pilot_workflow_step(
    workflow_id: uuid_module.UUID,
    step_id: uuid_module.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:pilot-workflow:read")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PilotWorkflowStepResponse]:
    step = await pilot_repo.get_workflow_step_by_id(db, step_id)

    if not step or step.workflow_id != workflow_id:
        raise NotFoundException("步骤")

    return DataResponse[PilotWorkflowStepResponse](data=PilotWorkflowStepResponse.model_validate(step))


@router.post("/pilot/workflow/{workflow_id}/upload", summary="上传工艺文档")
async def upload_pilot_document(
    workflow_id: uuid_module.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:pilot-workflow:create")),
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PilotDocumentUploadResult]:
    workflow = await pilot_repo.get_workflow_by_id(db, workflow_id)

    if not workflow:
        raise NotFoundException("工作流")

    if workflow.status != "pending":
        raise BadRequestException("只有 pending 状态的工作流可以上传文档")

    if not storage.is_enabled():
        raise AppException(status_code=503, message="对象存储服务未启用，无法上传文档")

    safe_name = Path(file.filename or "document").name
    object_key = f"pilot_workflow/{workflow_id}_{safe_name}"
    content = await file.read()
    await asyncio.to_thread(
        storage.upload_object,
        "research",
        object_key,
        content,
        len(content),
        file.content_type or "application/octet-stream",
    )

    workflow.input_document_path = object_key
    await db.flush()

    return DataResponse[PilotDocumentUploadResult](
        data={
            "file_path": object_key,
            "filename": safe_name,
            "file_size": len(content),
        }
    )


@router.delete("/pilot/workflow/{workflow_id}", summary="删除工作流")
async def delete_pilot_workflow(
    workflow_id: uuid_module.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:pilot-workflow:delete")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[IdOnlyResult]:
    workflow = await pilot_repo.get_workflow_by_id(db, workflow_id)

    if not workflow:
        raise NotFoundException("工作流")

    # Soft delete

    workflow.is_deleted = True

    workflow.updated_by = current_user.id

    await db.flush()

    return DataResponse[IdOnlyResult](data={"id": str(workflow_id)})


@router.post("/literature/analyze", summary="AI 文献解析（流式）", response_model=None)
async def analyze_literature(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:literature:create")),
    file: UploadFile = File(...),
) -> StreamingResponse:
    """解析上传的文献文件（PDF/TXT），提取合成路线 - SSE 流式响应"""

    import asyncio
    import json

    from app.modules.research.literature_service import analyze_literature_with_ai

    # 读取文件内容

    content = await file.read()

    # 根据文件类型提取文本

    text = ""

    filename = file.filename.lower() if file.filename else ""

    async def event_stream():  # type: ignore[no-untyped-def]
        nonlocal text

        # 进度 10%: 开始解析文件

        yield f"data: {json.dumps({'progress': 10, 'status': 'reading', 'message': '正在读取文件...'})}\n\n"

        await asyncio.sleep(0.1)

        try:
            if filename.endswith(".txt"):
                text = content.decode("utf-8")

            elif filename.endswith(".md") or filename.endswith(".markdown"):
                text = content.decode("utf-8")

            elif filename.endswith(".pdf"):
                # 进度 20%: 解析 PDF

                yield f"data: {json.dumps({'progress': 20, 'status': 'extracting', 'message': '正在提取 PDF 文本...'})}\n\n"

                import io

                from pypdf import PdfReader

                reader = PdfReader(io.BytesIO(content))

                for page in reader.pages:
                    text += page.extract_text() + "\n"

            elif filename.endswith(".docx"):
                # 进度 20%: 解析 Word

                yield f"data: {json.dumps({'progress': 20, 'status': 'extracting', 'message': '正在提取 Word 文档...'})}\n\n"

                import io

                import docx

                doc = docx.Document(io.BytesIO(content))

                for para in doc.paragraphs:
                    text += para.text + "\n"

                for table in doc.tables:
                    for row in table.rows:
                        for cell in row.cells:
                            text += cell.text + " "

                        text += "\n"

            elif filename.endswith(".doc"):
                yield f"data: {json.dumps({'progress': 100, 'status': 'error', 'error': '不支持旧版 .doc 格式，请转换为 .docx 或 PDF 后上传'})}\n\n"

                return

            elif filename.endswith(".rtf"):
                text = content.decode("utf-8", errors="ignore")

                import re

                text = re.sub(r"\\[a-z]+[\d]*\s?", "", text)

                text = re.sub(r"[{}]", "", text)

            else:
                yield f"data: {json.dumps({'progress': 100, 'status': 'error', 'error': '不支持的文件格式，请上传 PDF、Word、TXT、Markdown 或 RTF 文件'})}\n\n"

                return

        except Exception as e:
            logger.exception(
                "Literature file extraction failed in SSE stream",
                extra={"biz_module": "research", "file_name": filename},
            )
            yield f"data: {json.dumps({'progress': 100, 'status': 'error', 'error': f'文件解析失败: {str(e)}'})}\n\n"

            return

        # 进度 30%: 文件提取完成

        yield f"data: {json.dumps({'progress': 30, 'status': 'extracted', 'message': f'文件提取完成，共 {len(text)} 字符'})}\n\n"

        await asyncio.sleep(0.1)

        # 进度 40%: 开始 AI 分析

        yield f"data: {json.dumps({'progress': 40, 'status': 'analyzing', 'message': 'AI 正在分析文献，提取合成路线...'})}\n\n"

        try:
            # 调用 AI 解析

            result = await analyze_literature_with_ai(text)

            # 进度 90%: AI 分析完成

            yield f"data: {json.dumps({'progress': 90, 'status': 'analyzed', 'message': 'AI 分析完成，正在整理结果...'})}\n\n"

            await asyncio.sleep(0.1)

            # 进度 100%: 完成

            yield f"data: {json.dumps({'progress': 100, 'status': 'complete', 'data': result})}\n\n"

        except Exception as e:
            logger.exception(
                "Literature AI analysis failed in SSE stream",
                extra={"biz_module": "research", "file_name": filename},
            )
            yield f"data: {json.dumps({'progress': 100, 'status': 'error', 'error': f'AI 解析失败: {str(e)}'})}\n\n"

    return StreamingResponse(event_stream(), media_type="text/event-stream")  # type: ignore[no-untyped-call]


# ==================== 打通路线 CRUD ====================


@router.get("/routes", summary="获取打通路线列表")
async def get_routes(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:route:read")),
    project_id: str | None = Query(None),
    status: str | None = Query(None),
    keyword: str | None = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[ResearchRouteResponse]]:
    from sqlalchemy import func, or_, select

    from app.modules.research.models import RouteDevelopment

    query = select(RouteDevelopment).where(~RouteDevelopment.is_deleted)

    count_query = select(func.count()).select_from(RouteDevelopment).where(~RouteDevelopment.is_deleted)

    if project_id:
        query = query.where(RouteDevelopment.project_id == project_id)

        count_query = count_query.where(RouteDevelopment.project_id == project_id)

    if status:
        query = query.where(RouteDevelopment.status == status)

        count_query = count_query.where(RouteDevelopment.status == status)

    if keyword:
        pattern = contains_pattern(keyword)

        like_filter = or_(
            RouteDevelopment.name.ilike(pattern, escape=LIKE_ESCAPE),
            RouteDevelopment.route_no.ilike(pattern, escape=LIKE_ESCAPE),
        )

        query = query.where(like_filter)

        count_query = count_query.where(like_filter)

    total = (await db.execute(count_query)).scalar_one()

    query = query.order_by(RouteDevelopment.updated_at.desc()).offset((page - 1) * page_size).limit(page_size)

    result = await db.execute(query)

    items = result.scalars().all()

    data = []  # type: ignore[var-annotated]

    for item in items:
        data.append(
            {
                "id": str(item.id),
                "project_id": item.project_id,
                "route_no": item.route_no,
                "name": item.name,
                "source": item.source,
                "source_reference": item.source_reference,
                "description": item.description,
                "status": item.status,
                "current_module": item.current_module,
                "literature_sources": item.literature_sources or [],
                "candidate_routes": item.candidate_routes or [],
                "selected_route_ids": item.selected_route_ids or [],
                "experiment_plans": item.experiment_plans or [],
                "experiments": [],  # Will be loaded separately
                "assessment": item.assessment,
                "deliverables": item.deliverables or [],
                "start_date": item.start_date.isoformat() if item.start_date else None,
                "end_date": item.end_date.isoformat() if item.end_date else None,
                "created_at": item.created_at.isoformat() if item.created_at else None,
                "updated_at": item.updated_at.isoformat() if item.updated_at else None,
                "created_by": str(item.created_by) if item.created_by else None,
            }
        )

    return DataResponse[list[ResearchRouteResponse]](
        data=data,
        meta=PaginationMeta(page=page, page_size=page_size, total=total),
    )


@router.get("/routes/{route_id}", summary="获取路线详情")
async def get_route(
    route_id: str,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:route:read")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[ResearchRouteResponse]:
    from sqlalchemy import select

    from app.modules.research.models import RouteDevelopment, RouteExperiment

    result = await db.execute(
        select(RouteDevelopment).where(
            RouteDevelopment.id == route_id,
            ~RouteDevelopment.is_deleted,
        )
    )

    route = result.scalar_one_or_none()

    if not route:
        raise NotFoundException("路线")

    # Load experiments

    exp_result = await db.execute(
        select(RouteExperiment)
        .where(
            RouteExperiment.route_id == str(route.id),
            ~RouteExperiment.is_deleted,
        )
        .order_by(RouteExperiment.experiment_date.desc())
    )

    experiments = exp_result.scalars().all()

    data = {
        "id": str(route.id),
        "project_id": route.project_id,
        "route_no": route.route_no,
        "name": route.name,
        "source": route.source,
        "source_reference": route.source_reference,
        "description": route.description,
        "status": route.status,
        "current_module": route.current_module,
        "literature_sources": route.literature_sources or [],
        "candidate_routes": route.candidate_routes or [],
        "selected_route_ids": route.selected_route_ids or [],
        "experiment_plans": route.experiment_plans or [],
        "experiments": [
            {
                "id": str(exp.id),
                "route_id": exp.route_id,
                "experiment_no": exp.experiment_no,
                "title": exp.title,
                "description": exp.description,
                "date": exp.experiment_date.isoformat() if exp.experiment_date else None,
                "operator": exp.operator,
                "status": exp.status,
                "reaction_temp": exp.reaction_temp,
                "reaction_time": exp.reaction_time,
                "yield": exp.yield_pct,
                "purity": exp.purity,
                "impurities": exp.impurities,
                "result_summary": exp.result_summary,
                "created_at": exp.created_at.isoformat() if exp.created_at else None,
                "updated_at": exp.updated_at.isoformat() if exp.updated_at else None,
            }
            for exp in experiments
        ],
        "assessment": route.assessment,
        "deliverables": route.deliverables or [],
        "start_date": route.start_date.isoformat() if route.start_date else None,
        "end_date": route.end_date.isoformat() if route.end_date else None,
        "created_at": route.created_at.isoformat() if route.created_at else None,
        "updated_at": route.updated_at.isoformat() if route.updated_at else None,
        "created_by": str(route.created_by) if route.created_by else None,
    }

    return DataResponse[ResearchRouteResponse](data=data)


@router.post("/routes", summary="创建路线")
async def create_route(
    current_user: RequiredUser,
    data: RouteCreateRequest,
    ctx: PermissionContext = Depends(require_permission("research:route:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[RouteCreateResult]:
    import uuid as uuid_mod
    from datetime import date as date_mod

    from app.modules.research.models import RouteDevelopment

    route = RouteDevelopment(
        id=str(uuid_mod.uuid4()),
        project_id=data.project_id,
        route_no=data.route_no or f"RD-{date_mod.today().year}-{str(uuid_mod.uuid4())[:6].upper()}",
        name=data.name,
        source=data.source,
        source_reference=data.source_reference,
        description=data.description,
        status="planning",
        current_module="research",
        created_by=current_user.id,
    )

    db.add(route)

    await db.flush()

    return DataResponse[RouteCreateResult](data={"id": str(route.id), "route_no": route.route_no})


@router.put("/routes/{route_id}", summary="更新路线（保存工作流状态）")
async def update_route(
    route_id: str,
    current_user: RequiredUser,
    data: RouteUpdateRequest,
    ctx: PermissionContext = Depends(require_permission("research:route:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[RouteUpdateResult]:
    from sqlalchemy import select

    from app.modules.research.models import RouteDevelopment

    result = await db.execute(
        select(RouteDevelopment).where(
            RouteDevelopment.id == route_id,
            ~RouteDevelopment.is_deleted,
        )
    )

    route = result.scalar_one_or_none()

    if not route:
        raise NotFoundException("路线")

    for field, value in data.model_dump(exclude_unset=True).items():
        setattr(route, field, value)

    route.updated_by = current_user.id

    await db.flush()

    return DataResponse[RouteUpdateResult](data={"id": str(route.id), "message": "已保存"})


@router.delete("/routes/{route_id}", summary="删除路线")
async def delete_route(
    route_id: str,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:route:delete")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[OperationMessage]:
    from sqlalchemy import select

    from app.modules.research.models import RouteDevelopment

    # 先查询路线是否存在（包括已删除的）

    result = await db.execute(
        select(RouteDevelopment).where(
            RouteDevelopment.id == route_id,
        )
    )

    route = result.scalar_one_or_none()

    if not route:
        raise NotFoundException("路线")

    # 如果已经删除，直接返回成功（幂等性）

    if route.is_deleted:
        return DataResponse[OperationMessage](data={"message": "已删除"})

    route.is_deleted = True

    await db.flush()

    return DataResponse[OperationMessage](data={"message": "已删除"})


# ==================== 实验记录 CRUD ====================


@router.post("/routes/{route_id}/experiments", summary="添加实验记录")
async def create_experiment(
    route_id: str,
    current_user: RequiredUser,
    data: RouteExperimentCreateRequest,
    ctx: PermissionContext = Depends(require_permission("research:route:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[ExperimentCreateResult]:
    import uuid as uuid_mod
    from datetime import date as date_mod

    # Count existing experiments for this route
    from sqlalchemy import func, select

    from app.modules.research.models import RouteExperiment

    count_result = await db.execute(
        select(func.count())
        .select_from(RouteExperiment)
        .where(
            RouteExperiment.route_id == route_id,
            ~RouteExperiment.is_deleted,
        )
    )

    count = count_result.scalar_one()

    exp_date = date_mod.today()
    if data.date:
        try:
            exp_date = date_mod.fromisoformat(data.date)
        except ValueError as exc:
            raise BadRequestException(f"无效的实验日期格式: {data.date}") from exc

    exp = RouteExperiment(
        id=str(uuid_mod.uuid4()),
        route_id=route_id,
        experiment_no=data.experiment_no or f"EXP-{count + 1:03d}",
        title=data.title,
        description=data.description,
        experiment_date=exp_date,
        operator=data.operator,
        status=data.status,
        reaction_temp=data.reaction_temp,
        reaction_time=data.reaction_time,
        yield_pct=data.yield_pct,
        purity=data.purity,
        impurities=data.impurities,
        result_summary=data.result_summary,
        created_by=current_user.id,
    )

    db.add(exp)

    await db.flush()

    return DataResponse[ExperimentCreateResult](data={"id": str(exp.id), "experiment_no": exp.experiment_no})


@router.put("/experiments/{exp_id}", summary="更新实验记录")
async def update_experiment(
    exp_id: str,
    current_user: RequiredUser,
    data: RouteExperimentUpdateRequest,
    ctx: PermissionContext = Depends(require_permission("research:route:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[ExperimentUpdateResult]:
    from datetime import date as date_mod

    from sqlalchemy import select

    from app.modules.research.models import RouteExperiment

    result = await db.execute(
        select(RouteExperiment).where(
            RouteExperiment.id == exp_id,
            ~RouteExperiment.is_deleted,
        )
    )

    exp = result.scalar_one_or_none()

    if not exp:
        raise NotFoundException("实验记录")

    updates = data.model_dump(exclude_unset=True)
    if "date" in updates:
        raw_date = updates.pop("date")
        if raw_date:
            try:
                exp.experiment_date = date_mod.fromisoformat(raw_date)
            except ValueError as exc:
                raise BadRequestException(f"无效的实验日期格式: {raw_date}") from exc

    for field, value in updates.items():
        setattr(exp, field, value)

    exp.updated_by = current_user.id

    await db.flush()

    return DataResponse[ExperimentUpdateResult](data={"id": str(exp.id), "message": "已保存"})


@router.delete("/experiments/{exp_id}", summary="删除实验记录")
async def delete_experiment(
    exp_id: str,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:route:delete")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[OperationMessage]:
    from sqlalchemy import select

    from app.modules.research.models import RouteExperiment

    result = await db.execute(
        select(RouteExperiment).where(
            RouteExperiment.id == exp_id,
            ~RouteExperiment.is_deleted,
        )
    )

    exp = result.scalar_one_or_none()

    if not exp:
        raise NotFoundException("实验记录")

    exp.is_deleted = True

    await db.flush()

    return DataResponse[OperationMessage](data={"message": "已删除"})


# ============ 工艺优化 API ============


@router.get("/optimizations", summary="获取工艺优化列表")
async def get_optimizations(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:optimization:read")),
    project_id: str | None = Query(None),
    status: str | None = Query(None),
    keyword: str | None = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[OptimizationResponse]]:
    from sqlalchemy import func, select

    from app.modules.research.models import ProcessOptimization

    query = select(ProcessOptimization).where(~ProcessOptimization.is_deleted)

    count_query = select(func.count()).select_from(ProcessOptimization).where(~ProcessOptimization.is_deleted)

    if project_id:
        query = query.where(ProcessOptimization.project_id == project_id)

        count_query = count_query.where(ProcessOptimization.project_id == project_id)

    if status:
        query = query.where(ProcessOptimization.status == status)

        count_query = count_query.where(ProcessOptimization.status == status)

    if keyword:
        pattern = contains_pattern(keyword)

        query = query.where(ProcessOptimization.name.ilike(pattern, escape=LIKE_ESCAPE))

        count_query = count_query.where(ProcessOptimization.name.ilike(pattern, escape=LIKE_ESCAPE))

    query = query.order_by(ProcessOptimization.created_at.desc())

    query = query.offset((page - 1) * page_size).limit(page_size)

    result = await db.execute(query)

    optimizations = result.scalars().all()

    total_result = await db.execute(count_query)

    total = total_result.scalar()

    return DataResponse[list[OptimizationResponse]](
        data=[
            {
                "id": str(opt.id),
                "project_id": opt.project_id,
                "source_route_id": opt.source_route_id,
                "name": opt.name,
                "description": opt.description,
                "status": opt.status,
                "current_module": opt.current_module,
                "doe_experiment": opt.doe_experiment,
                "impurity_study": opt.impurity_study,
                "crystal_form_study": opt.crystal_form_study,
                "quality_standard_set": opt.quality_standard_set,
                "scale_up_study": opt.scale_up_study,
                "start_date": str(opt.start_date) if opt.start_date else None,
                "end_date": str(opt.end_date) if opt.end_date else None,
                "created_at": opt.created_at.isoformat() if opt.created_at else None,
                "updated_at": opt.updated_at.isoformat() if opt.updated_at else None,
            }
            for opt in optimizations
        ],
        meta=PaginationMeta(page=page, page_size=page_size, total=total or 0),
    )


@router.get("/optimizations/{optimization_id}", summary="获取工艺优化详情")
async def get_optimization(
    optimization_id: str,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:optimization:read")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[OptimizationResponse]:
    from sqlalchemy import select

    from app.modules.research.models import ProcessOptimization

    result = await db.execute(
        select(ProcessOptimization).where(
            ProcessOptimization.id == optimization_id,
            ~ProcessOptimization.is_deleted,
        )
    )

    opt = result.scalar_one_or_none()

    if not opt:
        raise NotFoundException("工艺优化记录")

    return DataResponse[OptimizationResponse](
        data={
            "id": str(opt.id),
            "project_id": opt.project_id,
            "source_route_id": opt.source_route_id,
            "name": opt.name,
            "description": opt.description,
            "status": opt.status,
            "current_module": opt.current_module,
            "doe_experiment": opt.doe_experiment,
            "impurity_study": opt.impurity_study,
            "crystal_form_study": opt.crystal_form_study,
            "quality_standard_set": opt.quality_standard_set,
            "scale_up_study": opt.scale_up_study,
            "start_date": str(opt.start_date) if opt.start_date else None,
            "end_date": str(opt.end_date) if opt.end_date else None,
            "created_at": opt.created_at.isoformat() if opt.created_at else None,
            "updated_at": opt.updated_at.isoformat() if opt.updated_at else None,
        }
    )


@router.post("/optimizations", summary="创建工艺优化")
async def create_optimization(
    current_user: RequiredUser,
    data: OptimizationCreateRequest,
    ctx: PermissionContext = Depends(require_permission("research:optimization:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[OptimizationMutationResult]:
    import uuid
    from datetime import date

    from app.modules.research.models import ProcessOptimization

    opt = ProcessOptimization(
        id=str(uuid.uuid4()),
        optimization_no=data.optimization_no or f"OPT-{uuid.uuid4().hex[:8].upper()}",
        project_id=data.project_id,
        source_route_id=data.source_route_id,
        source_route_name=data.source_route_name,
        name=data.name,
        description=data.description,
        status="in_progress",
        current_module="doe",
        start_date=date.today(),
    )

    db.add(opt)

    await db.commit()

    await db.refresh(opt)

    return DataResponse[OptimizationMutationResult](
        data={
            "id": str(opt.id),
            "source_route_id": opt.source_route_id,
            "name": opt.name,
            "status": opt.status,
            "current_module": opt.current_module,
        }
    )


@router.put("/optimizations/{optimization_id}", summary="更新工艺优化")
async def update_optimization(
    optimization_id: str,
    current_user: RequiredUser,
    data: OptimizationUpdateRequest,
    ctx: PermissionContext = Depends(require_permission("research:optimization:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[OptimizationMutationResult]:
    from sqlalchemy import select

    from app.modules.research.models import ProcessOptimization

    result = await db.execute(
        select(ProcessOptimization).where(
            ProcessOptimization.id == optimization_id,
            ~ProcessOptimization.is_deleted,
        )
    )

    opt = result.scalar_one_or_none()

    if not opt:
        raise NotFoundException("工艺优化记录")

    for key, value in data.model_dump(exclude_unset=True).items():
        setattr(opt, key, value)

    opt.updated_by = current_user.id

    await db.commit()

    await db.refresh(opt)

    return DataResponse[OptimizationMutationResult](
        data={
            "id": str(opt.id),
            "source_route_id": opt.source_route_id,
            "name": opt.name,
            "status": opt.status,
            "current_module": opt.current_module,
        }
    )


@router.delete("/optimizations/{optimization_id}", summary="删除工艺优化")
async def delete_optimization(
    optimization_id: str,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:optimization:delete")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[OperationMessage]:
    from sqlalchemy import select

    from app.modules.research.models import ProcessOptimization

    result = await db.execute(select(ProcessOptimization).where(ProcessOptimization.id == optimization_id))

    opt = result.scalar_one_or_none()

    if not opt:
        # Idempotent delete: return success even if record doesn't exist

        return DataResponse[OperationMessage](data={"message": "工艺优化记录已删除"})

    opt.is_deleted = True

    await db.commit()

    return DataResponse[OperationMessage](data={"message": "工艺优化记录已删除"})


# ===== Pilot Workflow Endpoints =====


# Rd Project schemas


# ===== Milestone Endpoints =====


@router.post(
    "/projects/{project_id}/milestones",
    summary="创建里程碑",
)
async def create_milestone(
    project_id: UUID,
    data: RdMilestoneCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:project:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[RdMilestoneResponse]:
    user_id = current_user.id

    item = await service.create_milestone(db, project_id, data, user_id)
    return DataResponse[RdMilestoneResponse](data=RdMilestoneResponse.model_validate(item, from_attributes=True))


@router.get(
    "/projects/{project_id}/milestones",
    summary="获取里程碑列表",
)
async def get_milestones(
    current_user: RequiredUser,
    project_id: UUID,
    db: AsyncSession = Depends(get_db),
    ctx: PermissionContext = Depends(require_permission("research:project:read")),
) -> DataResponse[list[RdMilestoneResponse]]:
    items = await service.get_milestones(db, project_id)
    return DataResponse[list[RdMilestoneResponse]](
        data=[RdMilestoneResponse.model_validate(item, from_attributes=True) for item in items]
    )


@router.put(
    "/projects/milestones/{milestone_id}",
    summary="更新里程碑",
)
async def update_milestone(
    milestone_id: UUID,
    data: RdMilestoneUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:project:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[RdMilestoneResponse]:
    user_id = current_user.id

    item = await service.update_milestone(db, milestone_id, data, user_id)
    return DataResponse[RdMilestoneResponse](data=RdMilestoneResponse.model_validate(item, from_attributes=True))


# ===== Stage Record Endpoints =====


@router.post(
    "/projects/{project_id}/stages",
    summary="创建阶段记录",
)
async def create_stage_record(
    project_id: UUID,
    data: RdStageRecordCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:project:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[RdStageRecordResponse]:
    user_id = current_user.id

    item = await service.create_stage_record(db, project_id, data, user_id)
    return DataResponse[RdStageRecordResponse](data=RdStageRecordResponse.model_validate(item, from_attributes=True))


@router.get(
    "/projects/{project_id}/stages",
    summary="获取阶段记录列表",
)
async def get_stage_records(
    current_user: RequiredUser,
    project_id: UUID,
    db: AsyncSession = Depends(get_db),
    ctx: PermissionContext = Depends(require_permission("research:project:read")),
) -> DataResponse[list[RdStageRecordResponse]]:
    items = await service.get_stage_records(db, project_id)
    return DataResponse[list[RdStageRecordResponse]](
        data=[RdStageRecordResponse.model_validate(item, from_attributes=True) for item in items]
    )


@router.put(
    "/projects/stages/{record_id}",
    summary="更新阶段记录",
)
async def update_stage_record(
    record_id: UUID,
    data: RdStageRecordUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:project:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[RdStageRecordResponse]:
    user_id = current_user.id

    item = await service.update_stage_record(db, record_id, data, user_id)
    return DataResponse[RdStageRecordResponse](data=RdStageRecordResponse.model_validate(item, from_attributes=True))


# ===== Research Track Endpoints =====


@router.post(
    "/projects/{project_id}/tracks",
    summary="创建研究项",
)
async def create_research_track(
    project_id: UUID,
    data: RdResearchTrackCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:project:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[RdResearchTrackResponse]:
    user_id = current_user.id

    item = await service.create_research_track(db, project_id, data, user_id)
    return DataResponse[RdResearchTrackResponse](
        data=RdResearchTrackResponse.model_validate(item, from_attributes=True)
    )


@router.get("/tracks", summary="获取所有研究项列表")
async def get_all_research_tracks(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:track:read")),
    project_id: str | None = Query(None, description="按项目ID筛选"),
    track_type: str | None = Query(None, description="按研究项类型筛选"),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[ResearchTrackListItem]]:
    """获取所有研究项，支持按项目和类型筛选"""

    from sqlalchemy import select

    from app.modules.research.models import RdProject, RdResearchTrack

    stmt = (
        select(RdResearchTrack, RdProject.name.label("project_name"))
        .outerjoin(RdProject, RdResearchTrack.project_id == RdProject.id)
        .where(~RdResearchTrack.is_deleted)
        .where((~RdProject.is_deleted) | (RdProject.id.is_(None)))
    )

    if project_id and project_id.strip():
        stmt = stmt.where(RdResearchTrack.project_id == project_id.strip())

    if track_type and track_type.strip():
        stmt = stmt.where(RdResearchTrack.type == track_type.strip())

    stmt = stmt.order_by(RdResearchTrack.created_at.desc())

    result = await db.execute(stmt)

    tracks = []

    for row in result.all():
        track = row[0]

        project_name = row[1]

        tracks.append(
            {
                "id": str(track.id),
                "project_id": str(track.project_id),
                "project_name": project_name or "",
                "type": track.type,
                "name": track.name,
                "description": track.description,
                "status": track.status,
                "priority": track.priority,
                "current_conclusion": track.current_conclusion,
                "conclusion_version": track.conclusion_version,
                "conclusion_confidence": track.conclusion_confidence,
                "active_stages": track.active_stages,
                "owner_id": str(track.owner_id) if track.owner_id else None,
                "created_at": track.created_at.isoformat() if track.created_at else None,
                "updated_at": track.updated_at.isoformat() if track.updated_at else None,
            }
        )

    return DataResponse[list[ResearchTrackListItem]](data=tracks)


@router.get(
    "/projects/{project_id}/tracks",
    summary="获取研究项列表",
)
async def get_research_tracks(
    current_user: RequiredUser,
    project_id: UUID,
    db: AsyncSession = Depends(get_db),
    ctx: PermissionContext = Depends(require_permission("research:project:read")),
) -> DataResponse[list[RdResearchTrackResponse]]:
    items = await service.get_research_tracks(db, project_id)
    return DataResponse[list[RdResearchTrackResponse]](
        data=[RdResearchTrackResponse.model_validate(item, from_attributes=True) for item in items]
    )


@router.put(
    "/projects/tracks/{track_id}",
    summary="更新研究项",
)
async def update_research_track(
    track_id: UUID,
    data: RdResearchTrackUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:track:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[RdResearchTrackResponse]:
    user_id = current_user.id

    item = await service.update_research_track(db, track_id, data, user_id)
    return DataResponse[RdResearchTrackResponse](
        data=RdResearchTrackResponse.model_validate(item, from_attributes=True)
    )


# ===== Research Finding Endpoints =====


@router.post(
    "/tracks/{track_id}/findings",
    summary="创建研究发现",
)
async def create_research_finding(
    track_id: UUID,
    data: RdResearchFindingCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:track:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[RdResearchFindingResponse]:
    user_id = current_user.id

    item = await service.create_research_finding(db, track_id, data, user_id)
    return DataResponse[RdResearchFindingResponse](
        data=RdResearchFindingResponse.model_validate(item, from_attributes=True)
    )


@router.get(
    "/tracks/{track_id}/findings",
    summary="获取研究发现列表",
)
async def get_research_findings(
    current_user: RequiredUser,
    track_id: UUID,
    db: AsyncSession = Depends(get_db),
    ctx: PermissionContext = Depends(require_permission("research:track:read")),
) -> DataResponse[list[RdResearchFindingResponse]]:
    items = await service.get_research_findings(db, track_id)
    return DataResponse[list[RdResearchFindingResponse]](
        data=[RdResearchFindingResponse.model_validate(item, from_attributes=True) for item in items]
    )


@router.put(
    "/findings/{finding_id}",
    summary="更新研究发现",
)
async def update_research_finding(
    finding_id: UUID,
    data: RdResearchFindingUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:track:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[RdResearchFindingResponse]:
    user_id = current_user.id

    item = await service.update_research_finding(db, finding_id, data, user_id)
    return DataResponse[RdResearchFindingResponse](
        data=RdResearchFindingResponse.model_validate(item, from_attributes=True)
    )


# ===== Conclusion Version Endpoints =====


@router.post("/tracks/{track_id}/conclusions", summary="发布新结论版本")
async def publish_conclusion_version(
    track_id: UUID,
    data: PublishConclusionRequest,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:track:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[ConclusionPublishResult]:
    """发布新的结论版本，更新研究项的当前结论"""

    user_id = current_user.id

    result = await service.publish_conclusion_version(db, track_id, data.conclusion, data.confidence, user_id)
    return DataResponse[ConclusionPublishResult](data=result)


@router.get("/tracks/{track_id}/conclusions", summary="获取结论历史")
async def get_conclusion_history(
    current_user: RequiredUser,
    track_id: UUID,
    db: AsyncSession = Depends(get_db),
    ctx: PermissionContext = Depends(require_permission("research:track:read")),
) -> DataResponse[list[ConclusionVersionItem]]:
    """获取研究项的结论版本历史"""

    versions = await service.get_conclusion_history(db, track_id)
    return DataResponse[list[ConclusionVersionItem]](data=versions)


# ===== RdProject API Endpoints =====


@router.get("/rd-projects", summary="获取研发项目列表(RdProject)")
async def get_rd_projects(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:project:read")),
    stage: str | None = Query(None, description="当前阶段"),
    status: str | None = Query(None, description="状态"),
    keyword: str | None = Query(None, description="搜索关键词"),
    project_type: str | None = Query(None, description="项目类型"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[RdProjectResponse]]:
    projects, total = await service.get_rd_projects(
        db,
        stage=stage,
        status=status,
        keyword=keyword,
        project_type=project_type,
        page=page,
        page_size=page_size,
    )

    return DataResponse[list[RdProjectResponse]](
        data=[RdProjectResponse.model_validate(p) for p in projects],
        meta=PaginationMeta(page=page, page_size=page_size, total=total),
    )


@router.get("/rd-projects/{project_id}", summary="获取研发项目详情(RdProject)")
async def get_rd_project(
    project_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:project:read")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[RdProjectResponse]:
    project = await service.get_rd_project(db, project_id)

    return DataResponse[RdProjectResponse](data=RdProjectResponse.model_validate(project))


@router.post("/rd-projects", summary="创建研发项目(RdProject)")
async def create_rd_project(
    data: RdProjectCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:project:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[RdProjectResponse]:
    user_id = current_user.id

    project = await service.create_rd_project(db, data, user_id)

    return DataResponse[RdProjectResponse](
        data=RdProjectResponse.model_validate(project),
        message="创建成功",
    )


@router.put("/rd-projects/{project_id}", summary="更新研发项目(RdProject)")
async def update_rd_project(
    project_id: UUID,
    data: RdProjectUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:project:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[RdProjectResponse]:
    user_id = current_user.id

    project = await service.update_rd_project(db, project_id, data, user_id)

    return DataResponse[RdProjectResponse](
        data=RdProjectResponse.model_validate(project),
        message="更新成功",
    )


@router.delete("/rd-projects/{project_id}", summary="删除研发项目(RdProject)")
async def delete_rd_project(
    project_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:project:delete")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[None]:
    user_id = current_user.id

    await service.delete_rd_project(db, project_id, user_id)

    return DataResponse[None](message="删除成功")


# ===== Stage Transition API Endpoints =====


@router.post("/rd-projects/{project_id}/transition", summary="阶段流转")
async def transition_stage(
    project_id: UUID,
    current_user: RequiredUser,
    data: StageTransitionRequest,
    ctx: PermissionContext = Depends(require_permission("research:project:submit")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[StageTransitionResult]:
    user_id = current_user.id

    result = await service.transition_stage(db, project_id, data.target_stage, data.review_notes, user_id)

    if result.get("success"):
        return DataResponse[StageTransitionResult](data=result, message="阶段流转成功")

    else:
        raise BadRequestException(result.get("message", "阶段流转失败"))


@router.get("/rd-projects/{project_id}/transition-check", summary="检查阶段流转条件")
async def check_stage_transition(
    project_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:project:read")),
    target_stage: str = Query(..., description="目标阶段"),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[StageTransitionCheckResult]:
    result = await service.check_stage_transition(db, project_id, target_stage)

    return DataResponse[StageTransitionCheckResult](data=result)


# ===== 中试研究 API Endpoints =====


@router.get("/pilot-studies", summary="获取中试研究记录列表")
async def get_pilot_studies(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:pilot-study:read")),
    project_id: UUID = Query(..., description="项目ID"),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[RdPilotStudyResponse]]:
    studies = await service.get_pilot_studies(db, project_id)

    return DataResponse[list[RdPilotStudyResponse]](data=[RdPilotStudyResponse.model_validate(s) for s in studies])


@router.post("/pilot-studies", summary="创建中试研究记录")
async def create_pilot_study(
    data: RdPilotStudyCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:pilot-study:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[RdPilotStudyResponse]:
    user_id = current_user.id

    study = await service.create_pilot_study(db, data, user_id)

    return DataResponse[RdPilotStudyResponse](
        data=RdPilotStudyResponse.model_validate(study),
        message="创建成功",
    )


@router.put("/pilot-studies/{study_id}", summary="更新中试研究记录")
async def update_pilot_study(
    study_id: UUID,
    data: RdPilotStudyUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:pilot-study:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[RdPilotStudyResponse]:
    user_id = current_user.id

    study = await service.update_pilot_study(db, study_id, data, user_id)

    return DataResponse[RdPilotStudyResponse](
        data=RdPilotStudyResponse.model_validate(study),
        message="更新成功",
    )


# ===== 工艺验证 API Endpoints =====


@router.get("/process-validations", summary="获取工艺验证记录列表")
async def get_validations(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:process-validation:read")),
    project_id: UUID = Query(..., description="项目ID"),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[RdProcessValidationResponse]]:
    validations = await service.get_validations(db, project_id)

    return DataResponse[list[RdProcessValidationResponse]](
        data=[RdProcessValidationResponse.model_validate(v) for v in validations]
    )


@router.post("/process-validations", summary="创建工艺验证记录")
async def create_validation(
    data: RdProcessValidationCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:process-validation:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[RdProcessValidationResponse]:
    user_id = current_user.id

    validation = await service.create_validation(db, data, user_id)

    return DataResponse[RdProcessValidationResponse](
        data=RdProcessValidationResponse.model_validate(validation),
        message="创建成功",
    )


@router.put("/process-validations/{validation_id}", summary="更新工艺验证记录")
async def update_validation(
    validation_id: UUID,
    data: RdProcessValidationUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:process-validation:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[RdProcessValidationResponse]:
    user_id = current_user.id

    validation = await service.update_validation(db, validation_id, data, user_id)

    return DataResponse[RdProcessValidationResponse](
        data=RdProcessValidationResponse.model_validate(validation),
        message="更新成功",
    )


# ===== 申报资料 API Endpoints =====


@router.get("/registration-filings", summary="获取申报资料记录列表")
async def get_filings(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:registration-filing:read")),
    project_id: UUID = Query(..., description="项目ID"),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[RdRegistrationFilingResponse]]:
    filings = await service.get_filings(db, project_id)

    return DataResponse[list[RdRegistrationFilingResponse]](
        data=[RdRegistrationFilingResponse.model_validate(f) for f in filings]
    )


@router.post("/registration-filings", summary="创建申报资料记录")
async def create_filing(
    data: RdRegistrationFilingCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:registration-filing:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[RdRegistrationFilingResponse]:
    user_id = current_user.id

    filing = await service.create_filing(db, data, user_id)

    return DataResponse[RdRegistrationFilingResponse](
        data=RdRegistrationFilingResponse.model_validate(filing),
        message="创建成功",
    )


@router.put("/registration-filings/{filing_id}", summary="更新申报资料记录")
async def update_filing(
    filing_id: UUID,
    data: RdRegistrationFilingUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:registration-filing:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[RdRegistrationFilingResponse]:
    user_id = current_user.id

    filing = await service.update_filing(db, filing_id, data, user_id)

    return DataResponse[RdRegistrationFilingResponse](
        data=RdRegistrationFilingResponse.model_validate(filing),
        message="更新成功",
    )


# ===== RdStageDeliverable API Endpoints =====


@router.post(
    "/rd-stage-deliverables",
    summary="创建阶段交付物",
)
async def create_rd_stage_deliverable_api(
    data: RdStageDeliverableCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:stage-deliverable:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[RdStageDeliverableResponse]:
    user_id = current_user.id

    _validate_deliverable_stage_type(data.stage, data.deliverable_type)
    deliverable = await service.create_rd_stage_deliverable(db, data, user_id)

    return DataResponse[RdStageDeliverableResponse](
        data=RdStageDeliverableResponse.model_validate(deliverable.__dict__)
    )


@router.get(
    "/rd-stage-deliverables/{deliverable_id}",
    summary="获取阶段交付物",
)
async def get_rd_stage_deliverable_api(
    deliverable_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:stage-deliverable:read")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[RdStageDeliverableResponse]:
    deliverable = await service.get_rd_stage_deliverable(db, deliverable_id)

    return DataResponse[RdStageDeliverableResponse](
        data=RdStageDeliverableResponse.model_validate(deliverable.__dict__)
    )


@router.get(
    "/rd-stage-deliverables",
    summary="获取阶段交付物列表",
)
async def list_rd_stage_deliverables_api(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:stage-deliverable:read")),
    project_id: UUID | None = None,
    stage: str | None = None,
    deliverable_type: str | None = None,
    status: str | None = None,
    page: int = 1,
    page_size: int = 20,
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[RdStageDeliverableResponse]]:
    items, total = await service.list_rd_stage_deliverables(
        db, project_id, stage, deliverable_type, status, page, page_size
    )

    return DataResponse[list[RdStageDeliverableResponse]](
        data=[RdStageDeliverableResponse.model_validate(i.__dict__) for i in items],
        meta={"page": page, "page_size": page_size, "total": total},
    )


@router.put(
    "/rd-stage-deliverables/{deliverable_id}",
    summary="更新阶段交付物",
)
async def update_rd_stage_deliverable_api(
    deliverable_id: UUID,
    data: RdStageDeliverableUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:stage-deliverable:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[RdStageDeliverableResponse]:
    user_id = current_user.id

    deliverable = await service.update_rd_stage_deliverable(db, deliverable_id, data, user_id)

    return DataResponse[RdStageDeliverableResponse](
        data=RdStageDeliverableResponse.model_validate(deliverable.__dict__)
    )


@router.delete(
    "/rd-stage-deliverables/{deliverable_id}",
    summary="删除阶段交付物",
)
async def delete_rd_stage_deliverable_api(
    deliverable_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:stage-deliverable:delete")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[None]:
    user_id = current_user.id

    await service.delete_rd_stage_deliverable(db, deliverable_id, user_id)

    return DataResponse[None](message="删除成功")


@router.post(
    "/rd-stage-deliverables/{deliverable_id}/upload",
    summary="上传交付物附件",
)
async def upload_deliverable_file(
    deliverable_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:stage-deliverable:create")),
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[DeliverableUploadResult]:
    """上传交付物附件文件至对象存储"""
    if not storage.is_enabled():
        raise AppException(status_code=503, message="对象存储服务未启用，无法上传附件")

    content = await file.read()
    file_size = len(content)
    # 格式与大小校验（仅允许 PDF / Word 文档），并做路径穿越防护
    filename = _validate_deliverable_upload(file.filename or "unknown", file_size)
    object_key = f"deliverables/{deliverable_id}_{filename}"

    await asyncio.to_thread(
        storage.upload_object,
        "research",
        object_key,
        content,
        file_size,
        file.content_type or "application/octet-stream",
    )

    file_url = f"/api/v1/research/rd-stage-deliverables/{deliverable_id}/download"

    await service.update_rd_stage_deliverable(
        db,
        deliverable_id,
        RdStageDeliverableUpdate(file_url=file_url, file_name=filename, file_size=file_size),
        current_user.id,
    )

    return DataResponse[DeliverableUploadResult](
        data=DeliverableUploadResult(
            file_url=file_url,
            file_name=filename,
            file_size=file_size,
            deliverable_id=deliverable_id,
        )
    )


@router.post(
    "/rd-stage-deliverables/upload",
    summary="创建交付物并上传附件",
)
async def create_deliverable_with_upload(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:stage-deliverable:create")),
    project_id: UUID = Form(...),
    stage: str = Form(...),
    deliverable_type: str = Form(...),
    title: str = Form(...),
    status: str = Form("draft"),
    version: str = Form("v1.0"),
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[DeliverableUploadResult]:
    """一步到位：创建阶段交付物并保存上传的 PDF / Word 附件。

    用于交付物尚未创建的场景：用户直接上传文件即生成一条交付物记录。
    """

    _validate_deliverable_stage_type(stage, deliverable_type)

    if not storage.is_enabled():
        raise AppException(status_code=503, message="对象存储服务未启用，无法上传附件")

    content = await file.read()
    file_size = len(content)
    filename = _validate_deliverable_upload(file.filename or "unknown", file_size)

    deliverable = await service.create_rd_stage_deliverable(
        db,
        RdStageDeliverableCreate(
            project_id=project_id,
            stage=stage,
            deliverable_type=deliverable_type,
            title=title,
            status=status,
            version=version,
        ),
        current_user.id,
    )

    object_key = f"deliverables/{deliverable.id}_{filename}"
    await asyncio.to_thread(
        storage.upload_object,
        "research",
        object_key,
        content,
        file_size,
        file.content_type or "application/octet-stream",
    )

    file_url = f"/api/v1/research/rd-stage-deliverables/{deliverable.id}/download"

    await service.update_rd_stage_deliverable(
        db,
        deliverable.id,
        RdStageDeliverableUpdate(file_url=file_url, file_name=filename, file_size=file_size),
        current_user.id,
    )

    return DataResponse[DeliverableUploadResult](
        data=DeliverableUploadResult(
            file_url=file_url,
            file_name=filename,
            file_size=file_size,
            deliverable_id=deliverable.id,
        )
    )


@router.get(
    "/rd-stage-deliverables/{deliverable_id}/download",
    summary="下载交付物附件",
)
async def download_deliverable_file(
    deliverable_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:stage-deliverable:read")),
    db: AsyncSession = Depends(get_db),
) -> Response:
    """下载交付物附件文件（优先对象存储，兼容历史本地附件只读回退）"""
    deliverable = await service.get_rd_stage_deliverable(db, deliverable_id)

    if not deliverable.file_name:
        raise NotFoundException("附件文件")

    safe_name = Path(deliverable.file_name).name
    object_key = f"deliverables/{deliverable_id}_{safe_name}"
    stored = await asyncio.to_thread(storage.get_object, "research", object_key)
    if stored is not None:
        data_bytes, content_type = stored
        encoded = quote(safe_name)
        return Response(
            content=data_bytes,
            media_type=content_type or "application/octet-stream",
            headers={"Content-Disposition": f"attachment; filename*=UTF-8''{encoded}"},
        )

    file_name = f"{deliverable_id}_{safe_name}"
    file_path = os.path.join(_deliverable_upload_dir(), file_name)

    if not os.path.exists(file_path):
        # 兼容历史版本写在 /tmp 下的附件
        legacy_dir = _legacy_deliverable_dir()
        if legacy_dir:
            legacy_path = os.path.join(legacy_dir, file_name)
            if os.path.exists(legacy_path):
                file_path = legacy_path

    if not os.path.exists(file_path):
        raise NotFoundException("文件")

    return FileResponse(file_path, filename=safe_name, media_type="application/octet-stream")


# ===== 中试研究 API =====


@router.get("/rd-pilot-studies", summary="获取中试研究列表")  # type: ignore[no-redef]
async def get_pilot_studies(  # noqa: F811
    project_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:pilot-study:read")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[RdPilotStudyResponse]]:
    items = await service.get_pilot_studies(db, project_id)

    return DataResponse[list[RdPilotStudyResponse]](
        data=[RdPilotStudyResponse.model_validate(i.__dict__) for i in items]
    )


@router.post("/rd-pilot-studies", summary="创建中试研究")
async def create_pilot_study_api(
    data: RdPilotStudyCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:pilot-study:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[RdPilotStudyResponse]:
    user_id = current_user.id

    item = await service.create_pilot_study(db, data, user_id)

    return DataResponse[RdPilotStudyResponse](data=RdPilotStudyResponse.model_validate(item.__dict__))


@router.put("/rd-pilot-studies/{study_id}", summary="更新中试研究")
async def update_pilot_study_api(
    study_id: UUID,
    data: RdPilotStudyUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:pilot-study:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[RdPilotStudyResponse]:
    user_id = current_user.id

    item = await service.update_pilot_study(db, study_id, data, user_id)

    return DataResponse[RdPilotStudyResponse](data=RdPilotStudyResponse.model_validate(item.__dict__))


@router.delete("/rd-pilot-studies/{study_id}", summary="删除中试研究")
async def delete_pilot_study_api(
    study_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:pilot-study:delete")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[None]:
    user_id = current_user.id

    await service.delete_pilot_study(db, study_id, user_id)

    return DataResponse[None](message="删除成功")


# ===== 工艺验证 API =====


@router.get("/rd-process-validations", summary="获取工艺验证列表")  # type: ignore[no-redef]
async def get_validations(  # noqa: F811
    project_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:process-validation:read")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[RdProcessValidationResponse]]:
    items = await service.get_validations(db, project_id)

    return DataResponse[list[RdProcessValidationResponse]](
        data=[RdProcessValidationResponse.model_validate(i.__dict__) for i in items]
    )


@router.post("/rd-process-validations", summary="创建工艺验证")
async def create_validation_api(
    data: RdProcessValidationCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:process-validation:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[RdProcessValidationResponse]:
    user_id = current_user.id

    item = await service.create_validation(db, data, user_id)

    return DataResponse[RdProcessValidationResponse](data=RdProcessValidationResponse.model_validate(item.__dict__))


@router.put("/rd-process-validations/{validation_id}", summary="更新工艺验证")
async def update_validation_api(
    validation_id: UUID,
    data: RdProcessValidationUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:process-validation:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[RdProcessValidationResponse]:
    user_id = current_user.id

    item = await service.update_validation(db, validation_id, data, user_id)

    return DataResponse[RdProcessValidationResponse](data=RdProcessValidationResponse.model_validate(item.__dict__))


@router.delete("/rd-process-validations/{validation_id}", summary="删除工艺验证")
async def delete_validation_api(
    validation_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:process-validation:delete")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[None]:
    user_id = current_user.id

    await service.delete_validation(db, validation_id, user_id)

    return DataResponse[None](message="删除成功")


# ===== 申报资料 API =====


@router.get("/rd-registration-filings", summary="获取申报资料列表")  # type: ignore[no-redef]
async def get_filings(  # noqa: F811
    project_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:registration-filing:read")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[RdRegistrationFilingResponse]]:
    items = await service.get_filings(db, project_id)

    return DataResponse[list[RdRegistrationFilingResponse]](
        data=[RdRegistrationFilingResponse.model_validate(i.__dict__) for i in items]
    )


@router.post("/rd-registration-filings", summary="创建申报资料")
async def create_filing_api(
    data: RdRegistrationFilingCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:registration-filing:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[RdRegistrationFilingResponse]:
    user_id = current_user.id

    item = await service.create_filing(db, data, user_id)

    return DataResponse[RdRegistrationFilingResponse](data=RdRegistrationFilingResponse.model_validate(item.__dict__))


@router.put("/rd-registration-filings/{filing_id}", summary="更新申报资料")
async def update_filing_api(
    filing_id: UUID,
    data: RdRegistrationFilingUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:registration-filing:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[RdRegistrationFilingResponse]:
    user_id = current_user.id

    item = await service.update_filing(db, filing_id, data, user_id)

    return DataResponse[RdRegistrationFilingResponse](data=RdRegistrationFilingResponse.model_validate(item.__dict__))


@router.delete("/rd-registration-filings/{filing_id}", summary="删除申报资料")
async def delete_filing_api(
    filing_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:registration-filing:delete")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[None]:
    user_id = current_user.id

    await service.delete_filing(db, filing_id, user_id)

    return DataResponse[None](message="删除成功")


# ===== 实验记录 API Endpoints =====


@router.get("/experiment-logs", summary="获取实验记录列表")
async def get_experiment_logs(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:experiment-log:read")),
    project_id: UUID = Query(..., description="项目ID"),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[RdExperimentLogResponse]]:
    logs = await service.get_experiment_logs(db, project_id)

    return DataResponse[list[RdExperimentLogResponse]](
        data=[RdExperimentLogResponse.model_validate(log) for log in logs]
    )


@router.post("/experiment-logs", summary="创建实验记录")
async def create_experiment_log(
    data: RdExperimentLogCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:experiment-log:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[RdExperimentLogResponse]:
    user_id = current_user.id

    log = await service.create_experiment_log(db, data, user_id)

    await db.commit()

    return DataResponse[RdExperimentLogResponse](
        data=RdExperimentLogResponse.model_validate(log),
        message="创建成功",
    )


@router.put("/experiment-logs/{log_id}", summary="更新实验记录")
async def update_experiment_log(
    log_id: UUID,
    data: RdExperimentLogUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:experiment-log:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[RdExperimentLogResponse]:
    user_id = current_user.id

    log = await service.update_experiment_log(db, log_id, data, user_id)

    await db.commit()

    return DataResponse[RdExperimentLogResponse](
        data=RdExperimentLogResponse.model_validate(log),
        message="更新成功",
    )


@router.delete("/experiment-logs/{log_id}", summary="删除实验记录")
async def delete_experiment_log(
    log_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:experiment-log:delete")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[None]:
    user_id = current_user.id

    await service.delete_experiment_log(db, log_id, user_id)

    return DataResponse[None](message="删除成功")


# ===== 研发报告 API Endpoints =====


@router.get("/reports", summary="获取研发报告列表")
async def get_reports(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:report:read")),
    project_id: UUID = Query(..., description="项目ID"),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[RdReportResponse]]:
    reports = await service.get_reports(db, project_id)

    return DataResponse[list[RdReportResponse]](data=[RdReportResponse.model_validate(r) for r in reports])


@router.post("/reports", summary="创建研发报告")
async def create_report(
    data: RdReportCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:report:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[RdReportResponse]:
    user_id = current_user.id

    report = await service.create_report(db, data, user_id)

    await db.commit()

    return DataResponse[RdReportResponse](
        data=RdReportResponse.model_validate(report),
        message="创建成功",
    )


@router.put("/reports/{report_id}", summary="更新研发报告")
async def update_report(
    report_id: UUID,
    data: RdReportUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:report:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[RdReportResponse]:
    user_id = current_user.id

    report = await service.update_report(db, report_id, data, user_id)

    await db.commit()

    return DataResponse[RdReportResponse](
        data=RdReportResponse.model_validate(report),
        message="更新成功",
    )


@router.delete("/reports/{report_id}", summary="删除研发报告")
async def delete_report(
    report_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:report:delete")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[None]:
    user_id = current_user.id

    await service.delete_report(db, report_id, user_id)

    return DataResponse[None](message="删除成功")


# ===== 立项申请 API Endpoints =====


@router.get("/initiations", summary="获取立项申请列表")
async def get_initiations(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:initiation:read")),
    project_id: UUID = Query(..., description="项目ID"),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[RdInitiationResponse]]:
    items = await service.get_initiations(db, project_id)

    return DataResponse[list[RdInitiationResponse]](
        data=[RdInitiationResponse.model_validate(i.__dict__) for i in items]
    )


@router.post("/initiations", summary="创建立项申请")
async def create_initiation(
    data: RdInitiationCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:initiation:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[RdInitiationResponse]:
    user_id = current_user.id

    item = await service.create_initiation(db, data, user_id)

    await db.commit()

    return DataResponse[RdInitiationResponse](
        data=RdInitiationResponse.model_validate(item.__dict__),
        message="创建成功",
    )


@router.put("/initiations/{initiation_id}", summary="更新立项申请")
async def update_initiation(
    initiation_id: UUID,
    data: RdInitiationUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:initiation:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[RdInitiationResponse]:
    user_id = current_user.id

    item = await service.update_initiation(db, initiation_id, data, user_id)

    await db.commit()

    return DataResponse[RdInitiationResponse](
        data=RdInitiationResponse.model_validate(item.__dict__),
        message="更新成功",
    )


@router.delete("/initiations/{initiation_id}", summary="删除立项申请")
async def delete_initiation(
    initiation_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:initiation:delete")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[None]:
    user_id = current_user.id

    await service.delete_initiation(db, initiation_id, user_id)

    return DataResponse[None](message="删除成功")


# ===== 研究项/发现删除 API =====


@router.delete("/projects/tracks/{track_id}", summary="删除研究项")
async def delete_research_track(
    track_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:track:delete")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[None]:
    """软删除研究项"""

    from app.modules.research.models import RdResearchTrack

    result = await db.execute(
        select(RdResearchTrack).where(
            RdResearchTrack.id == track_id,
            ~RdResearchTrack.is_deleted,
        )
    )

    track = result.scalar_one_or_none()

    if not track:
        raise NotFoundException("研究项")

    track.is_deleted = True

    track.updated_by = current_user.id

    await db.commit()

    return DataResponse[None](message="删除成功")


@router.delete("/findings/{finding_id}", summary="删除研究发现")
async def delete_research_finding(
    finding_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:track:delete")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[None]:
    """软删除研究发现"""

    from app.modules.research.models import RdResearchFinding

    result = await db.execute(
        select(RdResearchFinding).where(
            RdResearchFinding.id == finding_id,
            ~RdResearchFinding.is_deleted,
        )
    )

    finding = result.scalar_one_or_none()

    if not finding:
        raise NotFoundException("研究发现")

    finding.is_deleted = True

    finding.updated_by = current_user.id

    await db.commit()

    return DataResponse[None](message="删除成功")


# ===== 研究项详情 API =====


@router.get("/tracks/{track_id}", summary="获取研究项详情")
async def get_track_detail(
    track_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:track:read")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[ResearchTrackDetailResponse]:
    """获取研究项详情，包含研究发现和结论历史"""

    from sqlalchemy import select

    from app.modules.research.models import RdResearchTrack

    result = await db.execute(
        select(RdResearchTrack).where(
            RdResearchTrack.id == track_id,
            ~RdResearchTrack.is_deleted,
        )
    )

    track = result.scalar_one_or_none()

    if not track:
        raise NotFoundException("研究项")

    # Get findings

    findings = await service.get_research_findings(db, track_id)

    # Get conclusion history

    conclusion_history = await service.get_conclusion_history(db, track_id)

    track_data = RdResearchTrackResponse.model_validate(track.__dict__).model_dump()

    track_data["findings"] = [RdResearchFindingResponse.model_validate(f.__dict__).model_dump() for f in findings]

    track_data["conclusion_history"] = conclusion_history

    return DataResponse[ResearchTrackDetailResponse](data=track_data)


# ===== 结论版本管理 API =====


@router.post("/tracks/{track_id}/conclusion-versions", summary="发布新结论版本")
async def create_conclusion_version_api(
    track_id: UUID,
    data: RdTrackConclusionVersionCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:track:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[ConclusionPublishResult]:
    """发布新的结论版本"""

    version_data = data.model_dump()

    version_data["track_id"] = track_id

    version_data["author_id"] = current_user.id

    # Also update the track's current conclusion

    result = await service.publish_conclusion_version(
        db,
        track_id,
        data.conclusion or "",
        data.confidence,
        current_user.id,
        data.change_summary,
        data.evidence_refs,
    )

    await db.commit()

    return DataResponse[ConclusionPublishResult](data=result, message="结论版本发布成功")


@router.get("/tracks/{track_id}/conclusion-versions", summary="获取结论版本历史")
async def get_conclusion_versions_api(
    track_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:track:read")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[ConclusionVersionItem]]:
    """获取研究项的结论版本历史"""

    versions = await service.get_conclusion_history(db, track_id)

    return DataResponse[list[ConclusionVersionItem]](data=versions)


# ===== 数据导出 API =====


import csv  # noqa: E402
import io  # noqa: E402


@router.get("/export/projects", summary="导出项目列表 CSV")
async def export_projects_csv(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:project:export")),
    db: AsyncSession = Depends(get_db),
) -> StreamingResponse:
    """导出所有研发项目为 CSV 文件"""

    from sqlalchemy import select

    from app.modules.research.models import RdProject

    result = await db.execute(select(RdProject).where(~RdProject.is_deleted))

    projects = result.scalars().all()

    # Create CSV

    output = io.StringIO()

    writer = csv.writer(output)

    # Header

    writer.writerow(
        [
            "ID",
            "品种名称",
            "API全称",
            "CAS号",
            "分子式",
            "分子量",
            "适应症",
            "项目类型",
            "优先级",
            "当前阶段",
            "状态",
            "总体进度",
            "开始日期",
            "目标申报日期",
            "实际申报日期",
            "备注",
        ]
    )

    # Data rows

    for p in projects:
        writer.writerow(
            [
                str(p.id),
                p.name,
                p.api_name,
                p.cas_number or "",
                p.molecular_formula or "",
                p.molecular_weight or "",
                p.indication or "",
                p.project_type or "",
                p.priority or "",
                p.current_stage or "",
                p.status or "",
                p.overall_progress or "",
                p.start_date.isoformat() if p.start_date else "",
                p.target_filing_date.isoformat() if p.target_filing_date else "",
                p.actual_filing_date.isoformat() if p.actual_filing_date else "",
                p.notes or "",
            ]
        )

    # Return as streaming response

    output.seek(0)

    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=rd_projects.csv"},
    )


@router.get("/export/tracks", summary="导出研究项 CSV")
async def export_tracks_csv(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:track:export")),
    project_id: UUID = Query(..., description="项目ID"),
    db: AsyncSession = Depends(get_db),
) -> StreamingResponse:
    """导出指定项目的研究项为 CSV 文件"""

    from sqlalchemy import select

    from app.modules.research.models import RdResearchTrack

    result = await db.execute(
        select(RdResearchTrack).where(
            RdResearchTrack.project_id == project_id,
            ~RdResearchTrack.is_deleted,
        )
    )

    tracks = result.scalars().all()

    # Create CSV

    output = io.StringIO()

    writer = csv.writer(output)

    # Header

    writer.writerow(
        [
            "研究项名称",
            "类型",
            "状态",
            "优先级",
            "负责人",
            "当前结论",
            "结论版本",
            "置信度",
            "创建时间",
        ]
    )

    # Data rows

    for t in tracks:
        writer.writerow(
            [
                t.name,
                t.type,
                t.status,
                t.priority,
                t.owner_id or "",
                t.current_conclusion or "",
                t.conclusion_version or 0,
                t.conclusion_confidence or "",
                t.created_at.strftime("%Y-%m-%d %H:%M") if t.created_at else "",
            ]
        )

    # Return as streaming response

    output.seek(0)

    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=rd_tracks.csv"},
    )


@router.get("/export/experiment-logs", summary="导出实验记录 CSV")
async def export_experiment_logs_csv(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:experiment-log:export")),
    project_id: UUID = Query(..., description="项目ID"),
    db: AsyncSession = Depends(get_db),
) -> StreamingResponse:
    """导出指定项目的实验记录为 CSV 文件"""

    from sqlalchemy import select

    from app.modules.research.models import RdExperimentLog

    result = await db.execute(
        select(RdExperimentLog).where(
            RdExperimentLog.project_id == project_id,
            ~RdExperimentLog.is_deleted,
        )
    )

    logs = result.scalars().all()

    # Create CSV

    output = io.StringIO()

    writer = csv.writer(output)

    # Header

    writer.writerow(
        [
            "实验标题",
            "实验类型",
            "实验日期",
            "操作人",
            "状态",
            "实验目的",
            "实验步骤",
            "实验现象",
            "实验结论",
            "备注",
        ]
    )

    # Data rows

    for log in logs:
        writer.writerow(
            [
                log.title,
                log.experiment_type,
                log.experiment_date.strftime("%Y-%m-%d") if log.experiment_date else "",
                log.operator or "",
                log.status,
                log.objective or "",
                log.procedure or "",
                log.observations or "",
                log.conclusion or "",
                log.notes or "",
            ]
        )

    # Return as streaming response

    output.seek(0)

    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=rd_experiment_logs.csv"},
    )


# ===== 统计报表 API =====


@router.get("/stats/overview", summary="研发概览统计")
async def get_stats_overview(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:project:read")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[StatsOverviewResponse]:
    """获取研发模块概览统计数据"""

    from sqlalchemy import func, select

    from app.modules.research.models import (
        RdExperimentLog,
        RdProject,
        RdResearchTrack,
        RdStageDeliverable,
    )

    # 项目统计

    total_projects = await db.execute(select(func.count(RdProject.id)).where(~RdProject.is_deleted))

    total_projects = total_projects.scalar() or 0  # type: ignore[assignment]

    # 按阶段统计

    stage_stats = await db.execute(
        select(RdProject.current_stage, func.count(RdProject.id))
        .where(~RdProject.is_deleted)
        .group_by(RdProject.current_stage)
    )

    stage_distribution = {stage or "unknown": count for stage, count in stage_stats.all()}

    # 按状态统计

    status_stats = await db.execute(
        select(RdProject.status, func.count(RdProject.id)).where(~RdProject.is_deleted).group_by(RdProject.status)
    )

    status_distribution = {status or "unknown": count for status, count in status_stats.all()}

    # 研究项统计 (只统计未删除项目中的研究项)

    from app.modules.research.models import RdProject

    total_tracks = await db.execute(
        select(func.count(RdResearchTrack.id))
        .where(~RdResearchTrack.is_deleted)
        .where(RdResearchTrack.project_id.in_(select(RdProject.id).where(~RdProject.is_deleted)))
    )

    total_tracks = total_tracks.scalar() or 0  # type: ignore[assignment]

    # 按类型统计研究项 (只统计未删除项目中的研究项)

    track_type_stats = await db.execute(
        select(RdResearchTrack.type, func.count(RdResearchTrack.id))
        .where(~RdResearchTrack.is_deleted)
        .where(RdResearchTrack.project_id.in_(select(RdProject.id).where(~RdProject.is_deleted)))
        .group_by(RdResearchTrack.type)
    )

    track_type_distribution = {t or "unknown": c for t, c in track_type_stats.all()}

    # 实验记录统计

    total_experiments = await db.execute(select(func.count(RdExperimentLog.id)).where(~RdExperimentLog.is_deleted))

    total_experiments = total_experiments.scalar() or 0  # type: ignore[assignment]

    # 交付物统计

    total_deliverables = await db.execute(
        select(func.count(RdStageDeliverable.id)).where(~RdStageDeliverable.is_deleted)
    )

    total_deliverables = total_deliverables.scalar() or 0  # type: ignore[assignment]

    # 按状态统计交付物

    deliverable_status_stats = await db.execute(
        select(RdStageDeliverable.status, func.count(RdStageDeliverable.id))
        .where(~RdStageDeliverable.is_deleted)
        .group_by(RdStageDeliverable.status)
    )

    deliverable_status_distribution = {s or "unknown": c for s, c in deliverable_status_stats.all()}

    return DataResponse[StatsOverviewResponse](
        data={
            "projects": {
                "total": total_projects,
                "by_stage": stage_distribution,
                "by_status": status_distribution,
            },
            "tracks": {
                "total": total_tracks,
                "by_type": track_type_distribution,
            },
            "experiments": {
                "total": total_experiments,
            },
            "deliverables": {
                "total": total_deliverables,
                "by_status": deliverable_status_distribution,
            },
        }
    )


@router.get("/stats/project-progress", summary="项目进度统计")
async def get_project_progress(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:project:read")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[ProjectProgressItem]]:
    """获取各项目进度统计"""

    from sqlalchemy import select

    from app.modules.research.models import RdProject

    result = await db.execute(
        select(
            RdProject.id,
            RdProject.name,
            RdProject.current_stage,
            RdProject.status,
            RdProject.overall_progress,
            RdProject.start_date,
            RdProject.target_filing_date,
        ).where(~RdProject.is_deleted)
    )

    # Stage-to-progress mapping: each stage maps to a base progress percentage

    stage_progress_map = {
        "initiation": 8,
        "route_dev": 20,
        "optimization": 40,
        "pilot": 60,
        "validation": 80,
        "filing": 95,
    }

    projects = []

    for row in result.all():
        # Calculate progress from current_stage if overall_progress is not set

        progress = row.overall_progress

        if not progress and row.current_stage:
            progress = stage_progress_map.get(row.current_stage, 0)

        elif not progress:
            progress = 0

        projects.append(
            {
                "id": str(row.id),
                "name": row.name,
                "current_stage": row.current_stage,
                "status": row.status,
                "progress": progress,
                "start_date": row.start_date.isoformat() if row.start_date else None,
                "target_filing_date": row.target_filing_date.isoformat() if row.target_filing_date else None,
            }
        )

    return DataResponse[list[ProjectProgressItem]](data=projects)


# ===== 交付物模板 API =====


@router.get("/deliverable-templates", summary="获取交付物模板列表")
async def get_deliverable_templates(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:deliverable-template:read")),
    stage: str | None = Query(None, description="阶段"),
    deliverable_type: str | None = Query(None, description="交付物类型"),
    is_active: bool | None = Query(None, description="是否启用"),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[RdDeliverableTemplateResponse]]:
    templates = await service.get_deliverable_templates(db, stage, deliverable_type, is_active)

    return DataResponse[list[RdDeliverableTemplateResponse]](
        data=[RdDeliverableTemplateResponse.model_validate(t.__dict__) for t in templates]
    )


@router.post("/deliverable-templates", summary="创建交付物模板")
async def create_deliverable_template(
    data: RdDeliverableTemplateCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:deliverable-template:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[RdDeliverableTemplateResponse]:
    user_id = current_user.id

    template = await service.create_deliverable_template(db, data, user_id)

    await db.commit()

    return DataResponse[RdDeliverableTemplateResponse](
        data=RdDeliverableTemplateResponse.model_validate(template.__dict__),
        message="创建成功",
    )


@router.put("/deliverable-templates/{template_id}", summary="更新交付物模板")
async def update_deliverable_template(
    template_id: UUID,
    data: RdDeliverableTemplateUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:deliverable-template:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[RdDeliverableTemplateResponse]:
    user_id = current_user.id

    template = await service.update_deliverable_template(db, template_id, data, user_id)

    await db.commit()

    return DataResponse[RdDeliverableTemplateResponse](
        data=RdDeliverableTemplateResponse.model_validate(template.__dict__),
        message="更新成功",
    )


@router.delete("/deliverable-templates/{template_id}", summary="删除交付物模板")
async def delete_deliverable_template(
    template_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:deliverable-template:delete")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[None]:
    user_id = current_user.id

    await service.delete_deliverable_template(db, template_id, user_id)

    return DataResponse[None](message="删除成功")


# ===== 交付物模板 · 键控 docx 母本（反应安全评估报告，需求 #255 决策 13）=====


@router.get(
    "/deliverable-templates/safety-assessment/template",
    response_model=DataResponse[SaTemplateFileInfo],
    summary="获取反应安全评估报告母本（无母本时自动播种内置母本）",
)
async def get_safety_assessment_template(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:deliverable-template:read")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[SaTemplateFileInfo]:
    from app.modules.research.safety_assessment.service import report as sa_report_service

    template = await sa_report_service.ensure_template(db)
    await db.commit()
    return DataResponse[SaTemplateFileInfo](data=SaTemplateFileInfo.model_validate(template))


@router.post(
    "/deliverable-templates/{template_id}/file",
    response_model=DataResponse[SaTemplateFileInfo],
    summary="上传/替换交付物模板母本文件（键控 .docx，必须包含全部占位符）",
)
async def upload_deliverable_template_file(
    template_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:deliverable-template:update")),
    file: UploadFile = File(..., description="键控母本 .docx"),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[SaTemplateFileInfo]:
    from app.modules.research.safety_assessment.service import report as sa_report_service

    data = await sa_report_service.replace_template_file(db, template_id, file, current_user.id)
    await db.commit()
    return DataResponse[SaTemplateFileInfo](data=data, message="母本已更新")


@router.get(
    "/deliverable-templates/{template_id}/file",
    summary="下载交付物模板母本文件",
)
async def download_deliverable_template_file(
    template_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:deliverable-template:read")),
    db: AsyncSession = Depends(get_db),
) -> Response:
    from app.modules.research.safety_assessment.service import report as sa_report_service

    template, content, content_type = await sa_report_service.load_template_file(db, template_id)
    download_name = template.file_name or "报告母本.docx"
    # 文件下载需要直接控制响应头，属规范允许绕过 response_model 的场景
    return Response(
        content=content,
        media_type=content_type,
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(download_name)}"},
    )


# ===== AI 报告生成 API =====

# AI 报告生成后台任务状态表（进程内）
_research_job_store = JobStore()


@router.post(
    "/generate-report",
    response_model=AsyncJobAcceptedResponse,
    summary="提交 AI 报告生成任务",
)
async def generate_report(
    data: RdReportGenerateRequest,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:report:create")),
) -> AsyncJobAcceptedResponse:
    """提交报告生成后台任务（多轮 LLM 调用 >5s）；轮询 GET /research/jobs/{job_id}。

    `result` 即原响应体：`{content, structure, data_sources}`。
    """
    project_id = data.project_id
    deliverable_type = data.deliverable_type
    template_id = data.template_id
    additional_context = data.additional_context

    async def _run(_job: str) -> dict[str, Any]:
        async with async_session_factory() as job_db:
            return await service.generate_report_with_ai(
                job_db,
                project_id,
                deliverable_type,
                template_id,
                additional_context,
            )

    job_id = start_job(_research_job_store, "research-report", _run)
    return AsyncJobAcceptedResponse(data=AsyncJobAccepted(job_id=job_id))


@router.get(
    "/jobs/{job_id}",
    response_model=ResearchReportJobStateApiResponse,
    summary="查询 AI 报告生成任务状态",
)
async def get_research_job_status(
    job_id: str,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("research:report:read")),
) -> ResearchReportJobStateApiResponse:
    state = get_job_state_or_404(_research_job_store, job_id)
    return ResearchReportJobStateApiResponse(data=ResearchReportJobState.model_validate(state.model_dump()))
