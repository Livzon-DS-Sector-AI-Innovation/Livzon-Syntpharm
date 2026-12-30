from fastapi import APIRouter

from app.core.config_api import router as platform_settings_router
from app.core.llm.api import router as llm_router
from app.modules.administration import router as administration_router
from app.modules.agent import router as agent_router
from app.modules.energy import router as energy_router
from app.modules.environment import router as environment_router
from app.modules.equipment import router as equipment_router
from app.modules.hr import router as hr_router
from app.modules.hr.ai_exam import router as ai_exam_router
from app.modules.procurement import router as procurement_router
from app.modules.production import router as production_router
from app.modules.production.master_data import master_data_router
from app.modules.production.plan.api import router as plan_router
from app.modules.production.product import output_router as product_output_router
from app.modules.production.product import product_router as workshop_product_router
from app.modules.production.product.sync_config_api import router as product_sync_config_router
from app.modules.production.sales_plan.api import router as sales_plan_router
from app.modules.quality import (
    capa_router,
    cpv_router,
    deviation_config_router,
    deviation_ledger_router,
    doc_check_router,
    fqc_router,
    instrument_router,
    ipqc_router,
    iqc_router,
    quality_reagent_router,
    quality_router,
    reagent_reminder_router,
    sampling_router,
    stability_router,
    static_data_router,
)
from app.modules.quality.ai.logs_api import router as ai_logs_router
from app.modules.quality.label_verification import router as label_verification_router
from app.modules.quality.qc_equipment.api import router as qc_equipment_router
from app.modules.quality.qc_report import router as qc_report_router
from app.modules.quality.qms.material_report_api import router as material_report_router
from app.modules.quality.sop_ai import router as sop_ai_router
from app.modules.registration import router as registration_router
from app.modules.registration.docx_translator import router as docx_translator_router
from app.modules.registration.dossier_writer import router as dossier_writer_router
from app.modules.registration.regulatory_tracker import (
    router as regulatory_tracker_router,
)
from app.modules.research import router as research_router
from app.modules.safety import router as safety_router
from app.modules.warehouse import router as warehouse_router
from app.platform.audit.access_api import router as access_events_router
from app.platform.audit.api import router as audit_router
from app.platform.identity.api import (
    auth_router,
    dept_router,
    feishu_callback_router,
    feishu_config_router,
    login_log_router,
    personnel_router,
    sync_router,
    user_router,
)
from app.platform.permission.api import router as permission_router
from app.platform.system import router as system_router
from app.platform.system.menu_api import router as system_menu_router
from app.platform.system.ops_api import router as system_ops_router
from app.platform.workbench.api import router as workbench_router
from app.shared.module_registry import BUSINESS_MODULES
from app.shared.module_settings.router_factory import create_module_settings_router

api_router = APIRouter()

api_router.include_router(user_router, prefix="/identity", tags=["用户信息"])
api_router.include_router(dept_router, prefix="/identity", tags=["组织架构"])
api_router.include_router(personnel_router, prefix="/identity", tags=["人员名单"])
api_router.include_router(auth_router, prefix="/identity", tags=["认证"])
api_router.include_router(sync_router, prefix="/identity", tags=["飞书同步"])
api_router.include_router(feishu_config_router, prefix="/identity", tags=["Livzon 飞书配置"])
api_router.include_router(feishu_callback_router, prefix="/identity", tags=["飞书回调"])
api_router.include_router(login_log_router, prefix="/identity", tags=["登录记录"])
api_router.include_router(system_router, prefix="/system", tags=["系统"])
api_router.include_router(system_ops_router, prefix="/system", tags=["系统运维"])
api_router.include_router(system_menu_router, prefix="/system", tags=["菜单管理"])
api_router.include_router(permission_router, prefix="/permission", tags=["权限管理"])
api_router.include_router(audit_router, prefix="/audit", tags=["操作记录"])
api_router.include_router(access_events_router, prefix="/audit", tags=["访问记录"])
api_router.include_router(workbench_router, prefix="/workbench", tags=["工作台"])
api_router.include_router(production_router, prefix="/production", tags=["生产管理"])
api_router.include_router(equipment_router, prefix="/equipment", tags=["设备管理"])
api_router.include_router(safety_router, prefix="/safety", tags=["安全管理"])
api_router.include_router(environment_router, prefix="/environment", tags=["环保管理"])
api_router.include_router(energy_router, prefix="/energy", tags=["能源管理"])
api_router.include_router(warehouse_router, prefix="/warehouse", tags=["仓储管理"])
api_router.include_router(procurement_router, prefix="/procurement", tags=["采购管理"])
api_router.include_router(
    administration_router,
    prefix="/administration",
    tags=["行政管理"],
)
api_router.include_router(hr_router, prefix="/hr", tags=["人事管理"])
api_router.include_router(ai_exam_router, prefix="/hr/ai-exam", tags=["AI 出题"])
api_router.include_router(research_router, prefix="/research", tags=["研发管理"])
api_router.include_router(
    registration_router,
    prefix="/registration",
    tags=["注册管理"],
)
# QMS routers
api_router.include_router(quality_router, prefix="/quality", tags=["质量管理"])
api_router.include_router(sampling_router, prefix="/quality", tags=["质量管理 - 取样"])
api_router.include_router(iqc_router, prefix="/quality", tags=["质量管理 - IQC"])
api_router.include_router(ipqc_router, prefix="/quality", tags=["质量管理 - IPQC"])
api_router.include_router(fqc_router, prefix="/quality", tags=["质量管理 - FQC"])
api_router.include_router(stability_router, prefix="/quality", tags=["质量管理 - 稳定性"])
# 偏差台账（原「偏差管理」的流程 / 自动化 / 报告入口已随改造下线）
api_router.include_router(deviation_ledger_router, prefix="/quality", tags=["质量管理 - 质量事项"])
api_router.include_router(deviation_config_router, prefix="/quality", tags=["质量管理 - 偏差配置"])
api_router.include_router(quality_reagent_router, prefix="/quality", tags=["质量管理 - 试剂"])
api_router.include_router(doc_check_router, prefix="/quality", tags=["质量管理 - 文件检查"])
api_router.include_router(static_data_router, prefix="/quality", tags=["质量管理 - 静态数据"])
api_router.include_router(reagent_reminder_router, prefix="/quality", tags=["质量管理 - 试剂提醒"])
api_router.include_router(instrument_router, prefix="/quality", tags=["质量管理 - 仪器校准"])
api_router.include_router(capa_router, prefix="/quality", tags=["质量管理 - CAPA"])
# CPV router
api_router.include_router(cpv_router, prefix="/quality", tags=["质量管理 - CPV"])
# 质量检验台账（检验管理 > 质量检验）
api_router.include_router(qc_report_router, prefix="/quality/qc-report", tags=["质量管理 - 质量检验"])
api_router.include_router(qc_equipment_router, prefix="/quality/qc-equipment", tags=["质量管理 - QC设备台账"])
api_router.include_router(sop_ai_router, prefix="/quality/sop-ai", tags=["SOP AI"])
api_router.include_router(ai_logs_router, prefix="/quality/ai", tags=["质量管理 - AI 交互日志"])
api_router.include_router(label_verification_router, prefix="/quality", tags=["质量管理 - 标签复核"])
api_router.include_router(material_report_router, tags=["质量管理 - 原料报告单"])
api_router.include_router(
    master_data_router,
    prefix="/production",
    tags=["生产管理 - 计划主数据"],
)

api_router.include_router(
    plan_router,
    prefix="/production",
    tags=["生产管理 - 生产计划"],
)
api_router.include_router(
    sales_plan_router,
    prefix="/production",
    tags=["生产管理 - 销售计划"],
)
api_router.include_router(
    workshop_product_router,
    prefix="/production",
    tags=["生产管理 - 产品定义"],
)
api_router.include_router(
    product_output_router,
    prefix="/production",
    tags=["生产管理 - 产量记录"],
)
api_router.include_router(
    product_sync_config_router,
    prefix="/production",
    tags=["生产管理 - 同步配置"],
)
api_router.include_router(regulatory_tracker_router, prefix="/registration", tags=["法规追踪"])
api_router.include_router(
    dossier_writer_router,
    prefix="/registration/dossier-writer",
    tags=["申报资料撰写"],
)
api_router.include_router(
    docx_translator_router,
    prefix="/registration/docx-translator",
    tags=["文档翻译"],
)

api_router.include_router(agent_router, prefix="/agent", tags=["智能体"])
api_router.include_router(llm_router, tags=["LLM配置"])
api_router.include_router(platform_settings_router, tags=["平台配置"])

# 全部 13 个业务模块统一挂载 `/api/v1/{module}/settings*`（机制共享、数据归属各自 schema）
for _biz_module in BUSINESS_MODULES:
    api_router.include_router(
        create_module_settings_router(_biz_module.code),
        prefix=f"/{_biz_module.code}",
    )
