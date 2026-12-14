"""CPV schemas."""

from app.modules.quality.cpv.schemas.cpv_batch import (
    CpvBatchResponse,
    CpvBatchWideResponse,
    DataType,
)
from app.modules.quality.cpv.schemas.cpv_import import (
    CpvImportColumn,
    CpvImportConfirmRequest,
    CpvImportErrorRow,
    CpvImportPreviewRequest,
    CpvImportPreviewResponse,
    CpvImportTaskResponse,
    ImportMode,
    ImportStatus,
)
from app.modules.quality.cpv.schemas.cpv_overview import (
    CpvOverview,
    CpvOverviewApiResponse,
    CpvOverviewCpp,
    CpvOverviewCppRow,
    CpvOverviewCqa,
    CpvOverviewCqaRow,
)
from app.modules.quality.cpv.schemas.cpv_parameter import (
    CpvParameterCreate,
    CpvParameterResponse,
    CpvParameterUpdate,
    ParameterType,
)
from app.modules.quality.cpv.schemas.cpv_product import (
    CpvProductAttachStandard,
    CpvProductCreate,
    CpvProductListApiResponse,
    CpvProductListResponse,
    CpvProductResponse,
    CpvProductUpdate,
    CpvStandardCqaInput,
    ProductStatus,
)
from app.modules.quality.cpv.schemas.cpv_statistics import (
    CpvStatisticsRequest,
    CpvStatisticsResponse,
    CpvTrendItem,
    CpvTrendResponse,
)

__all__ = [
    # CPV Overview
    "CpvOverview",
    "CpvOverviewApiResponse",
    "CpvOverviewCqa",
    "CpvOverviewCqaRow",
    "CpvOverviewCpp",
    "CpvOverviewCppRow",
    # CPV Product
    "ProductStatus",
    "CpvProductAttachStandard",
    "CpvStandardCqaInput",
    "CpvProductCreate",
    "CpvProductUpdate",
    "CpvProductResponse",
    "CpvProductListResponse",
    "CpvProductListApiResponse",
    # CPV Parameter
    "ParameterType",
    "CpvParameterCreate",
    "CpvParameterUpdate",
    "CpvParameterResponse",
    # CPV Batch
    "DataType",
    "CpvBatchResponse",
    "CpvBatchWideResponse",
    # CPV Import
    "ImportMode",
    "ImportStatus",
    "CpvImportColumn",
    "CpvImportErrorRow",
    "CpvImportPreviewRequest",
    "CpvImportPreviewResponse",
    "CpvImportConfirmRequest",
    "CpvImportTaskResponse",
    # CPV Statistics
    "CpvStatisticsRequest",
    "CpvStatisticsResponse",
    "CpvTrendItem",
    "CpvTrendResponse",
]
