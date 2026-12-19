"""CPV Products API routes."""

import logging
import uuid
from datetime import date
from urllib.parse import quote

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import PermissionContext, RequiredUser, require_permission
from app.core.response import build_response, paginated_response
from app.modules.quality.cpv import service
from app.modules.quality.cpv.schemas import (
    CpvBatchResponse,
    CpvBatchWideResponse,
    CpvOverviewApiResponse,
    CpvParameterCreate,
    CpvParameterResponse,
    CpvParameterUpdate,
    CpvProductAttachStandard,
    CpvProductCreate,
    CpvProductListApiResponse,
    CpvProductResponse,
    CpvProductUpdate,
    CpvStatisticsResponse,
    CpvTrendResponse,
)
from app.shared.schemas import ApiResponse, DataResponse, MessageApiResponse

logger = logging.getLogger(__name__)

router = APIRouter()


# ==================== 产品管理 ====================


@router.post("/products", summary="创建产品", response_model=DataResponse[CpvProductResponse])
async def create_product(
    current_user: RequiredUser,
    data: CpvProductCreate,
    ctx: PermissionContext = Depends(require_permission("quality:cpv:create")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    """创建CPV产品"""

    product = await service.create_product(db, data)

    return build_response(data=CpvProductResponse.model_validate(product))


@router.post(
    "/products/{product_id}/standards",
    summary="给已有品种关联质量标准",
    response_model=DataResponse[CpvProductResponse],
)
async def attach_standard(
    current_user: RequiredUser,
    product_id: uuid.UUID,
    data: CpvProductAttachStandard,
    ctx: PermissionContext = Depends(require_permission("quality:cpv:update")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    """新建品种时只绑一个标准；其余标准在品种建好后从这里追加，各自一套 CQA。"""
    product = await service.cpv_product.attach_standard(
        db,
        product_id,
        data.standard_id,
        data.cqa_item_ids,
        current_user.id,
        data.qc_product_id,
    )
    detail = await service.cpv_product.get_product_by_id(db, product.id)
    return build_response(detail)


@router.get("/products", summary="获取产品列表", response_model=CpvProductListApiResponse)
async def get_products(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:cpv:read")),
    keyword: str | None = Query(None, description="关键词搜索"),
    status: str | None = Query(None, description="状态筛选"),
    page: int = Query(1, ge=1, description="页码"),
    page_size: int = Query(20, ge=1, le=200, description="每页数量"),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    """获取CPV产品列表（带统计摘要）"""

    result, total = await service.get_products_with_stats(db, keyword, status, page, page_size)

    return paginated_response(data=result, page=page, page_size=page_size, total=total)


@router.get("/products/{product_id}", summary="获取产品详情", response_model=DataResponse[CpvProductResponse])
async def get_product(
    current_user: RequiredUser,
    product_id: uuid.UUID,
    ctx: PermissionContext = Depends(require_permission("quality:cpv:read")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    """获取CPV产品详情"""

    product = await service.get_product_by_id(db, product_id)

    return build_response(data=CpvProductResponse.model_validate(product))


@router.get(
    "/products/{product_id}/overview",
    summary="品种详情速览（CQA 能力 + CPP 参数监控）",
    response_model=CpvOverviewApiResponse,
)
async def get_product_overview(
    current_user: RequiredUser,
    product_id: uuid.UUID,
    ctx: PermissionContext = Depends(require_permission("quality:cpv:read")),
    db: AsyncSession = Depends(get_db),
) -> CpvOverviewApiResponse:
    """详情页双卡速览：考察项最差 Cpk 与定性符合率、参数最近值与超限统计。"""
    data = await service.build_cpv_overview(db, product_id)
    return CpvOverviewApiResponse(data=data)


@router.put("/products/{product_id}", summary="更新产品", response_model=DataResponse[CpvProductResponse])
async def update_product(
    current_user: RequiredUser,
    product_id: uuid.UUID,
    data: CpvProductUpdate,
    ctx: PermissionContext = Depends(require_permission("quality:cpv:update")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    """更新CPV产品"""

    product = await service.update_product(db, product_id, data)

    return build_response(data=CpvProductResponse.model_validate(product))


@router.delete("/products/{product_id}", summary="删除产品", response_model=MessageApiResponse)
async def delete_product(
    current_user: RequiredUser,
    product_id: uuid.UUID,
    ctx: PermissionContext = Depends(require_permission("quality:cpv:delete")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    """删除CPV产品（软删除）"""

    await service.delete_product(db, product_id, current_user.id)

    return build_response(message="删除成功")


# ==================== 参数配置 ====================


@router.get(
    "/products/{product_id}/parameters",
    summary="获取参数列表",
    response_model=DataResponse[list[CpvParameterResponse]],
)
async def get_parameters(
    current_user: RequiredUser,
    product_id: uuid.UUID,
    ctx: PermissionContext = Depends(require_permission("quality:cpv:read")),
    type: str | None = Query(None, description="参数类型: CPP/CQA"),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    """获取产品参数列表"""

    parameters = await service.get_parameters(db, product_id, type)

    return build_response(data=[CpvParameterResponse.model_validate(p) for p in parameters])


@router.post(
    "/products/{product_id}/parameters",
    summary="新增参数",
    response_model=DataResponse[CpvParameterResponse],
)
async def create_parameter(
    current_user: RequiredUser,
    product_id: uuid.UUID,
    data: CpvParameterCreate,
    ctx: PermissionContext = Depends(require_permission("quality:cpv:create")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    """新增产品参数"""

    parameter = await service.create_parameter(db, product_id, data)

    return build_response(data=CpvParameterResponse.model_validate(parameter))


@router.put(
    "/parameters/{parameter_id}",
    summary="更新参数",
    response_model=DataResponse[CpvParameterResponse],
)
async def update_parameter(
    current_user: RequiredUser,
    parameter_id: uuid.UUID,
    data: CpvParameterUpdate,
    ctx: PermissionContext = Depends(require_permission("quality:cpv:update")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    """更新参数"""

    parameter = await service.update_parameter(db, parameter_id, data)

    return build_response(data=CpvParameterResponse.model_validate(parameter))


@router.delete("/parameters/{parameter_id}", summary="删除参数", response_model=MessageApiResponse)
async def delete_parameter(
    current_user: RequiredUser,
    parameter_id: uuid.UUID,
    ctx: PermissionContext = Depends(require_permission("quality:cpv:delete")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    """删除参数（软删除）"""

    await service.delete_parameter(db, parameter_id)

    return build_response(message="删除成功")


# ==================== 批次数据 ====================


@router.get(
    "/products/{product_id}/batches",
    summary="获取批次列表",
    response_model=DataResponse[list[CpvBatchResponse]],
)
async def get_batches(
    current_user: RequiredUser,
    product_id: uuid.UUID,
    ctx: PermissionContext = Depends(require_permission("quality:cpv:read")),
    data_type: str | None = Query(None, description="数据类型: CPP/CQA"),
    batch_no: str | None = Query(None, description="批号"),
    start_date: date | None = Query(None, description="开始日期"),
    end_date: date | None = Query(None, description="结束日期"),
    page: int = Query(1, ge=1, description="页码"),
    page_size: int = Query(20, ge=1, le=200, description="每页数量"),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    """获取批次列表"""

    batches, total = await service.get_batches(
        db, product_id, data_type, batch_no, start_date, end_date, page, page_size
    )

    return paginated_response(
        data=[CpvBatchResponse.model_validate(b) for b in batches],
        page=page,
        page_size=page_size,
        total=total,
    )


@router.get(
    "/products/{product_id}/cpp",
    summary="获取CPP批次数据（宽表）",
    response_model=DataResponse[list[CpvBatchWideResponse]],
)
async def get_cpp_batches(
    current_user: RequiredUser,
    product_id: uuid.UUID,
    ctx: PermissionContext = Depends(require_permission("quality:cpv:read")),
    batch_no: str | None = Query(None, description="批号"),
    start_date: date | None = Query(None, description="开始日期"),
    end_date: date | None = Query(None, description="结束日期"),
    page: int = Query(1, ge=1, description="页码"),
    page_size: int = Query(20, ge=1, le=2000, description="每页数量（宽表取全量时传 2000）"),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    """获取CPP批次数据（宽表格式）"""

    batches, total = await service.get_batches_wide(
        db, product_id, "CPP", batch_no, start_date, end_date, page, page_size
    )

    return paginated_response(
        data=[b.model_dump() for b in batches],
        page=page,
        page_size=page_size,
        total=total,
    )


@router.get(
    "/products/{product_id}/cqa",
    summary="获取CQA批次数据（宽表）",
    response_model=DataResponse[list[CpvBatchWideResponse]],
)
async def get_cqa_batches(
    current_user: RequiredUser,
    product_id: uuid.UUID,
    ctx: PermissionContext = Depends(require_permission("quality:cpv:read")),
    batch_no: str | None = Query(None, description="批号"),
    start_date: date | None = Query(None, description="开始日期"),
    end_date: date | None = Query(None, description="结束日期"),
    page: int = Query(1, ge=1, description="页码"),
    page_size: int = Query(20, ge=1, le=2000, description="每页数量（宽表取全量时传 2000）"),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    """获取CQA批次数据（宽表格式）"""

    batches, total = await service.get_batches_wide(
        db, product_id, "CQA", batch_no, start_date, end_date, page, page_size
    )

    return paginated_response(
        data=[b.model_dump() for b in batches],
        page=page,
        page_size=page_size,
        total=total,
    )


# ==================== 统计分析 ====================


@router.get(
    "/products/{product_id}/statistics",
    summary="获取统计数据",
    response_model=DataResponse[CpvStatisticsResponse],
)
async def get_statistics(
    current_user: RequiredUser,
    product_id: uuid.UUID,
    ctx: PermissionContext = Depends(require_permission("quality:cpv:read")),
    parameter_id: uuid.UUID = Query(..., description="参数ID"),
    batch_no: str | None = Query(None, description="批号"),
    start_date: date | None = Query(None, description="开始日期"),
    end_date: date | None = Query(None, description="结束日期"),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    """获取统计数据（批次总数、均值、标准差、CPK、异常数）"""

    stats = await service.get_statistics(db, product_id, parameter_id, batch_no, start_date, end_date)

    return build_response(data=stats.model_dump())


@router.get(
    "/products/{product_id}/trend",
    summary="获取趋势图数据",
    response_model=DataResponse[CpvTrendResponse],
)
async def get_trend(
    current_user: RequiredUser,
    product_id: uuid.UUID,
    ctx: PermissionContext = Depends(require_permission("quality:cpv:read")),
    parameter_id: uuid.UUID = Query(..., description="参数ID"),
    batch_no: str | None = Query(None, description="批号"),
    start_date: date | None = Query(None, description="开始日期"),
    end_date: date | None = Query(None, description="结束日期"),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    """获取趋势图数据"""

    trend = await service.get_trend_data(db, product_id, parameter_id, batch_no, start_date, end_date)

    return build_response(data=trend.model_dump())


@router.get("/products/{product_id}/export", summary="导出批次宽表 Excel")
async def export_batches(
    current_user: RequiredUser,
    product_id: uuid.UUID,
    ctx: PermissionContext = Depends(require_permission("quality:cpv:read")),
    data_type: str = Query("CPP", description="数据类型: CPP/CQA"),
    start_date: date | None = Query(None, description="生产日期起"),
    end_date: date | None = Query(None, description="生产日期止"),
    batch_from: str | None = Query(None, description="起始批号（含）"),
    batch_to: str | None = Query(None, description="结束批号（含）"),
    db: AsyncSession = Depends(get_db),
) -> Response:
    """导出真实入库的批次宽表，支持与页面一致的批号/日期筛选，超限单元格带底色。"""
    content, file_name = await service.export_wide_xlsx(
        db, product_id, data_type, start_date, end_date, batch_from, batch_to
    )
    return Response(
        content=content,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(file_name)}"},
    )
