"""CPV service exports."""

from app.modules.quality.cpv.service.cpv_batch import (
    get_batches,
    get_batches_wide,
)
from app.modules.quality.cpv.service.cpv_cqa import (
    analyze as analyze_cqa,
)
from app.modules.quality.cpv.service.cpv_cqa import (
    list_chips as list_cqa_chips,
)
from app.modules.quality.cpv.service.cpv_cqa_ai import generate_analysis as generate_cqa_analysis
from app.modules.quality.cpv.service.cpv_cqa_export import export_cqa_xlsx
from app.modules.quality.cpv.service.cpv_export import export_wide_xlsx
from app.modules.quality.cpv.service.cpv_import import (
    confirm_import,
    get_import_task_by_id,
    get_import_tasks,
    preview_import,
)
from app.modules.quality.cpv.service.cpv_overview import build_overview as build_cpv_overview
from app.modules.quality.cpv.service.cpv_parameter import (
    create_parameter,
    delete_parameter,
    get_parameter_by_id,
    get_parameters,
    update_parameter,
)
from app.modules.quality.cpv.service.cpv_product import (
    create_product,
    delete_product,
    get_product_by_id,
    get_products,
    get_products_with_stats,
    update_product,
)
from app.modules.quality.cpv.service.cpv_statistics import (
    get_statistics,
    get_trend_data,
)

__all__ = [
    # CPV Products
    "create_product",
    "get_product_by_id",
    "get_products",
    "get_products_with_stats",
    "update_product",
    "delete_product",
    # CPV Parameters
    "create_parameter",
    "get_parameter_by_id",
    "get_parameters",
    "update_parameter",
    "delete_parameter",
    # CPV Batches
    "get_batches",
    "get_batches_wide",
    # CPV Statistics
    "get_statistics",
    "get_trend_data",
    # CPV Import
    "preview_import",
    "confirm_import",
    "get_import_tasks",
    "get_import_task_by_id",
    # CPV CQA
    "list_cqa_chips",
    "analyze_cqa",
    # CPV Export
    "export_wide_xlsx",
    "export_cqa_xlsx",
    # CPV CQA AI
    "generate_cqa_analysis",
    # CPV 详情页速览
    "build_cpv_overview",
]
