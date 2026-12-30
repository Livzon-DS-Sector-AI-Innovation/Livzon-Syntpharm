"""权限代码注册表（唯一权威）。

所有权限码、内置角色、接口绑定的定义都集中在此。应用启动时由
`sync_registry`（见 service.py）把这些声明幂等地同步进 DB 的只读镜像表。

规则（对照《权限体系设计对比报告》第六节）：
- 权限码一经发布不可删除、不可复用；下线只能标记 deprecated（退役）。
- 每个受保护接口必须在此登记 api_bindings（方法 + 路由模板），未登记 → 403。
- 新增权限码请在此追加，不要直接改 DB。
"""

from dataclasses import dataclass

from app.platform.permission.constants import (
    ADMIN_ENTRY_ACTION,
    ADMIN_ENTRY_RESOURCE,
    ROLE_TYPE_DELEGATE,
    ROLE_TYPE_JOB,
    ROLE_TYPE_OWNER,
    ROLE_TYPE_SYSTEM,
    admin_entry_code,
)
from app.shared.module_registry import BUSINESS_MODULES

# 已下线模块：其内置角色随模块下线一起退役。
#
# 只登记「确认不再存在于 BUSINESS_MODULES 的模块」，启动同步会把它们的
# 内置角色及授权置为 disabled。不采用「注册表里没有就停用」的一刀切口径：
# 多分支并行时，别的分支新增的模块在本分支看不到，一刀切会把它们误停。
# 下线新模块时在这里追加编码，并配一条清理迁移。
#
# 2026-11-21：agent 从本集合移除。原判断基于「智能体模块已随 0035 下线」，
# 但 main 的 #224 已把 agent 重新作为 PPT 配音视频模块上线（注册进
# BUSINESS_MODULES，权限码 agent:ppt-video:*），继续退役会把新模块的权限码
# 与角色从权限目录里过滤掉，导致模块不可授权。
RETIRED_MODULE_CODES: frozenset[str] = frozenset()


# ── 动作集合 ──────────────────────────────────────────────────────

# 业务资源动作（固定集合，业务模块新增权限码必须从此取值）
BUSINESS_ACTIONS: tuple[str, ...] = (
    "read",
    "create",
    "update",
    "delete",
    "submit",
    "approve",
    "reject",
    "export",
    "import",
)

# 平台管理动作
PLATFORM_ACTIONS: tuple[str, ...] = ("read", "manage")


# ── 声明结构 ──────────────────────────────────────────────────────


@dataclass(frozen=True)
class PermissionDef:
    code: str
    name: str
    module: str
    resource: str
    action: str
    description: str = ""


@dataclass(frozen=True)
class RoleDef:
    code: str
    name: str
    category: str
    module_code: str | None
    description: str
    is_superuser: bool = False
    role_type: str = ROLE_TYPE_JOB


@dataclass(frozen=True)
class ApiBindingDef:
    permission_code: str
    method: str
    route_template: str
    scope_required: bool = False


# ── 平台权限码 ────────────────────────────────────────────────────

PLATFORM_PERMISSIONS: tuple[PermissionDef, ...] = (
    PermissionDef("platform:user:read", "查看用户", "platform", "user", "read"),
    PermissionDef("platform:user:manage", "管理用户", "platform", "user", "manage"),
    PermissionDef("platform:role:read", "查看角色", "platform", "role", "read"),
    PermissionDef("platform:role:manage", "管理角色", "platform", "role", "manage"),
    PermissionDef("platform:permission:read", "查看权限目录", "platform", "permission", "read"),
    PermissionDef("platform:grant:read", "查看授权", "platform", "grant", "read"),
    PermissionDef("platform:grant:manage", "管理授权", "platform", "grant", "manage"),
    PermissionDef("platform:config:read", "查看平台配置", "platform", "config", "read"),
    PermissionDef("platform:config:manage", "管理平台配置", "platform", "config", "manage"),
    PermissionDef("platform:audit:read", "查看操作记录", "platform", "audit", "read"),
    PermissionDef("platform:api-binding:read", "查看接口绑定登记簿", "platform", "api-binding", "read"),
    PermissionDef("platform:ops:read", "查看系统运维", "platform", "ops", "read"),
    PermissionDef("platform:ops:manage", "系统运维操作", "platform", "ops", "manage"),
    PermissionDef("platform:llm-config:read", "查看模型配置", "platform", "llm-config", "read"),
    PermissionDef("platform:llm-config:manage", "管理模型配置", "platform", "llm-config", "manage"),
    PermissionDef("platform:module-setting:read", "查看模块配置", "platform", "module-setting", "read"),
    PermissionDef("platform:module-setting:manage", "管理模块配置", "platform", "module-setting", "manage"),
    # 选人下拉（`GET /identity/users/lookup`）不设权限码：只要求登录。
    # 它是业务模块表单与模块负责人授权页的基础能力，挂平台级码会逼负责人
    # 额外持有一枚与本职无关的平台权限（原 `platform:person:lookup` 于 0205 退役）。
)


# ── 管理界面展示用中文名（仅渲染用，不参与权限判定）──────────────

PLATFORM_DOMAIN_LABEL = "平台管理"

RESOURCE_LABELS: dict[str, str] = {
    "setting": "模块设置",
    # 每个业务模块各有一个 `<module>:module:read`（菜单可见性 + 页面准入），
    # 资源码统一为 "module"，这里叫「模块准入」，避免资源节点显示成重复的模块名或英文码
    "module": "模块准入",
    "user": "用户管理",
    "role": "角色管理",
    "permission": "权限目录",
    "grant": "授权管理",
    "config": "平台配置",
    "audit": "审计日志",
    "api-binding": "接口绑定",
    "ops": "系统运维",
    "hazard-category": "隐患类别字典",
    "llm-config": "模型配置",
    "module-setting": "模块配置",
    # ── research（研发管理）资源 ──
    "project": "研发项目",
    "track": "研究跟踪",
    "initiation": "立项",
    "route": "工艺路线",
    "experiment-log": "实验日志",
    "pilot-study": "中试研究",
    "pilot-workflow": "中试工作流",
    "process-validation": "工艺验证",
    "registration-filing": "注册申报",
    "deliverable-template": "交付物模板",
    "stage-deliverable": "阶段交付物",
    "optimization": "工艺优化",
    "ich": "ICH 分析",
    "literature": "文献分析",
    "report": "研发报告",
    # ── warehouse（仓储管理）资源 ──
    "raw-material": "原辅料库存",
    "packaging-material": "包材库存",
    "product": "成品库存",
    "feishu-config": "仓储飞书配置",
    "feishu-table": "仓储飞书数据表",
    "feishu-record": "仓储飞书记录",
    "feishu-ws": "仓储飞书 WS",
    "material-master": "物料档案",
    # ── procurement（采购管理）资源 ──
    "invoice": "采购发票",
    "supplier": "供应商清单",
    "invoice-record": "发票识别记录",
    "purchase-order": "采购订单",
    "purchase-request": "采购申请",
    "contract": "采购合同",
    # ── administration（行政管理）资源 ──
    "vehicle": "车辆信息",
    # ── energy（能耗管理）资源 ──
    "platform": "平台信息",
    "overview": "能耗总览",
    "sync": "数据同步",
    "job": "异步任务",
    "target": "单耗目标",
    "analysis": "AI 分析",
    "device": "设备配置",
    "data": "能耗数据",
    "collect": "采集管理",
    "alert-rule": "预警规则",
    "alert-record": "预警记录",
    "workshop": "车间管理",
    "monthly-record": "月度记录",
    # ── equipment（设备管理）资源 ──
    "equipment": "设备台账",
    "batch-import": "批量导入",
    "spare-part": "备件管理",
    "work-order": "维修工单",
    "calibration": "校准管理",
    "maintenance-plan": "维护计划",
    "inspection-template": "巡检模板",
    "failure-code": "故障代码",
    "personnel": "设备人员",
    "inspection": "巡检管理",
    "maintenance-config": "维护配置",
    "maintenance-staff": "维护人员",
    # ── registration（注册管理）资源 ──
    # 注：registration 与 research 共用 "project" 资源键（标签沿用上方「研发项目」，
    # 权限码本身靠模块前缀区分），此处不再重复定义以免字典键冲突。
    "drug": "药品申报",
    "certificate": "注册证书",
    "authorization-letter": "授权书",
    "reference-standard": "对照物质说明表",
    "reference-substance": "对照品说明表",
    "holiday": "节假日管理",
    "dossier": "申报资料",
    "regulatory-tracker": "法规追踪",
    "dashboard": "注册看板",
    "approval-record": "审批记录",
    "quality:ai-log": "AI交互日志",
    "quality:capa": "CAPA管理",
    "quality:cpv": "持续工艺确认(CPV)",
    "quality:deviation": "质量事项",
    "quality:doc-check": "文件检查",
    "quality:export": "数据导出",
    "quality:fqc": "FQC成品检验",
    "quality:instrument": "仪器校准",
    "quality:ipqc": "IPQC过程检验",
    "quality:iqc": "IQC来料检验",
    "quality:job": "任务管理",
    "quality:label-verification": "标签复核",
    "quality:material-report": "原料报告单",
    "quality:problem": "问题管理",
    "quality:qc-equipment": "QC设备台账",
    "quality:qc-report": "质量检验台账",
    "quality:reagent": "试剂管理",
    "quality:reagent-reminder": "试剂提醒",
    "quality:record": "校验记录",
    "quality:sampling": "取样管理",
    "quality:sop-ai": "SOP AI文件校验",
    "quality:stability": "稳定性试验",
    "quality:standard": "检验标准",
    "quality:static-data": "静态数据",
    "hr:ai-exam": "AI出题",
    "hr:annual-training-plans": "年度培训计划",
    "hr:candidates": "候选人管理",
    "hr:departments": "部门管理",
    "hr:departure-records": "离职记录",
    "hr:offboarding": "离职流程",
    "hr:employees": "员工管理",
    "hr:onboarding-evaluation": "上岗评估",
    "hr:onboarding-records": "入职记录",
    "hr:personnel": "员工档案",
    "hr:prejob-training-templates": "岗前培训模板",
    "hr:system-settings": "系统设置",
    "hr:training-evaluation": "培训评估",
    "hr:training-ledgers": "培训台账",
    "hr:training-notification": "培训通知",
    "hr:training-notifications": "培训通知",
    "hr:training-select-tasks": "培训选课",
    "hr:training-sessions": "培训课程",
    "hr:training-sign-in-sheet": "培训签到表",
    "hr:training-specialists": "培训专员",
    "hr:training-teams": "培训班组",
    "hr:turnover-analysis": "流失率分析",
    "hr:webhook": "飞书回调",
    "production:batch-sizes": "批量与日批上限",
    "production:batches": "生产批次",
    "production:customers": "客户档案",
    "production:materials": "批次物料",
    "production:plan-steps": "计划工序",
    "production:plans": "生产计划",
    "production:workshop-steps": "车间可用工序",
    "production:pressure-audit": "压差审核",
    "production:pressure-dashboard": "压差仪表盘",
    "production:pressure-data-master": "压差数据管理",
    "production:pressure-notifications": "压差通知",
    "production:pressure-ocr-tasks": "压差OCR任务",
    "production:pressure-point-mappings": "压差点位映射",
    "production:pressure-records": "压差记录",
    "production:product-catalog": "产品档案",
    "production:product-output": "产量记录",
    "production:product-sync-config": "同步配置",
    "production:products": "产品定义",
    "production:salespeople": "业务员",
    "production:sales-plans": "销售计划",
    "production:sales-lines": "销售计划明细",
    "production:sales-summaries": "销售计划汇总",
    "production:sales-deliveries": "销售计划交期",
    "production:sales-gaps": "销售缺口清单",
    "production:stock-snapshots": "结账库存快照",
    "production:sales-imports": "销售导入",
    "production:plan-analytics": "计划分析",
    "production:step-links": "工序链",
    "production:tasks": "生产任务",
    # ── safety（安全管理）资源 ──
    # 此前 safety 的资源中文名一条都没登记，权限树里 25 个资源节点一直显示英文资源码
    "safety:accident": "事故",
    "safety:ai-workflow-config": "AI 工作流配置",
    "safety:check": "安全检查",
    "safety:contractor": "承包商",
    "safety:daily-risk-report": "每日风险报告",
    "safety:ehs-change": "EHS 变更",
    "safety:equipment-facility-hazard": "设备设施危险源台账",
    "safety:feishu": "飞书事件订阅管理",
    "safety:hazard": "事故隐患",
    "safety:hazard-identification": "危害辨识",
    "safety:knowledge-article": "安全知识文章",
    "safety:knowledge-graph": "安全知识图谱",
    "safety:oh-hazard-monitor": "职业危害监测",
    "safety:oh-health-exam": "职业健康体检",
    "safety:regulation": "安全法规",
    "safety:regulation-revision": "法规修订",
    "safety:scheduled-task": "安全定时任务",
    "safety:special-operation-ledger": "特殊作业台账",
    "safety:special-operation-permit": "特殊作业许可",
    "safety:special-operation-personnel": "特殊作业人员",
    "safety:special-operation-report": "特殊作业报告",
    "safety:training": "安全培训",
    "safety:training-certificate": "培训证书",
    "safety:training-record": "培训记录",
    "safety:work-activity-hazard": "作业活动危险源台账",
}

# ── 业务模块访问权限码（菜单级：每个模块 1 个）─────────────────────
#
# 粒度刻意做粗：只控制「模块菜单是否可见 + 模块页面能否进入」。
# 具体接口/操作权限（`<module>:<resource>:<action>`）后续按需追加 ——
# 两层**正交**：菜单认这里的粗码，接口认细码，细化时无需改菜单配置。
#
# 模块清单一律取自 `BUSINESS_MODULES`（唯一权威），不手抄，避免与前端菜单漂移。
BUSINESS_MODULE_PERMISSIONS: tuple[PermissionDef, ...] = tuple(
    PermissionDef(
        code=f"{module.code}:module:read",
        name=f"访问{module.name}",
        module=module.code,
        resource="module",
        action="read",
        description="模块菜单可见性与页面准入（接口级权限后续追加）",
    )
    for module in BUSINESS_MODULES
)


# ── 模块管理入口码（委派式权限管理）──────────────────────────────────
# 每个业务模块一个 `{module}:admin:read`，是「进入本模块配置页 + 调用本模块
# 角色/授权接口」的入口。只装进「模块负责人」「模块管理员」两个内置角色，
# 岗位角色不可勾选（见 ADMIN_ENTRY_CODES 与 service/delegation.py 的硬校验）。
MODULE_ADMIN_PERMISSIONS: tuple[PermissionDef, ...] = tuple(
    PermissionDef(
        code=admin_entry_code(module.code),
        name=f"{module.name} - 模块管理入口",
        module=module.code,
        resource=ADMIN_ENTRY_RESOURCE,
        action=ADMIN_ENTRY_ACTION,
        description="进入本模块「模块配置」页并管理本模块岗位角色与授权（仅模块负责人/模块管理员内置角色持有）",
    )
    for module in BUSINESS_MODULES
)

# ── 模块设置权限码（每个业务模块自有设置表）────────────────────────
# 仅模块负责人 / 模块代表内置角色持有，岗位角色不可勾选。
MODULE_SETTING_PERMISSIONS: tuple[PermissionDef, ...] = tuple(
    perm
    for module in BUSINESS_MODULES
    for perm in (
        PermissionDef(
            code=f"{module.code}:setting:read",
            name=f"{module.name} - 查看模块设置",
            module=module.code,
            resource="setting",
            action="read",
            description="查看本模块运行时设置、功能模型选择与只读模型目录（仅模块负责人/模块代表内置角色持有）",
        ),
        PermissionDef(
            code=f"{module.code}:setting:update",
            name=f"{module.name} - 修改模块设置",
            module=module.code,
            resource="setting",
            action="update",
            description="修改本模块运行时设置、功能模型选择与飞书配置（仅模块负责人/模块代表内置角色持有）",
        ),
    )
)

# 管理入口与模块设置码集合：岗位角色不得包含其中任何一项
ADMIN_ENTRY_CODES: frozenset[str] = frozenset(p.code for p in (MODULE_ADMIN_PERMISSIONS + MODULE_SETTING_PERMISSIONS))


# ── 业务模块细粒度权限码：safety（安全管理）───────────────────
# safety 其余接口仍是模块级粗码（safety:module:read），细粒度拆分见后续跟进。

SAFETY_PERMISSIONS: tuple[PermissionDef, ...] = (
    # 事件订阅（长连接查询/重启，运维动作）
    PermissionDef(
        "safety:feishu:manage",
        "飞书事件订阅管理",
        "safety",
        "feishu",
        "manage",
        description="查询/重启飞书长连接（含状态变更的运维动作，不对只读者开放）",
    ),
    # accidents
    PermissionDef("safety:accident:read", "查看事故", "safety", "accident", "read"),
    PermissionDef(
        "safety:accident:manage",
        "管理事故（创建/修改/删除/审批）",
        "safety",
        "accident",
        "manage",
    ),
    # ai-workflow-configs
    PermissionDef("safety:ai-workflow-config:read", "查看AI 工作流配置", "safety", "ai-workflow-config", "read"),
    PermissionDef(
        "safety:ai-workflow-config:manage",
        "管理AI 工作流配置（创建/修改/删除/审批）",
        "safety",
        "ai-workflow-config",
        "manage",
    ),
    # checks
    PermissionDef("safety:check:read", "查看安全检查", "safety", "check", "read"),
    PermissionDef(
        "safety:check:manage",
        "管理安全检查（创建/修改/删除/审批）",
        "safety",
        "check",
        "manage",
    ),
    # contractors
    PermissionDef("safety:contractor:read", "查看承包商", "safety", "contractor", "read"),
    PermissionDef(
        "safety:contractor:manage",
        "管理承包商（创建/修改/删除/审批）",
        "safety",
        "contractor",
        "manage",
    ),
    # daily-risk-reports
    PermissionDef("safety:daily-risk-report:read", "查看每日风险报告", "safety", "daily-risk-report", "read"),
    PermissionDef(
        "safety:daily-risk-report:manage",
        "管理每日风险报告（创建/修改/删除/审批）",
        "safety",
        "daily-risk-report",
        "manage",
    ),
    # ehs-changes
    PermissionDef("safety:ehs-change:read", "查看EHS 变更", "safety", "ehs-change", "read"),
    PermissionDef(
        "safety:ehs-change:manage",
        "管理EHS 变更（创建/修改/删除/审批）",
        "safety",
        "ehs-change",
        "manage",
    ),
    # hazard-identifications
    PermissionDef("safety:hazard-identification:read", "查看危害辨识", "safety", "hazard-identification", "read"),
    PermissionDef(
        "safety:hazard-identification:manage",
        "管理危害辨识（创建/修改/删除/审批）",
        "safety",
        "hazard-identification",
        "manage",
    ),
    # hazards
    PermissionDef("safety:hazard:read", "查看事故隐患", "safety", "hazard", "read"),
    PermissionDef(
        "safety:hazard:manage",
        "管理事故隐患（创建/修改/删除/审批）",
        "safety",
        "hazard",
        "manage",
    ),
    # hazard-categories（隐患类别字典，全公司共享；仅模块管理员可维护）
    # 注意：与 safety:hazard:manage 分开。能登记隐患的人必须有 hazard:manage，
    # 若复用该码，则所有能登记隐患的普通用户都能改全公司共享的类别字典。
    PermissionDef(
        "safety:hazard-category:manage",
        "管理隐患类别字典（新增/改名/删除）",
        "safety",
        "hazard-category",
        "manage",
    ),
    # knowledge-articles
    PermissionDef("safety:knowledge-article:read", "查看安全知识文章", "safety", "knowledge-article", "read"),
    PermissionDef(
        "safety:knowledge-article:manage",
        "管理安全知识文章（创建/修改/删除/审批）",
        "safety",
        "knowledge-article",
        "manage",
    ),
    # knowledge-graph
    PermissionDef("safety:knowledge-graph:read", "查看安全知识图谱", "safety", "knowledge-graph", "read"),
    PermissionDef(
        "safety:knowledge-graph:manage",
        "管理安全知识图谱（创建/修改/删除/审批）",
        "safety",
        "knowledge-graph",
        "manage",
    ),
    # oh-hazard-monitors
    PermissionDef("safety:oh-hazard-monitor:read", "查看职业危害监测", "safety", "oh-hazard-monitor", "read"),
    PermissionDef(
        "safety:oh-hazard-monitor:manage",
        "管理职业危害监测（创建/修改/删除/审批）",
        "safety",
        "oh-hazard-monitor",
        "manage",
    ),
    # oh-health-exams
    PermissionDef("safety:oh-health-exam:read", "查看职业健康体检", "safety", "oh-health-exam", "read"),
    PermissionDef(
        "safety:oh-health-exam:manage",
        "管理职业健康体检（创建/修改/删除/审批）",
        "safety",
        "oh-health-exam",
        "manage",
    ),
    # regulations
    PermissionDef("safety:regulation:read", "查看安全法规", "safety", "regulation", "read"),
    PermissionDef(
        "safety:regulation:manage",
        "管理安全法规（创建/修改/删除/审批）",
        "safety",
        "regulation",
        "manage",
    ),
    # revisions
    PermissionDef("safety:regulation-revision:read", "查看法规修订", "safety", "regulation-revision", "read"),
    PermissionDef(
        "safety:regulation-revision:manage",
        "管理法规修订（创建/修改/删除/审批）",
        "safety",
        "regulation-revision",
        "manage",
    ),
    # scheduled-tasks
    PermissionDef("safety:scheduled-task:read", "查看安全定时任务", "safety", "scheduled-task", "read"),
    PermissionDef(
        "safety:scheduled-task:manage",
        "管理安全定时任务（创建/修改/删除/审批）",
        "safety",
        "scheduled-task",
        "manage",
    ),
    # special-operation-ledger
    PermissionDef(
        "safety:special-operation-ledger:read",
        "查看特殊作业台账",
        "safety",
        "special-operation-ledger",
        "read",
    ),
    PermissionDef(
        "safety:special-operation-ledger:manage",
        "管理特殊作业台账（创建/修改/删除/审批）",
        "safety",
        "special-operation-ledger",
        "manage",
    ),
    # special-operation-permits
    PermissionDef(
        "safety:special-operation-permit:read",
        "查看特殊作业许可",
        "safety",
        "special-operation-permit",
        "read",
    ),
    PermissionDef(
        "safety:special-operation-permit:manage",
        "管理特殊作业许可（创建/修改/删除/审批）",
        "safety",
        "special-operation-permit",
        "manage",
    ),
    # special-operation-personnel
    PermissionDef(
        "safety:special-operation-personnel:read",
        "查看特殊作业人员",
        "safety",
        "special-operation-personnel",
        "read",
    ),
    PermissionDef(
        "safety:special-operation-personnel:manage",
        "管理特殊作业人员（创建/修改/删除/审批）",
        "safety",
        "special-operation-personnel",
        "manage",
    ),
    # special-operation-reports
    PermissionDef(
        "safety:special-operation-report:read",
        "查看特殊作业报告",
        "safety",
        "special-operation-report",
        "read",
    ),
    PermissionDef(
        "safety:special-operation-report:manage",
        "管理特殊作业报告（创建/修改/删除/审批）",
        "safety",
        "special-operation-report",
        "manage",
    ),
    # trainings
    PermissionDef("safety:training:read", "查看安全培训", "safety", "training", "read"),
    PermissionDef(
        "safety:training:manage",
        "管理安全培训（创建/修改/删除/审批）",
        "safety",
        "training",
        "manage",
    ),
    # training-certificates
    PermissionDef("safety:training-certificate:read", "查看培训证书", "safety", "training-certificate", "read"),
    PermissionDef(
        "safety:training-certificate:manage",
        "管理培训证书（创建/修改/删除/审批）",
        "safety",
        "training-certificate",
        "manage",
    ),
    # training-records
    PermissionDef("safety:training-record:read", "查看培训记录", "safety", "training-record", "read"),
    PermissionDef(
        "safety:training-record:manage",
        "管理培训记录（创建/修改/删除/审批）",
        "safety",
        "training-record",
        "manage",
    ),
    # equipment-facility-hazards（设备设施危险源台账，安全风险矩阵）
    PermissionDef(
        "safety:equipment-facility-hazard:read",
        "查看设备设施危险源台账",
        "safety",
        "equipment-facility-hazard",
        "read",
    ),
    PermissionDef(
        "safety:equipment-facility-hazard:manage",
        "管理设备设施危险源台账（创建/修改/删除）",
        "safety",
        "equipment-facility-hazard",
        "manage",
    ),
    # work-activity-hazards（作业活动危险源台账，LEC）
    PermissionDef(
        "safety:work-activity-hazard:read",
        "查看作业活动危险源台账",
        "safety",
        "work-activity-hazard",
        "read",
    ),
    PermissionDef(
        "safety:work-activity-hazard:manage",
        "管理作业活动危险源台账（创建/修改/删除）",
        "safety",
        "work-activity-hazard",
        "manage",
    ),
)


# ── 业务模块细粒度权限码：research（研发管理）─────────────────

RESEARCH_PERMISSIONS: tuple[PermissionDef, ...] = (
    PermissionDef(
        "research:deliverable-template:create", "创建交付物模板", "research", "deliverable-template", "create"
    ),
    PermissionDef(
        "research:deliverable-template:delete", "删除交付物模板", "research", "deliverable-template", "delete"
    ),
    PermissionDef("research:deliverable-template:read", "查看交付物模板", "research", "deliverable-template", "read"),
    PermissionDef(
        "research:deliverable-template:update", "更新交付物模板", "research", "deliverable-template", "update"
    ),
    PermissionDef("research:experiment-log:create", "创建实验日志", "research", "experiment-log", "create"),
    PermissionDef("research:experiment-log:delete", "删除实验日志", "research", "experiment-log", "delete"),
    PermissionDef("research:experiment-log:export", "导出实验日志", "research", "experiment-log", "export"),
    PermissionDef("research:experiment-log:read", "查看实验日志", "research", "experiment-log", "read"),
    PermissionDef("research:experiment-log:update", "更新实验日志", "research", "experiment-log", "update"),
    PermissionDef("research:ich:create", "创建ICH 分析", "research", "ich", "create"),
    PermissionDef("research:ich:delete", "删除ICH 分析", "research", "ich", "delete"),
    PermissionDef("research:ich:read", "查看ICH 分析", "research", "ich", "read"),
    PermissionDef("research:initiation:create", "创建立项", "research", "initiation", "create"),
    PermissionDef("research:initiation:delete", "删除立项", "research", "initiation", "delete"),
    PermissionDef("research:initiation:read", "查看立项", "research", "initiation", "read"),
    PermissionDef("research:initiation:update", "更新立项", "research", "initiation", "update"),
    PermissionDef("research:literature:create", "创建文献分析", "research", "literature", "create"),
    PermissionDef("research:optimization:create", "创建工艺优化", "research", "optimization", "create"),
    PermissionDef("research:optimization:delete", "删除工艺优化", "research", "optimization", "delete"),
    PermissionDef("research:optimization:read", "查看工艺优化", "research", "optimization", "read"),
    PermissionDef("research:optimization:update", "更新工艺优化", "research", "optimization", "update"),
    PermissionDef("research:pilot-study:create", "创建中试研究", "research", "pilot-study", "create"),
    PermissionDef("research:pilot-study:delete", "删除中试研究", "research", "pilot-study", "delete"),
    PermissionDef("research:pilot-study:read", "查看中试研究", "research", "pilot-study", "read"),
    PermissionDef("research:pilot-study:update", "更新中试研究", "research", "pilot-study", "update"),
    PermissionDef("research:pilot-workflow:approve", "审批中试工作流", "research", "pilot-workflow", "approve"),
    PermissionDef("research:pilot-workflow:create", "创建中试工作流", "research", "pilot-workflow", "create"),
    PermissionDef("research:pilot-workflow:delete", "删除中试工作流", "research", "pilot-workflow", "delete"),
    PermissionDef("research:pilot-workflow:read", "查看中试工作流", "research", "pilot-workflow", "read"),
    PermissionDef("research:pilot-workflow:submit", "提交/流转中试工作流", "research", "pilot-workflow", "submit"),
    PermissionDef("research:process-validation:create", "创建工艺验证", "research", "process-validation", "create"),
    PermissionDef("research:process-validation:delete", "删除工艺验证", "research", "process-validation", "delete"),
    PermissionDef("research:process-validation:read", "查看工艺验证", "research", "process-validation", "read"),
    PermissionDef("research:process-validation:update", "更新工艺验证", "research", "process-validation", "update"),
    PermissionDef("research:project:create", "创建研发项目", "research", "project", "create"),
    PermissionDef("research:project:delete", "删除研发项目", "research", "project", "delete"),
    PermissionDef("research:project:export", "导出研发项目", "research", "project", "export"),
    PermissionDef("research:project:read", "查看研发项目", "research", "project", "read"),
    PermissionDef("research:project:submit", "提交/流转研发项目", "research", "project", "submit"),
    PermissionDef("research:project:update", "更新研发项目", "research", "project", "update"),
    PermissionDef("research:registration-filing:create", "创建注册申报", "research", "registration-filing", "create"),
    PermissionDef("research:registration-filing:delete", "删除注册申报", "research", "registration-filing", "delete"),
    PermissionDef("research:registration-filing:read", "查看注册申报", "research", "registration-filing", "read"),
    PermissionDef("research:registration-filing:update", "更新注册申报", "research", "registration-filing", "update"),
    PermissionDef("research:report:create", "创建研发报告", "research", "report", "create"),
    PermissionDef("research:report:delete", "删除研发报告", "research", "report", "delete"),
    PermissionDef("research:report:read", "查看研发报告", "research", "report", "read"),
    PermissionDef("research:report:update", "更新研发报告", "research", "report", "update"),
    PermissionDef("research:route:create", "创建工艺路线", "research", "route", "create"),
    PermissionDef("research:route:delete", "删除工艺路线", "research", "route", "delete"),
    PermissionDef("research:route:read", "查看工艺路线", "research", "route", "read"),
    PermissionDef("research:route:update", "更新工艺路线", "research", "route", "update"),
    # 反应安全评估（issue #255）：动作细分到「评估 / 导出 / 模板 / 法规清单」
    PermissionDef("research:safety-assessment:assess", "发起反应安全评估", "research", "safety-assessment", "assess"),
    PermissionDef("research:safety-assessment:create", "创建反应评估", "research", "safety-assessment", "create"),
    PermissionDef("research:safety-assessment:delete", "删除反应评估", "research", "safety-assessment", "delete"),
    PermissionDef("research:safety-assessment:export", "导出安全评估报告", "research", "safety-assessment", "export"),
    PermissionDef("research:safety-assessment:read", "查看反应安全评估", "research", "safety-assessment", "read"),
    # 已废弃：法规清单改用独立权限码 research:sa-regulatory-list:*（需求 #255 决策 10）。
    PermissionDef(
        "research:safety-assessment:regulatory",
        "维护法规清单（已废弃，改用法规清单权限）",
        "research",
        "safety-assessment",
        "regulatory",
    ),
    # 已废弃：报告母本并入交付物模板，改用 research:deliverable-template:*（需求 #255 决策 13）。
    # 权限码只保留定义、不再绑定任何接口，避免已下发授权的角色直接失效。
    PermissionDef(
        "research:safety-assessment:template",
        "维护评估报告模板（已废弃，改用交付物模板权限）",
        "research",
        "safety-assessment",
        "template",
    ),
    PermissionDef("research:safety-assessment:update", "更新反应评估", "research", "safety-assessment", "update"),
    # 法规清单（需求 #255 决策 10）：独立权限码。
    # 清单维护属于模块级配置，不应与「更新反应评估」绑定在一起。
    PermissionDef("research:sa-regulatory-list:read", "查看法规清单", "research", "sa-regulatory-list", "read"),
    PermissionDef(
        "research:sa-regulatory-list:create",
        "维护法规清单（导入/启停）",
        "research",
        "sa-regulatory-list",
        "create",
    ),
    PermissionDef("research:sa-regulatory-list:delete", "删除法规清单", "research", "sa-regulatory-list", "delete"),
    PermissionDef("research:stage-deliverable:create", "创建阶段交付物", "research", "stage-deliverable", "create"),
    PermissionDef("research:stage-deliverable:delete", "删除阶段交付物", "research", "stage-deliverable", "delete"),
    PermissionDef("research:stage-deliverable:read", "查看阶段交付物", "research", "stage-deliverable", "read"),
    PermissionDef("research:stage-deliverable:update", "更新阶段交付物", "research", "stage-deliverable", "update"),
    PermissionDef("research:track:create", "创建研究跟踪", "research", "track", "create"),
    PermissionDef("research:track:delete", "删除研究跟踪", "research", "track", "delete"),
    PermissionDef("research:track:export", "导出研究跟踪", "research", "track", "export"),
    PermissionDef("research:track:read", "查看研究跟踪", "research", "track", "read"),
    PermissionDef("research:track:update", "更新研究跟踪", "research", "track", "update"),
)


# ── 业务模块细粒度权限码：warehouse（仓储管理）─────────────────

WAREHOUSE_PERMISSIONS: tuple[PermissionDef, ...] = (
    PermissionDef("warehouse:raw-material:read", "查看原辅料库存", "warehouse", "raw-material", "read"),
    PermissionDef("warehouse:packaging-material:read", "查看包材库存", "warehouse", "packaging-material", "read"),
    PermissionDef("warehouse:product:read", "查看成品库存", "warehouse", "product", "read"),
    PermissionDef("warehouse:feishu-config:read", "查看仓储飞书配置", "warehouse", "feishu-config", "read"),
    PermissionDef("warehouse:feishu-config:update", "保存仓储飞书配置", "warehouse", "feishu-config", "update"),
    PermissionDef("warehouse:feishu-config:create", "测试仓储飞书连通性", "warehouse", "feishu-config", "create"),
    PermissionDef("warehouse:feishu-table:read", "查看仓储飞书数据表", "warehouse", "feishu-table", "read"),
    PermissionDef("warehouse:feishu-table:create", "刷新仓储飞书数据表目录", "warehouse", "feishu-table", "create"),
    PermissionDef("warehouse:feishu-table:update", "启用/停用仓储飞书数据表", "warehouse", "feishu-table", "update"),
    PermissionDef("warehouse:feishu-table:submit", "同步仓储飞书数据表快照", "warehouse", "feishu-table", "submit"),
    PermissionDef("warehouse:feishu-record:read", "查看仓储飞书记录快照", "warehouse", "feishu-record", "read"),
    PermissionDef("warehouse:feishu-ws:read", "查看仓储飞书 WS 状态", "warehouse", "feishu-ws", "read"),
    PermissionDef("warehouse:feishu-ws:submit", "重启仓储飞书 WS 长连接", "warehouse", "feishu-ws", "submit"),
    PermissionDef("warehouse:inbound:read", "查看原料入库台账", "warehouse", "inbound", "read"),
    PermissionDef("warehouse:inbound:create", "新增原料入库记录", "warehouse", "inbound", "create"),
    PermissionDef("warehouse:inbound:update", "修改原料入库记录", "warehouse", "inbound", "update"),
    PermissionDef("warehouse:inbound:submit", "触发飞书入库同步", "warehouse", "inbound", "submit"),
    PermissionDef("warehouse:tanker:read", "查看槽车溶剂台账", "warehouse", "tanker", "read"),
    PermissionDef("warehouse:tanker:update", "修改槽车入库记录", "warehouse", "tanker", "update"),
    PermissionDef("warehouse:tanker-rule:read", "查看槽车物料规则", "warehouse", "tanker-rule", "read"),
    PermissionDef("warehouse:tanker-rule:create", "新增槽车物料规则", "warehouse", "tanker-rule", "create"),
    PermissionDef("warehouse:tanker-rule:update", "修改槽车物料规则", "warehouse", "tanker-rule", "update"),
    PermissionDef("warehouse:tanker-rule:delete", "删除槽车物料规则", "warehouse", "tanker-rule", "delete"),
    PermissionDef("warehouse:material-master:read", "查看物料档案", "warehouse", "material-master", "read"),
    PermissionDef("warehouse:material-master:create", "新增物料档案", "warehouse", "material-master", "create"),
    PermissionDef("warehouse:material-master:update", "修改物料档案", "warehouse", "material-master", "update"),
    PermissionDef("warehouse:material-master:delete", "删除物料档案", "warehouse", "material-master", "delete"),
)

# ── 业务模块细粒度权限码：procurement（采购管理）─────────────────

PROCUREMENT_PERMISSIONS: tuple[PermissionDef, ...] = (
    PermissionDef("procurement:invoice:create", "识别采购发票", "procurement", "invoice", "create"),
    PermissionDef("procurement:supplier:read", "查看供应商清单", "procurement", "supplier", "read"),
    PermissionDef("procurement:supplier:create", "导入供应商清单", "procurement", "supplier", "create"),
    PermissionDef("procurement:invoice-record:read", "查看发票识别记录", "procurement", "invoice-record", "read"),
    PermissionDef("procurement:invoice-record:delete", "删除发票识别记录", "procurement", "invoice-record", "delete"),
    PermissionDef("procurement:purchase-order:read", "查看采购订单", "procurement", "purchase-order", "read"),
    PermissionDef("procurement:purchase-order:export", "导出采购订单", "procurement", "purchase-order", "export"),
    PermissionDef("procurement:purchase-request:read", "查看采购申请", "procurement", "purchase-request", "read"),
    PermissionDef("procurement:purchase-request:create", "创建采购申请", "procurement", "purchase-request", "create"),
    PermissionDef("procurement:purchase-request:update", "更新采购申请", "procurement", "purchase-request", "update"),
    PermissionDef(
        "procurement:purchase-request:submit", "提交/驳回采购申请", "procurement", "purchase-request", "submit"
    ),
    PermissionDef("procurement:purchase-request:approve", "审批采购申请", "procurement", "purchase-request", "approve"),
    PermissionDef("procurement:contract:read", "查看采购合同", "procurement", "contract", "read"),
    PermissionDef("procurement:contract:create", "生成采购合同", "procurement", "contract", "create"),
)

# ── 业务模块细粒度权限码：administration（行政管理）─────────────────
# 车辆管理功能已下线（models/service/路由均已删除），对应权限码与接口绑定同步移除；
# 恢复该功能时再按需补回，避免出现「权限码指向不存在端点」的陈旧登记。

ADMINISTRATION_PERMISSIONS: tuple[PermissionDef, ...] = ()

# ── 业务模块细粒度权限码：energy（能耗管理）─────────────────

ENERGY_PERMISSIONS: tuple[PermissionDef, ...] = (
    # platform（平台信息）
    PermissionDef("energy:platform:read", "查看能耗平台", "energy", "platform", "read"),
    # overview（总览）
    PermissionDef("energy:overview:read", "查看能耗总览", "energy", "overview", "read"),
    # sync（数据同步）
    PermissionDef("energy:sync:create", "执行数据同步", "energy", "sync", "create"),
    # job（异步任务）
    PermissionDef("energy:job:read", "查看异步任务状态", "energy", "job", "read"),
    # target（单耗目标）
    PermissionDef("energy:target:read", "查看单耗目标", "energy", "target", "read"),
    PermissionDef("energy:target:create", "创建单耗目标", "energy", "target", "create"),
    PermissionDef("energy:target:update", "更新单耗目标", "energy", "target", "update"),
    # analysis（AI 分析）
    PermissionDef("energy:analysis:create", "执行 AI 能耗分析", "energy", "analysis", "create"),
    # device（设备配置）
    PermissionDef("energy:device:read", "查看设备配置", "energy", "device", "read"),
    PermissionDef("energy:device:create", "创建设备配置", "energy", "device", "create"),
    PermissionDef("energy:device:update", "更新设备配置", "energy", "device", "update"),
    PermissionDef("energy:device:delete", "删除设备配置", "energy", "device", "delete"),
    # data（能耗数据）
    PermissionDef("energy:data:read", "查看能耗数据", "energy", "data", "read"),
    # collect（采集管理）
    PermissionDef("energy:collect:read", "查看采集日志", "energy", "collect", "read"),
    PermissionDef("energy:collect:create", "手动触发采集", "energy", "collect", "create"),
    # alert-rule（预警规则）
    PermissionDef("energy:alert-rule:read", "查看预警规则", "energy", "alert-rule", "read"),
    PermissionDef("energy:alert-rule:create", "创建预警规则", "energy", "alert-rule", "create"),
    PermissionDef("energy:alert-rule:update", "更新预警规则", "energy", "alert-rule", "update"),
    PermissionDef("energy:alert-rule:delete", "删除预警规则", "energy", "alert-rule", "delete"),
    # alert-record（预警记录）
    PermissionDef("energy:alert-record:read", "查看预警记录", "energy", "alert-record", "read"),
    PermissionDef("energy:alert-record:update", "处理预警记录", "energy", "alert-record", "update"),
    # workshop（车间管理）
    PermissionDef("energy:workshop:read", "查看车间", "energy", "workshop", "read"),
    PermissionDef("energy:workshop:create", "创建车间", "energy", "workshop", "create"),
    PermissionDef("energy:workshop:update", "更新车间", "energy", "workshop", "update"),
    PermissionDef("energy:workshop:delete", "删除车间", "energy", "workshop", "delete"),
    # monthly-record（月度记录）
    PermissionDef("energy:monthly-record:read", "查看月度记录", "energy", "monthly-record", "read"),
    PermissionDef("energy:monthly-record:create", "创建月度记录", "energy", "monthly-record", "create"),
    PermissionDef("energy:monthly-record:delete", "删除月度记录", "energy", "monthly-record", "delete"),
)


# ── 业务模块细粒度权限码：equipment（设备管理）─────────────────

EQUIPMENT_PERMISSIONS: tuple[PermissionDef, ...] = (
    # equipment（设备台账）
    PermissionDef("equipment:equipment:read", "查看设备台账", "equipment", "equipment", "read"),
    PermissionDef("equipment:equipment:create", "创建设备", "equipment", "equipment", "create"),
    PermissionDef("equipment:equipment:update", "更新设备", "equipment", "equipment", "update"),
    PermissionDef("equipment:equipment:delete", "删除设备", "equipment", "equipment", "delete"),
    # batch-import（批量导入）
    PermissionDef("equipment:batch-import:create", "批量导入设备", "equipment", "batch-import", "create"),
    # spare-part（备件管理）
    PermissionDef("equipment:spare-part:read", "查看备件", "equipment", "spare-part", "read"),
    PermissionDef("equipment:spare-part:create", "创建备件", "equipment", "spare-part", "create"),
    PermissionDef("equipment:spare-part:update", "更新备件", "equipment", "spare-part", "update"),
    PermissionDef("equipment:spare-part:delete", "删除备件", "equipment", "spare-part", "delete"),
    # work-order（维修工单）
    PermissionDef("equipment:work-order:read", "查看维修工单", "equipment", "work-order", "read"),
    PermissionDef("equipment:work-order:create", "创建维修工单", "equipment", "work-order", "create"),
    PermissionDef("equipment:work-order:update", "更新维修工单", "equipment", "work-order", "update"),
    PermissionDef(
        "equipment:work-order:manage", "管理维修工单（分配/开始/完成/验证/关闭）", "equipment", "work-order", "manage"
    ),
    # calibration（校准管理）
    PermissionDef("equipment:calibration:read", "查看校准记录", "equipment", "calibration", "read"),
    PermissionDef("equipment:calibration:create", "创建校准记录", "equipment", "calibration", "create"),
    PermissionDef("equipment:calibration:update", "更新校准记录", "equipment", "calibration", "update"),
    PermissionDef("equipment:calibration:delete", "删除校准记录", "equipment", "calibration", "delete"),
    # maintenance-plan（维护计划）
    PermissionDef("equipment:maintenance-plan:read", "查看维护计划", "equipment", "maintenance-plan", "read"),
    PermissionDef("equipment:maintenance-plan:create", "创建维护计划", "equipment", "maintenance-plan", "create"),
    PermissionDef("equipment:maintenance-plan:update", "更新维护计划", "equipment", "maintenance-plan", "update"),
    PermissionDef("equipment:maintenance-plan:delete", "删除维护计划", "equipment", "maintenance-plan", "delete"),
    # inspection-template（巡检模板）
    PermissionDef("equipment:inspection-template:read", "查看巡检模板", "equipment", "inspection-template", "read"),
    PermissionDef("equipment:inspection-template:create", "创建巡检模板", "equipment", "inspection-template", "create"),
    PermissionDef("equipment:inspection-template:update", "更新巡检模板", "equipment", "inspection-template", "update"),
    PermissionDef("equipment:inspection-template:delete", "删除巡检模板", "equipment", "inspection-template", "delete"),
    # failure-code（故障代码）
    PermissionDef("equipment:failure-code:read", "查看故障代码", "equipment", "failure-code", "read"),
    PermissionDef("equipment:failure-code:create", "创建故障代码", "equipment", "failure-code", "create"),
    PermissionDef("equipment:failure-code:update", "更新故障代码", "equipment", "failure-code", "update"),
    PermissionDef("equipment:failure-code:delete", "删除故障代码", "equipment", "failure-code", "delete"),
    # personnel（人员管理）
    PermissionDef("equipment:personnel:read", "查看设备人员", "equipment", "personnel", "read"),
    PermissionDef("equipment:personnel:create", "创建设备人员", "equipment", "personnel", "create"),
    PermissionDef("equipment:personnel:update", "更新设备人员", "equipment", "personnel", "update"),
    PermissionDef("equipment:personnel:delete", "删除设备人员", "equipment", "personnel", "delete"),
    # inspection（巡检管理）
    PermissionDef("equipment:inspection:read", "查看巡检记录", "equipment", "inspection", "read"),
    PermissionDef("equipment:inspection:create", "创建巡检", "equipment", "inspection", "create"),
    PermissionDef("equipment:inspection:update", "更新巡检", "equipment", "inspection", "update"),
    PermissionDef("equipment:inspection:delete", "删除巡检", "equipment", "inspection", "delete"),
    # maintenance-config / maintenance-staff
    PermissionDef("equipment:maintenance-config:read", "查看维护配置", "equipment", "maintenance-config", "read"),
    PermissionDef("equipment:maintenance-config:update", "更新维护配置", "equipment", "maintenance-config", "update"),
    PermissionDef("equipment:maintenance-staff:read", "查看维护人员", "equipment", "maintenance-staff", "read"),
    PermissionDef("equipment:maintenance-staff:update", "刷新维护人员", "equipment", "maintenance-staff", "update"),
    PermissionDef("equipment:work-order:delete", "删除工单附件图片", "equipment", "work-order", "delete"),
    PermissionDef(
        "equipment:inspection:manage", "管理巡检任务（开始/完成/关闭等）", "equipment", "inspection", "manage"
    ),
    PermissionDef("equipment:batch-import:read", "下载导入模板", "equipment", "batch-import", "read"),
)

# ── 业务模块细粒度权限码：registration（注册管理）─────────────────

REGISTRATION_PERMISSIONS: tuple[PermissionDef, ...] = (
    # project（注册项目）
    PermissionDef("registration:project:read", "查看注册项目", "registration", "project", "read"),
    PermissionDef("registration:project:create", "创建注册项目", "registration", "project", "create"),
    PermissionDef("registration:project:update", "更新注册项目", "registration", "project", "update"),
    PermissionDef("registration:project:delete", "删除注册项目", "registration", "project", "delete"),
    # drug（药品申报进度）
    PermissionDef("registration:drug:read", "查看药品申报", "registration", "drug", "read"),
    PermissionDef("registration:drug:create", "创建药品申报", "registration", "drug", "create"),
    PermissionDef("registration:drug:update", "更新药品申报", "registration", "drug", "update"),
    PermissionDef("registration:drug:delete", "删除药品申报", "registration", "drug", "delete"),
    # certificate（注册证书）
    PermissionDef("registration:certificate:read", "查看注册证书", "registration", "certificate", "read"),
    PermissionDef("registration:certificate:create", "创建注册证书", "registration", "certificate", "create"),
    PermissionDef("registration:certificate:update", "更新注册证书", "registration", "certificate", "update"),
    PermissionDef("registration:certificate:delete", "删除注册证书", "registration", "certificate", "delete"),
    # authorization-letter（授权书）
    PermissionDef(
        "registration:authorization-letter:read", "查看授权书", "registration", "authorization-letter", "read"
    ),
    PermissionDef(
        "registration:authorization-letter:create", "生成授权书", "registration", "authorization-letter", "create"
    ),
    PermissionDef(
        "registration:authorization-letter:delete", "删除授权书", "registration", "authorization-letter", "delete"
    ),
    # reference-standard（对照物质说明表）
    PermissionDef("registration:reference-standard:read", "查看对照物质", "registration", "reference-standard", "read"),
    PermissionDef(
        "registration:reference-standard:create", "创建对照物质", "registration", "reference-standard", "create"
    ),
    PermissionDef(
        "registration:reference-standard:delete", "删除对照物质", "registration", "reference-standard", "delete"
    ),
    # reference-substance（对照品说明表）
    PermissionDef("registration:reference-substance:read", "查看对照品", "registration", "reference-substance", "read"),
    PermissionDef(
        "registration:reference-substance:create", "创建对照品", "registration", "reference-substance", "create"
    ),
    PermissionDef(
        "registration:reference-substance:update", "更新对照品", "registration", "reference-substance", "update"
    ),
    PermissionDef(
        "registration:reference-substance:delete", "删除对照品", "registration", "reference-substance", "delete"
    ),
    # holiday（节假日管理）
    PermissionDef("registration:holiday:read", "查看节假日", "registration", "holiday", "read"),
    PermissionDef("registration:holiday:create", "创建节假日", "registration", "holiday", "create"),
    PermissionDef("registration:holiday:update", "更新节假日", "registration", "holiday", "update"),
    PermissionDef("registration:holiday:delete", "删除节假日", "registration", "holiday", "delete"),
    # dossier（申报资料）
    PermissionDef("registration:dossier:read", "查看申报资料", "registration", "dossier", "read"),
    PermissionDef("registration:dossier:create", "创建申报资料", "registration", "dossier", "create"),
    PermissionDef("registration:dossier:update", "更新申报资料", "registration", "dossier", "update"),
    PermissionDef("registration:dossier:delete", "删除申报资料", "registration", "dossier", "delete"),
    # docx-translator（文档翻译）
    PermissionDef("registration:docx-translator:read", "查看文档翻译", "registration", "docx-translator", "read"),
    PermissionDef("registration:docx-translator:create", "提交文档翻译", "registration", "docx-translator", "create"),
    PermissionDef("registration:docx-translator:update", "维护翻译术语", "registration", "docx-translator", "update"),
    PermissionDef("registration:docx-translator:delete", "删除翻译术语", "registration", "docx-translator", "delete"),
    # regulatory-tracker（法规追踪）
    PermissionDef("registration:regulatory-tracker:read", "查看法规追踪", "registration", "regulatory-tracker", "read"),
    PermissionDef(
        "registration:regulatory-tracker:manage", "管理法规追踪同步", "registration", "regulatory-tracker", "manage"
    ),
    # dashboard（注册看板）
    PermissionDef("registration:dashboard:read", "查看注册看板", "registration", "dashboard", "read"),
    # ledger（注册台账-审批记录）
    PermissionDef("registration:approval-record:read", "查看审批记录", "registration", "approval-record", "read"),
    PermissionDef("registration:approval-record:create", "创建审批记录", "registration", "approval-record", "create"),
    PermissionDef("registration:approval-record:delete", "删除审批记录", "registration", "approval-record", "delete"),
)


QUALITY_PERMISSIONS: tuple[PermissionDef, ...] = (
    PermissionDef("quality:ai-log:read", "AI交互日志 - 查看", "quality", "ai-log", "read"),
    PermissionDef("quality:capa:approve", "CAPA管理 - 审批", "quality", "capa", "approve"),
    PermissionDef("quality:capa:create", "CAPA管理 - 新增", "quality", "capa", "create"),
    PermissionDef("quality:capa:delete", "CAPA管理 - 删除", "quality", "capa", "delete"),
    PermissionDef("quality:capa:read", "CAPA管理 - 查看", "quality", "capa", "read"),
    PermissionDef("quality:capa:submit", "CAPA管理 - 提交", "quality", "capa", "submit"),
    PermissionDef("quality:capa:update", "CAPA管理 - 编辑", "quality", "capa", "update"),
    PermissionDef("quality:cpv:create", "持续工艺确认(CPV) - 新增", "quality", "cpv", "create"),
    PermissionDef("quality:cpv:delete", "持续工艺确认(CPV) - 删除", "quality", "cpv", "delete"),
    PermissionDef("quality:cpv:import", "持续工艺确认(CPV) - 导入", "quality", "cpv", "import"),
    PermissionDef("quality:cpv:read", "持续工艺确认(CPV) - 查看", "quality", "cpv", "read"),
    PermissionDef("quality:cpv:update", "持续工艺验证(CPV) - 编辑", "quality", "cpv", "update"),
    PermissionDef("quality:qc-equipment:approve", "QC设备台账 - 全局管理", "quality", "qc-equipment", "approve"),
    PermissionDef("quality:qc-equipment:create", "QC设备台账 - 新增", "quality", "qc-equipment", "create"),
    PermissionDef("quality:qc-equipment:delete", "QC设备台账 - 删除", "quality", "qc-equipment", "delete"),
    PermissionDef("quality:qc-equipment:export", "QC设备台账 - 导出", "quality", "qc-equipment", "export"),
    PermissionDef("quality:qc-equipment:import", "QC设备台账 - 导入", "quality", "qc-equipment", "import"),
    PermissionDef("quality:qc-equipment:read", "QC设备台账 - 查看", "quality", "qc-equipment", "read"),
    PermissionDef("quality:qc-equipment:submit", "QC设备台账 - 推送提醒", "quality", "qc-equipment", "submit"),
    PermissionDef("quality:qc-equipment:update", "QC设备台账 - 编辑", "quality", "qc-equipment", "update"),
    PermissionDef("quality:qc-report:create", "质量检验台账 - 新增", "quality", "qc-report", "create"),
    PermissionDef("quality:qc-report:delete", "质量检验台账 - 删除", "quality", "qc-report", "delete"),
    PermissionDef("quality:qc-report:export", "质量检验台账 - 导出", "quality", "qc-report", "export"),
    PermissionDef("quality:qc-report:import", "质量检验台账 - 导入", "quality", "qc-report", "import"),
    PermissionDef("quality:qc-report:read", "质量检验台账 - 查看", "quality", "qc-report", "read"),
    PermissionDef("quality:qc-report:update", "质量检验台账 - 编辑", "quality", "qc-report", "update"),
    PermissionDef("quality:deviation:approve", "质量事项 - 审批", "quality", "deviation", "approve"),
    PermissionDef("quality:deviation:create", "质量事项 - 新增", "quality", "deviation", "create"),
    PermissionDef("quality:deviation:delete", "质量事项 - 删除", "quality", "deviation", "delete"),
    PermissionDef("quality:deviation:read", "质量事项 - 查看", "quality", "deviation", "read"),
    PermissionDef("quality:deviation:submit", "质量事项 - 提交", "quality", "deviation", "submit"),
    PermissionDef("quality:deviation:update", "质量事项 - 编辑", "quality", "deviation", "update"),
    PermissionDef("quality:doc-check:cancel", "文件检查 - 取消", "quality", "doc-check", "cancel"),
    PermissionDef("quality:doc-check:create", "文件检查 - 新增", "quality", "doc-check", "create"),
    PermissionDef("quality:doc-check:delete", "文件检查 - 删除", "quality", "doc-check", "delete"),
    PermissionDef("quality:doc-check:execute", "文件检查 - 执行", "quality", "doc-check", "execute"),
    PermissionDef("quality:doc-check:read", "文件检查 - 查看", "quality", "doc-check", "read"),
    PermissionDef("quality:doc-check:update", "文件检查 - 编辑", "quality", "doc-check", "update"),
    PermissionDef("quality:export:read", "数据导出 - 查看", "quality", "export", "read"),
    PermissionDef("quality:fqc:approve", "FQC成品检验 - 审批", "quality", "fqc", "approve"),
    PermissionDef("quality:fqc:create", "FQC成品检验 - 新增", "quality", "fqc", "create"),
    PermissionDef("quality:fqc:delete", "FQC成品检验 - 删除", "quality", "fqc", "delete"),
    PermissionDef("quality:fqc:read", "FQC成品检验 - 查看", "quality", "fqc", "read"),
    PermissionDef("quality:fqc:submit", "FQC成品检验 - 提交", "quality", "fqc", "submit"),
    PermissionDef("quality:fqc:update", "FQC成品检验 - 编辑", "quality", "fqc", "update"),
    PermissionDef("quality:instrument:approve", "仪器校准 - 审批", "quality", "instrument", "approve"),
    PermissionDef("quality:instrument:create", "仪器校准 - 新增", "quality", "instrument", "create"),
    PermissionDef("quality:instrument:delete", "仪器校准 - 删除", "quality", "instrument", "delete"),
    PermissionDef("quality:instrument:read", "仪器校准 - 查看", "quality", "instrument", "read"),
    PermissionDef("quality:instrument:submit", "仪器校准 - 提交", "quality", "instrument", "submit"),
    PermissionDef("quality:instrument:update", "仪器校准 - 编辑", "quality", "instrument", "update"),
    PermissionDef("quality:ipqc:approve", "IPQC过程检验 - 审批", "quality", "ipqc", "approve"),
    PermissionDef("quality:ipqc:create", "IPQC过程检验 - 新增", "quality", "ipqc", "create"),
    PermissionDef("quality:ipqc:delete", "IPQC过程检验 - 删除", "quality", "ipqc", "delete"),
    PermissionDef("quality:ipqc:read", "IPQC过程检验 - 查看", "quality", "ipqc", "read"),
    PermissionDef("quality:ipqc:submit", "IPQC过程检验 - 提交", "quality", "ipqc", "submit"),
    PermissionDef("quality:ipqc:update", "IPQC过程检验 - 编辑", "quality", "ipqc", "update"),
    PermissionDef("quality:iqc:approve", "IQC来料检验 - 审批", "quality", "iqc", "approve"),
    PermissionDef("quality:iqc:create", "IQC来料检验 - 新增", "quality", "iqc", "create"),
    PermissionDef("quality:iqc:delete", "IQC来料检验 - 删除", "quality", "iqc", "delete"),
    PermissionDef("quality:iqc:read", "IQC来料检验 - 查看", "quality", "iqc", "read"),
    PermissionDef("quality:iqc:submit", "IQC来料检验 - 提交", "quality", "iqc", "submit"),
    PermissionDef("quality:iqc:update", "IQC来料检验 - 编辑", "quality", "iqc", "update"),
    PermissionDef("quality:label-verification:create", "标签复核 - 新增", "quality", "label-verification", "create"),
    PermissionDef("quality:label-verification:read", "标签复核 - 查看", "quality", "label-verification", "read"),
    PermissionDef("quality:label-verification:update", "标签复核 - 编辑", "quality", "label-verification", "update"),
    PermissionDef("quality:label-verification:delete", "标签复核 - 删除", "quality", "label-verification", "delete"),
    PermissionDef("quality:material-report:create", "原料报告单 - 新增", "quality", "material-report", "create"),
    PermissionDef("quality:material-report:delete", "原料报告单 - 删除", "quality", "material-report", "delete"),
    PermissionDef("quality:material-report:read", "原料报告单 - 查看", "quality", "material-report", "read"),
    PermissionDef("quality:material-report:submit", "原料报告单 - 提交", "quality", "material-report", "submit"),
    PermissionDef("quality:material-report:update", "原料报告单 - 编辑", "quality", "material-report", "update"),
    PermissionDef("quality:problem:create", "问题管理 - 新增", "quality", "problem", "create"),
    PermissionDef("quality:problem:read", "问题管理 - 查看", "quality", "problem", "read"),
    PermissionDef("quality:problem:update", "问题管理 - 编辑", "quality", "problem", "update"),
    PermissionDef("quality:reagent-reminder:create", "试剂提醒 - 新增", "quality", "reagent-reminder", "create"),
    PermissionDef("quality:reagent-reminder:read", "试剂提醒 - 查看", "quality", "reagent-reminder", "read"),
    PermissionDef("quality:reagent:create", "试剂管理 - 新增", "quality", "reagent", "create"),
    PermissionDef("quality:reagent:delete", "试剂管理 - 删除", "quality", "reagent", "delete"),
    PermissionDef("quality:reagent:export", "试剂管理 - 导出", "quality", "reagent", "export"),
    PermissionDef("quality:reagent:read", "试剂管理 - 查看", "quality", "reagent", "read"),
    PermissionDef("quality:reagent:update", "试剂管理 - 编辑", "quality", "reagent", "update"),
    PermissionDef("quality:record:read", "校验记录 - 查看", "quality", "record", "read"),
    PermissionDef("quality:sampling:approve", "取样管理 - 审批", "quality", "sampling", "approve"),
    PermissionDef("quality:sampling:create", "取样管理 - 新增", "quality", "sampling", "create"),
    PermissionDef("quality:sampling:delete", "取样管理 - 删除", "quality", "sampling", "delete"),
    PermissionDef("quality:sampling:read", "取样管理 - 查看", "quality", "sampling", "read"),
    PermissionDef("quality:sampling:submit", "取样管理 - 提交", "quality", "sampling", "submit"),
    PermissionDef("quality:sampling:update", "取样管理 - 编辑", "quality", "sampling", "update"),
    PermissionDef("quality:sop-ai:create", "SOP AI文件校验 - 新增", "quality", "sop-ai", "create"),
    PermissionDef("quality:sop-ai:delete", "SOP AI文件校验 - 删除", "quality", "sop-ai", "delete"),
    PermissionDef("quality:sop-ai:export", "SOP AI文件校验 - 导出", "quality", "sop-ai", "export"),
    PermissionDef("quality:sop-ai:read", "SOP AI文件校验 - 查看", "quality", "sop-ai", "read"),
    PermissionDef("quality:sop-ai:update", "SOP AI文件校验 - 编辑", "quality", "sop-ai", "update"),
    PermissionDef("quality:stability:approve", "稳定性试验 - 审批", "quality", "stability", "approve"),
    PermissionDef("quality:stability:create", "稳定性试验 - 新增", "quality", "stability", "create"),
    PermissionDef("quality:stability:delete", "稳定性试验 - 删除", "quality", "stability", "delete"),
    PermissionDef("quality:stability:read", "稳定性试验 - 查看", "quality", "stability", "read"),
    PermissionDef("quality:stability:submit", "稳定性试验 - 提交", "quality", "stability", "submit"),
    PermissionDef("quality:stability:update", "稳定性试验 - 编辑", "quality", "stability", "update"),
    PermissionDef("quality:standard:create", "检验标准 - 新增", "quality", "standard", "create"),
    PermissionDef("quality:standard:read", "检验标准 - 查看", "quality", "standard", "read"),
    PermissionDef("quality:standard:update", "检验标准 - 编辑", "quality", "standard", "update"),
    PermissionDef("quality:standard:delete", "检验标准 - 删除", "quality", "standard", "delete"),
    PermissionDef("quality:standard:submit", "检验标准 - 提交审批", "quality", "standard", "submit"),
    PermissionDef("quality:standard:approve", "检验标准 - 审批/驳回/作废", "quality", "standard", "approve"),
    PermissionDef("quality:static-data:create", "静态数据 - 新增", "quality", "static-data", "create"),
    PermissionDef("quality:static-data:delete", "静态数据 - 删除", "quality", "static-data", "delete"),
    PermissionDef("quality:static-data:read", "静态数据 - 查看", "quality", "static-data", "read"),
    PermissionDef("quality:static-data:update", "静态数据 - 编辑", "quality", "static-data", "update"),
)

HR_PERMISSIONS: tuple[PermissionDef, ...] = (
    PermissionDef("hr:ai-exam:export", "AI出题 - 导出", "hr", "ai-exam", "export"),
    PermissionDef("hr:ai-exam:generate", "AI出题 - 生成", "hr", "ai-exam", "generate"),
    PermissionDef("hr:annual-training-plans:create", "年度培训计划 - 新增", "hr", "annual-training-plans", "create"),
    PermissionDef("hr:annual-training-plans:delete", "年度培训计划 - 删除", "hr", "annual-training-plans", "delete"),
    PermissionDef("hr:annual-training-plans:export", "年度培训计划 - 导出", "hr", "annual-training-plans", "export"),
    PermissionDef("hr:annual-training-plans:read", "年度培训计划 - 查看", "hr", "annual-training-plans", "read"),
    PermissionDef("hr:annual-training-plans:update", "年度培训计划 - 编辑", "hr", "annual-training-plans", "update"),
    PermissionDef("hr:candidates:create", "候选人管理 - 新增", "hr", "candidates", "create"),
    PermissionDef("hr:candidates:delete", "候选人管理 - 删除", "hr", "candidates", "delete"),
    PermissionDef("hr:candidates:read", "候选人管理 - 查看", "hr", "candidates", "read"),
    PermissionDef("hr:candidates:sync", "候选人管理 - 同步", "hr", "candidates", "sync"),
    PermissionDef("hr:candidates:update", "候选人管理 - 编辑", "hr", "candidates", "update"),
    PermissionDef("hr:departments:read", "部门管理 - 查看", "hr", "departments", "read"),
    PermissionDef("hr:departments:sync", "部门管理 - 同步", "hr", "departments", "sync"),
    PermissionDef("hr:departure-records:create", "离职记录 - 新增", "hr", "departure-records", "create"),
    PermissionDef("hr:departure-records:delete", "离职记录 - 删除", "hr", "departure-records", "delete"),
    PermissionDef("hr:departure-records:read", "离职记录 - 查看", "hr", "departure-records", "read"),
    PermissionDef("hr:departure-records:update", "离职记录 - 编辑", "hr", "departure-records", "update"),
    PermissionDef("hr:offboarding:action", "离职流程 - 离职后待办", "hr", "offboarding", "action"),
    PermissionDef("hr:offboarding:certificate", "离职流程 - 离职证明", "hr", "offboarding", "certificate"),
    PermissionDef("hr:offboarding:clearance", "离职流程 - 物资清退", "hr", "offboarding", "clearance"),
    PermissionDef("hr:offboarding:manage", "离职流程 - 管理", "hr", "offboarding", "manage"),
    PermissionDef("hr:offboarding:read", "离职流程 - 查看", "hr", "offboarding", "read"),
    PermissionDef("hr:offboarding:self", "离职流程 - 员工自助", "hr", "offboarding", "self"),
    PermissionDef("hr:employees:create", "员工管理 - 新增", "hr", "employees", "create"),
    PermissionDef("hr:employees:delete", "员工管理 - 删除", "hr", "employees", "delete"),
    PermissionDef("hr:employees:read", "员工管理 - 查看", "hr", "employees", "read"),
    PermissionDef("hr:employees:sync", "员工管理 - 同步", "hr", "employees", "sync"),
    PermissionDef("hr:employees:update", "员工管理 - 编辑", "hr", "employees", "update"),
    PermissionDef("hr:onboarding-evaluation:create", "上岗评估 - 新增", "hr", "onboarding-evaluation", "create"),
    PermissionDef("hr:onboarding-records:create", "入职记录 - 新增", "hr", "onboarding-records", "create"),
    PermissionDef("hr:onboarding-records:delete", "入职记录 - 删除", "hr", "onboarding-records", "delete"),
    PermissionDef("hr:onboarding-records:read", "入职记录 - 查看", "hr", "onboarding-records", "read"),
    PermissionDef("hr:onboarding-records:update", "入职记录 - 编辑", "hr", "onboarding-records", "update"),
    PermissionDef("hr:personnel:read", "员工档案 - 查看", "hr", "personnel", "read"),
    PermissionDef(
        "hr:prejob-training-templates:read", "岗前培训模板 - 查看", "hr", "prejob-training-templates", "read"
    ),
    PermissionDef(
        "hr:prejob-training-templates:update", "岗前培训模板 - 编辑", "hr", "prejob-training-templates", "update"
    ),
    PermissionDef("hr:system-settings:read", "系统设置 - 查看", "hr", "system-settings", "read"),
    PermissionDef("hr:system-settings:update", "系统设置 - 编辑", "hr", "system-settings", "update"),
    PermissionDef("hr:training-evaluation:create", "培训评估 - 新增", "hr", "training-evaluation", "create"),
    PermissionDef("hr:training-ledgers:create", "培训台账 - 新增", "hr", "training-ledgers", "create"),
    PermissionDef("hr:training-ledgers:delete", "培训台账 - 删除", "hr", "training-ledgers", "delete"),
    PermissionDef("hr:training-ledgers:export", "培训台账 - 导出", "hr", "training-ledgers", "export"),
    PermissionDef("hr:training-ledgers:read", "培训台账 - 查看", "hr", "training-ledgers", "read"),
    PermissionDef("hr:training-ledgers:update", "培训台账 - 编辑", "hr", "training-ledgers", "update"),
    PermissionDef("hr:training-notification:create", "培训通知 - 新增", "hr", "training-notification", "create"),
    PermissionDef("hr:training-notifications:create", "培训通知 - 新增", "hr", "training-notifications", "create"),
    PermissionDef("hr:training-select-tasks:create", "培训选课 - 新增", "hr", "training-select-tasks", "create"),
    PermissionDef("hr:training-select-tasks:read", "培训选课 - 查看", "hr", "training-select-tasks", "read"),
    PermissionDef("hr:training-select-tasks:update", "培训选课 - 编辑", "hr", "training-select-tasks", "update"),
    PermissionDef("hr:training-sessions:create", "培训课程 - 新增", "hr", "training-sessions", "create"),
    PermissionDef("hr:training-sessions:delete", "培训课程 - 删除", "hr", "training-sessions", "delete"),
    PermissionDef("hr:training-sessions:read", "培训课程 - 查看", "hr", "training-sessions", "read"),
    PermissionDef("hr:training-sessions:update", "培训课程 - 编辑", "hr", "training-sessions", "update"),
    PermissionDef("hr:training-sign-in-sheet:create", "培训签到表 - 新增", "hr", "training-sign-in-sheet", "create"),
    PermissionDef("hr:training-specialists:create", "培训专员 - 新增", "hr", "training-specialists", "create"),
    PermissionDef("hr:training-specialists:delete", "培训专员 - 删除", "hr", "training-specialists", "delete"),
    PermissionDef("hr:training-specialists:read", "培训专员 - 查看", "hr", "training-specialists", "read"),
    PermissionDef("hr:training-specialists:sync", "培训专员 - 同步", "hr", "training-specialists", "sync"),
    PermissionDef("hr:training-teams:create", "培训班组 - 新增", "hr", "training-teams", "create"),
    PermissionDef("hr:training-teams:delete", "培训班组 - 删除", "hr", "training-teams", "delete"),
    PermissionDef("hr:training-teams:read", "培训班组 - 查看", "hr", "training-teams", "read"),
    PermissionDef("hr:training-teams:update", "培训班组 - 编辑", "hr", "training-teams", "update"),
    PermissionDef("hr:turnover-analysis:read", "流失率分析 - 查看", "hr", "turnover-analysis", "read"),
    PermissionDef("hr:webhook:create", "飞书回调 - 新增", "hr", "webhook", "create"),
)

PRODUCTION_PERMISSIONS: tuple[PermissionDef, ...] = (
    PermissionDef("production:batches:create", "生产批次 - 新增", "production", "batches", "create"),
    PermissionDef("production:batches:delete", "生产批次 - 删除", "production", "batches", "delete"),
    PermissionDef("production:batches:read", "生产批次 - 查看", "production", "batches", "read"),
    PermissionDef("production:batches:update", "生产批次 - 编辑", "production", "batches", "update"),
    PermissionDef("production:materials:delete", "批次物料 - 删除", "production", "materials", "delete"),
    PermissionDef("production:materials:update", "批次物料 - 编辑", "production", "materials", "update"),
    PermissionDef("production:plans:create", "生产计划 - 新增", "production", "plans", "create"),
    PermissionDef("production:plans:delete", "生产计划 - 删除", "production", "plans", "delete"),
    PermissionDef("production:plans:read", "生产计划 - 查看", "production", "plans", "read"),
    PermissionDef("production:plans:update", "生产计划 - 编辑", "production", "plans", "update"),
    PermissionDef("production:pressure-audit:read", "压差审核 - 查看", "production", "pressure-audit", "read"),
    PermissionDef(
        "production:pressure-dashboard:read", "压差仪表盘 - 查看", "production", "pressure-dashboard", "read"
    ),
    PermissionDef(
        "production:pressure-data-master:create", "压差数据管理 - 新增", "production", "pressure-data-master", "create"
    ),
    PermissionDef(
        "production:pressure-data-master:delete", "压差数据管理 - 删除", "production", "pressure-data-master", "delete"
    ),
    PermissionDef(
        "production:pressure-data-master:read", "压差数据管理 - 查看", "production", "pressure-data-master", "read"
    ),
    PermissionDef(
        "production:pressure-data-master:update", "压差数据管理 - 编辑", "production", "pressure-data-master", "update"
    ),
    PermissionDef(
        "production:pressure-notifications:read", "压差通知 - 查看", "production", "pressure-notifications", "read"
    ),
    PermissionDef(
        "production:pressure-notifications:update", "压差通知 - 编辑", "production", "pressure-notifications", "update"
    ),
    PermissionDef(
        "production:pressure-ocr-tasks:create", "压差OCR任务 - 新增", "production", "pressure-ocr-tasks", "create"
    ),
    PermissionDef(
        "production:pressure-ocr-tasks:read", "压差OCR任务 - 查看", "production", "pressure-ocr-tasks", "read"
    ),
    PermissionDef(
        "production:pressure-ocr-tasks:update", "压差OCR任务 - 编辑", "production", "pressure-ocr-tasks", "update"
    ),
    PermissionDef(
        "production:pressure-point-mappings:create",
        "压差点位映射 - 新增",
        "production",
        "pressure-point-mappings",
        "create",
    ),
    PermissionDef(
        "production:pressure-point-mappings:delete",
        "压差点位映射 - 删除",
        "production",
        "pressure-point-mappings",
        "delete",
    ),
    PermissionDef(
        "production:pressure-point-mappings:read",
        "压差点位映射 - 查看",
        "production",
        "pressure-point-mappings",
        "read",
    ),
    PermissionDef(
        "production:pressure-point-mappings:update",
        "压差点位映射 - 编辑",
        "production",
        "pressure-point-mappings",
        "update",
    ),
    PermissionDef("production:pressure-records:create", "压差记录 - 新增", "production", "pressure-records", "create"),
    PermissionDef("production:pressure-records:delete", "压差记录 - 删除", "production", "pressure-records", "delete"),
    PermissionDef("production:pressure-records:export", "压差记录 - 导出", "production", "pressure-records", "export"),
    PermissionDef("production:pressure-records:read", "压差记录 - 查看", "production", "pressure-records", "read"),
    PermissionDef("production:pressure-records:update", "压差记录 - 编辑", "production", "pressure-records", "update"),
    PermissionDef("production:product-output:create", "产量记录 - 新增", "production", "product-output", "create"),
    PermissionDef("production:product-output:delete", "产量记录 - 删除", "production", "product-output", "delete"),
    PermissionDef("production:product-output:export", "产量记录 - 导出", "production", "product-output", "export"),
    PermissionDef("production:product-output:import", "产量记录 - 导入", "production", "product-output", "import"),
    PermissionDef("production:product-output:read", "产量记录 - 查看", "production", "product-output", "read"),
    PermissionDef("production:product-output:update", "产量记录 - 编辑", "production", "product-output", "update"),
    PermissionDef(
        "production:product-sync-config:create", "同步配置 - 新增", "production", "product-sync-config", "create"
    ),
    PermissionDef(
        "production:product-sync-config:delete", "同步配置 - 删除", "production", "product-sync-config", "delete"
    ),
    PermissionDef(
        "production:product-sync-config:read", "同步配置 - 查看", "production", "product-sync-config", "read"
    ),
    PermissionDef(
        "production:product-sync-config:sync", "同步配置 - 同步", "production", "product-sync-config", "sync"
    ),
    PermissionDef(
        "production:product-sync-config:update", "同步配置 - 编辑", "production", "product-sync-config", "update"
    ),
    PermissionDef("production:products:create", "产品定义 - 新增", "production", "products", "create"),
    PermissionDef("production:products:delete", "产品定义 - 删除", "production", "products", "delete"),
    PermissionDef("production:products:read", "产品定义 - 查看", "production", "products", "read"),
    PermissionDef("production:products:update", "产品定义 - 编辑", "production", "products", "update"),
    # ── 生产计划 / 销售计划主数据（M0，2026-12-14）──
    PermissionDef("production:workshops:read", "计划车间 - 查看", "production", "workshops", "read"),
    PermissionDef("production:workshops:create", "计划车间 - 新增", "production", "workshops", "create"),
    PermissionDef("production:workshops:update", "计划车间 - 编辑", "production", "workshops", "update"),
    PermissionDef("production:workshops:delete", "计划车间 - 删除", "production", "workshops", "delete"),
    PermissionDef("production:plan-steps:read", "计划工序 - 查看", "production", "plan-steps", "read"),
    PermissionDef("production:plan-steps:create", "计划工序 - 新增", "production", "plan-steps", "create"),
    PermissionDef("production:plan-steps:update", "计划工序 - 编辑", "production", "plan-steps", "update"),
    PermissionDef("production:plan-steps:delete", "计划工序 - 删除", "production", "plan-steps", "delete"),
    PermissionDef("production:step-links:read", "工序链 - 查看", "production", "step-links", "read"),
    PermissionDef("production:step-links:create", "工序链 - 新增", "production", "step-links", "create"),
    PermissionDef("production:step-links:update", "工序链 - 编辑", "production", "step-links", "update"),
    PermissionDef("production:step-links:delete", "工序链 - 删除", "production", "step-links", "delete"),
    PermissionDef("production:workshop-steps:read", "车间可用工序 - 查看", "production", "workshop-steps", "read"),
    PermissionDef("production:workshop-steps:create", "车间可用工序 - 新增", "production", "workshop-steps", "create"),
    PermissionDef("production:workshop-steps:delete", "车间可用工序 - 删除", "production", "workshop-steps", "delete"),
    PermissionDef("production:product-catalog:read", "产品档案 - 查看", "production", "product-catalog", "read"),
    PermissionDef("production:product-catalog:create", "产品档案 - 新增", "production", "product-catalog", "create"),
    PermissionDef("production:product-catalog:update", "产品档案 - 编辑", "production", "product-catalog", "update"),
    PermissionDef("production:product-catalog:delete", "产品档案 - 删除", "production", "product-catalog", "delete"),
    PermissionDef("production:customers:read", "客户档案 - 查看", "production", "customers", "read"),
    PermissionDef("production:customers:create", "客户档案 - 新增", "production", "customers", "create"),
    PermissionDef("production:customers:update", "客户档案 - 编辑", "production", "customers", "update"),
    PermissionDef("production:customers:delete", "客户档案 - 删除", "production", "customers", "delete"),
    PermissionDef("production:salespeople:read", "业务员 - 查看", "production", "salespeople", "read"),
    PermissionDef("production:salespeople:create", "业务员 - 新增", "production", "salespeople", "create"),
    PermissionDef("production:salespeople:update", "业务员 - 编辑", "production", "salespeople", "update"),
    PermissionDef("production:salespeople:delete", "业务员 - 删除", "production", "salespeople", "delete"),
    PermissionDef("production:batch-sizes:read", "批量与日批上限 - 查看", "production", "batch-sizes", "read"),
    PermissionDef("production:batch-sizes:create", "批量与日批上限 - 新增", "production", "batch-sizes", "create"),
    PermissionDef("production:batch-sizes:update", "批量与日批上限 - 编辑", "production", "batch-sizes", "update"),
    PermissionDef("production:batch-sizes:delete", "批量与日批上限 - 删除", "production", "batch-sizes", "delete"),
    # ── 生产计划矩阵（M1，2026-12-15）──
    PermissionDef("production:plans:submit", "生产计划 - 提交", "production", "plans", "submit"),
    PermissionDef("production:plans:review", "生产计划 - 审核", "production", "plans", "review"),
    PermissionDef("production:plans:approve", "生产计划 - 批准", "production", "plans", "approve"),
    PermissionDef("production:plans:export", "生产计划 - 导出", "production", "plans", "export"),
    PermissionDef("production:plans:import", "生产计划 - 导入", "production", "plans", "import"),
    PermissionDef("production:plan-lines:read", "计划行 - 查看", "production", "plan-lines", "read"),
    PermissionDef("production:plan-lines:create", "计划行 - 新增", "production", "plan-lines", "create"),
    PermissionDef("production:plan-lines:update", "计划行 - 编辑", "production", "plan-lines", "update"),
    PermissionDef("production:plan-lines:delete", "计划行 - 删除", "production", "plan-lines", "delete"),
    PermissionDef("production:plan-cells:read", "计划日批数 - 查看", "production", "plan-cells", "read"),
    PermissionDef("production:plan-cells:update", "计划日批数 - 编辑", "production", "plan-cells", "update"),
    PermissionDef("production:plan-events:read", "占产事件 - 查看", "production", "plan-events", "read"),
    PermissionDef("production:plan-events:create", "占产事件 - 新增", "production", "plan-events", "create"),
    PermissionDef("production:plan-events:update", "占产事件 - 编辑", "production", "plan-events", "update"),
    PermissionDef("production:plan-events:delete", "占产事件 - 删除", "production", "plan-events", "delete"),
    PermissionDef("production:plan-outsource:read", "计划委外 - 查看", "production", "plan-outsource", "read"),
    PermissionDef("production:plan-outsource:create", "计划委外 - 新增", "production", "plan-outsource", "create"),
    PermissionDef("production:plan-outsource:update", "计划委外 - 编辑", "production", "plan-outsource", "update"),
    PermissionDef("production:plan-changes:read", "计划变更 - 查看", "production", "plan-changes", "read"),
    PermissionDef("production:plan-changes:create", "计划变更 - 提交", "production", "plan-changes", "create"),
    PermissionDef("production:plan-changes:approve", "计划变更 - 批准", "production", "plan-changes", "approve"),
    # ── 销售计划（M2，2026-12-15）──
    PermissionDef("production:sales-plans:read", "销售计划 - 查看", "production", "sales-plans", "read"),
    PermissionDef("production:sales-plans:create", "销售计划 - 新增", "production", "sales-plans", "create"),
    PermissionDef("production:sales-plans:update", "销售计划 - 编辑", "production", "sales-plans", "update"),
    PermissionDef("production:sales-plans:delete", "销售计划 - 删除", "production", "sales-plans", "delete"),
    PermissionDef("production:sales-plans:submit", "销售计划 - 提交", "production", "sales-plans", "submit"),
    PermissionDef("production:sales-plans:approve", "销售计划 - 批准", "production", "sales-plans", "approve"),
    PermissionDef("production:sales-plans:export", "销售计划 - 导出", "production", "sales-plans", "export"),
    PermissionDef("production:sales-lines:read", "销售明细 - 查看", "production", "sales-lines", "read"),
    PermissionDef("production:sales-lines:create", "销售明细 - 新增", "production", "sales-lines", "create"),
    PermissionDef("production:sales-lines:update", "销售明细 - 编辑", "production", "sales-lines", "update"),
    PermissionDef("production:sales-lines:delete", "销售明细 - 删除", "production", "sales-lines", "delete"),
    PermissionDef("production:sales-summaries:read", "销售汇总 - 查看", "production", "sales-summaries", "read"),
    PermissionDef("production:sales-summaries:create", "销售汇总 - 新增", "production", "sales-summaries", "create"),
    PermissionDef("production:sales-summaries:update", "销售汇总 - 编辑", "production", "sales-summaries", "update"),
    PermissionDef("production:sales-deliveries:read", "销售交期 - 查看", "production", "sales-deliveries", "read"),
    PermissionDef("production:sales-deliveries:update", "销售交期 - 编辑", "production", "sales-deliveries", "update"),
    PermissionDef("production:sales-gaps:read", "销售缺口 - 查看", "production", "sales-gaps", "read"),
    PermissionDef("production:sales-gaps:update", "销售缺口 - 推送", "production", "sales-gaps", "update"),
    PermissionDef("production:stock-snapshots:read", "结账库存 - 查看", "production", "stock-snapshots", "read"),
    PermissionDef("production:stock-snapshots:create", "结账库存 - 新增", "production", "stock-snapshots", "create"),
    PermissionDef("production:stock-snapshots:update", "结账库存 - 编辑", "production", "stock-snapshots", "update"),
    PermissionDef("production:sales-imports:read", "销售导入 - 查看", "production", "sales-imports", "read"),
    PermissionDef("production:sales-imports:create", "销售导入 - 导入", "production", "sales-imports", "create"),
    PermissionDef("production:sales-imports:delete", "销售导入 - 撤销", "production", "sales-imports", "delete"),
    PermissionDef("production:plan-analytics:read", "计划分析 - 查看", "production", "plan-analytics", "read"),
)


# ── 智能体（agent）─────────────────────────────────────────────────
# 首期能力为 PPT 配音视频：读接口（列表/详情/媒体/版本）与管理接口（上传/改稿/渲染/删除）分两个码。

AGENT_PERMISSIONS: tuple[PermissionDef, ...] = (
    PermissionDef("agent:ppt-video:read", "PPT 配音视频 - 查看", "agent", "ppt-video", "read"),
    PermissionDef("agent:ppt-video:manage", "PPT 配音视频 - 管理", "agent", "ppt-video", "manage"),
)

# ── 业务模块细粒度权限码：environment（环保管理）─────────────────

ENVIRONMENT_PERMISSIONS: tuple[PermissionDef, ...] = (
    PermissionDef("environment:overview:read", "查看环保概览", "environment", "overview", "read"),
    PermissionDef("environment:gas:read", "查看废气检测台账", "environment", "gas", "read"),
    PermissionDef("environment:gas:upload", "上传废气检测报告", "environment", "gas", "upload"),
    PermissionDef("environment:gas:review", "核对确认废气检测结果", "environment", "gas", "review"),
    PermissionDef("environment:gas:void", "作废废气检测记录", "environment", "gas", "void"),
    PermissionDef("environment:gas:export", "导出废气检测台账", "environment", "gas", "export"),
    PermissionDef("environment:water:read", "查看废水检测台账", "environment", "water", "read"),
    PermissionDef("environment:water:upload", "上传废水检测报告", "environment", "water", "upload"),
    PermissionDef("environment:water:review", "核对确认废水检测结果", "environment", "water", "review"),
    PermissionDef("environment:water:void", "作废废水检测记录", "environment", "water", "void"),
    PermissionDef("environment:water:export", "导出废水检测台账", "environment", "water", "export"),
    PermissionDef("environment:ldar:read", "查看 LDAR 检测台账", "environment", "ldar", "read"),
    PermissionDef("environment:ldar:upload", "上传 LDAR 检测报告", "environment", "ldar", "upload"),
    PermissionDef("environment:ldar:review", "核对确认 LDAR 检测结果", "environment", "ldar", "review"),
    PermissionDef("environment:ldar:void", "作废 LDAR 检测记录", "environment", "ldar", "void"),
    PermissionDef("environment:ldar:export", "导出 LDAR 检测台账", "environment", "ldar", "export"),
    PermissionDef("environment:hazardous-waste:read", "查看危废入库台账", "environment", "hazardous-waste", "read"),
    PermissionDef("environment:hazardous-waste:write", "维护危废入库记录", "environment", "hazardous-waste", "write"),
    PermissionDef("environment:hazardous-waste:void", "作废危废入库记录", "environment", "hazardous-waste", "void"),
    PermissionDef("environment:hazardous-waste:export", "导出危废入库台账", "environment", "hazardous-waste", "export"),
    PermissionDef("environment:hazardous-waste:sync", "同步危废多维表格", "environment", "hazardous-waste", "sync"),
    PermissionDef("environment:activated-carbon:read", "查看活性炭换炭台账", "environment", "activated-carbon", "read"),
    PermissionDef(
        "environment:activated-carbon:write", "维护活性炭换炭记录", "environment", "activated-carbon", "write"
    ),
    PermissionDef("environment:activated-carbon:void", "作废活性炭换炭记录", "environment", "activated-carbon", "void"),
    PermissionDef(
        "environment:activated-carbon:export", "导出活性炭换炭台账", "environment", "activated-carbon", "export"
    ),
    PermissionDef("environment:monitoring-plan:read", "查看自行监测计划", "environment", "monitoring-plan", "read"),
    PermissionDef("environment:monitoring-plan:upload", "上传自行监测计划", "environment", "monitoring-plan", "upload"),
    PermissionDef(
        "environment:monitoring-plan:export", "导出自行监测未检清单", "environment", "monitoring-plan", "export"
    ),
    PermissionDef("environment:dictionary:read", "查看环保别名字典", "environment", "dictionary", "read"),
    PermissionDef("environment:dictionary:write", "维护环保别名字典", "environment", "dictionary", "write"),
)


# 全部权限码（业务模块接入存量接口时，把业务权限码合并进来即可，权限树会自动生长）
ALL_PERMISSIONS: tuple[PermissionDef, ...] = (
    PLATFORM_PERMISSIONS
    + BUSINESS_MODULE_PERMISSIONS
    + MODULE_ADMIN_PERMISSIONS
    + MODULE_SETTING_PERMISSIONS
    + SAFETY_PERMISSIONS
    + RESEARCH_PERMISSIONS
    + WAREHOUSE_PERMISSIONS
    + PROCUREMENT_PERMISSIONS
    + ADMINISTRATION_PERMISSIONS
    + ENERGY_PERMISSIONS
    + EQUIPMENT_PERMISSIONS
    + REGISTRATION_PERMISSIONS
    + QUALITY_PERMISSIONS
    + HR_PERMISSIONS
    + PRODUCTION_PERMISSIONS
    + AGENT_PERMISSIONS
    + ENVIRONMENT_PERMISSIONS
)


# ── 内置角色 ──────────────────────────────────────────────────────
# 三类内置角色（2026-11 委派式权限管理）：
# 1. 系统管理员 super_admin —— 全部权限，唯一能任命/移除模块负责人。
# 2. 模块负责人 {module}:owner —— 该模块全部业务权限 + 模块管理入口，可进入模块配置页并指派模块代表。
# 3. 模块代表 {module}:delegate —— 权限集合与负责人一致，由本模块负责人在模块配置页指派。
# 三类均不可删除；模块负责人随注册表新增权限码自动扩量（只增不删）。
# 岗位角色（{module}:{name}）仍由模块负责人/代表在权限树上自建。

PLATFORM_ROLES: tuple[RoleDef, ...] = (
    RoleDef(
        code="super_admin",
        name="系统管理员",
        category="platform",
        module_code=None,
        description="拥有全部权限，判定时直接放行（唯一可任命模块负责人与模块管理员）",
        is_superuser=True,
        role_type=ROLE_TYPE_SYSTEM,
    ),
)


def _business_codes_of(module_code: str) -> tuple[str, ...]:
    """某模块的全部业务权限码（排除模块管理入口码）。"""
    return tuple(p.code for p in ALL_PERMISSIONS if p.module == module_code and p.code not in ADMIN_ENTRY_CODES)


MODULE_BUILTIN_ROLES: tuple[RoleDef, ...] = tuple(
    role
    for module in BUSINESS_MODULES
    for role in (
        RoleDef(
            code=f"{module.code}:owner",
            name=f"{module.name}负责人",
            category="module",
            module_code=module.code,
            description="模块负责人：拥有本模块全部业务权限，可进入模块配置页管理岗位角色、授权并指派模块代表",
            role_type=ROLE_TYPE_OWNER,
        ),
        RoleDef(
            code=f"{module.code}:delegate",
            name=f"{module.name}代表",
            category="module",
            module_code=module.code,
            description="模块代表：权限集合与模块负责人一致，由本模块负责人在模块配置页指派",
            role_type=ROLE_TYPE_DELEGATE,
        ),
    )
)

ALL_BUILTIN_ROLES: tuple[RoleDef, ...] = PLATFORM_ROLES + MODULE_BUILTIN_ROLES


# ── 内置角色 → 权限码映射 ──────────────────────────────────────────
# super_admin 通过 is_superuser 直接放行，不在此绑定权限码。
# 模块负责人与模块代表**权限一致**（2026-11-18 用户口径）：都是本模块全部业务码
# + 模块管理入口码，启动同步时只增不删、随注册表自动扩量。
# 两者的区别不在权限集合，而在**任命关系**：负责人由系统管理员任命，
# 代表由本模块负责人任命；模块负责人不能被本模块其他人移除。
# 权限集合严格限定在本模块内，不夹带任何平台级码：授权页的选人下拉只要求登录。
def _module_admin_codes_of(module_code: str) -> tuple[str, ...]:
    """某模块的管理员专属码（入口码 + 模块设置读写码）。"""
    return (
        admin_entry_code(module_code),
        f"{module_code}:setting:read",
        f"{module_code}:setting:update",
    )


BUILTIN_ROLE_PERMISSIONS: dict[str, tuple[str, ...]] = {
    role_code: codes
    for module in BUSINESS_MODULES
    for role_code, codes in (
        (f"{module.code}:owner", _business_codes_of(module.code) + _module_admin_codes_of(module.code)),
        (f"{module.code}:delegate", _business_codes_of(module.code) + _module_admin_codes_of(module.code)),
    )
}


# ── 接口绑定登记簿（首批：平台管理接口）────────────────────────────
# route_template 不含参数值，路径参数用 {name} 占位，与 FastAPI 路由模板对齐。

API_BINDINGS: tuple[ApiBindingDef, ...] = (
    # 用户管理
    ApiBindingDef("platform:user:read", "GET", "/api/v1/identity/users"),
    ApiBindingDef("platform:user:manage", "POST", "/api/v1/identity/users"),
    ApiBindingDef("platform:user:manage", "PUT", "/api/v1/identity/users/{id}"),
    ApiBindingDef("platform:user:manage", "POST", "/api/v1/identity/users/batch-status"),
    ApiBindingDef("platform:user:manage", "POST", "/api/v1/identity/users/batch-delete"),
    ApiBindingDef("platform:user:manage", "DELETE", "/api/v1/identity/users/{id}"),
    ApiBindingDef("platform:user:manage", "POST", "/api/v1/identity/users/{id}/reset-password"),
    ApiBindingDef("platform:user:manage", "POST", "/api/v1/identity/users/{id}/bind-feishu"),
    ApiBindingDef("platform:user:manage", "DELETE", "/api/v1/identity/users/{id}/bind-feishu"),
    # 登录前按 HR 档案预建/复用账号（授权挂在未登录用户上）
    ApiBindingDef("platform:user:manage", "POST", "/api/v1/identity/ensure-by-profile"),
    # 会话管理（在线会话 / 踢下线）
    ApiBindingDef("platform:user:read", "GET", "/api/v1/identity/sessions"),
    ApiBindingDef("platform:user:manage", "DELETE", "/api/v1/identity/sessions/{jti}"),
    ApiBindingDef("platform:user:manage", "DELETE", "/api/v1/identity/users/{id}/sessions"),
    # 选人组件的人员下拉不登记绑定，改列 EXEMPT_ROUTES：只要求登录（见下方豁免清单）
    # 组织架构 / 人员名单（平台用户读权限即可）
    ApiBindingDef("platform:user:read", "GET", "/api/v1/identity/departments"),
    ApiBindingDef("platform:user:read", "GET", "/api/v1/identity/departments/{dept_id}"),
    ApiBindingDef("platform:user:read", "GET", "/api/v1/identity/personnel"),
    # 登录记录（审计类）
    ApiBindingDef("platform:audit:read", "GET", "/api/v1/identity/login-logs"),
    # 访问记录（审计类）：查询与导出复用「操作记录查看」权限码
    ApiBindingDef("platform:audit:read", "GET", "/api/v1/audit/access-events"),
    ApiBindingDef("platform:audit:read", "GET", "/api/v1/audit/access-events/export"),
    # HR 人员/部门目录（统一人员选择器 PersonSelect / DepartmentTreeSelect 的数据源）
    # 与 identity/users/lookup 同口径：只要求登录，不挂权限码 —— 端点实现（
    # modules/hr/directory_api.py）只有 RequiredUser，这里若登记绑定，
    # 权限目录会向管理员宣称一个端点并未校验的权限码。改列 EXEMPT_ROUTES。
    # 模型配置（含 API key，仅平台管理员）
    ApiBindingDef("platform:llm-config:read", "GET", "/api/v1/llm/configs"),
    ApiBindingDef("platform:llm-config:read", "GET", "/api/v1/llm/configs/{config_id}"),
    ApiBindingDef("platform:llm-config:manage", "POST", "/api/v1/llm/configs"),
    ApiBindingDef("platform:llm-config:manage", "PUT", "/api/v1/llm/configs/{config_id}"),
    ApiBindingDef("platform:llm-config:manage", "DELETE", "/api/v1/llm/configs/{config_id}"),
    ApiBindingDef("platform:llm-config:manage", "POST", "/api/v1/llm/configs/{config_id}/probe-models"),
    ApiBindingDef("platform:llm-config:manage", "GET", "/api/v1/llm/configs/{config_id}/references"),
    # 平台运行时配置（core.platform_settings）
    ApiBindingDef("platform:config:read", "GET", "/api/v1/platform-settings"),
    ApiBindingDef("platform:config:read", "GET", "/api/v1/platform-settings/{module}/{key}"),
    ApiBindingDef("platform:config:manage", "POST", "/api/v1/platform-settings"),
    ApiBindingDef("platform:config:manage", "PUT", "/api/v1/platform-settings/batch"),
    ApiBindingDef("platform:config:manage", "PUT", "/api/v1/platform-settings/{module}/{key}"),
    ApiBindingDef("platform:config:manage", "DELETE", "/api/v1/platform-settings/{module}/{key}"),
    # 各业务模块自有设置表（13 模块 × 4 路由）
    *(
        binding
        for module in BUSINESS_MODULES
        for binding in (
            ApiBindingDef(f"{module.code}:setting:read", "GET", f"/api/v1/{module.code}/settings"),
            ApiBindingDef(f"{module.code}:setting:read", "GET", f"/api/v1/{module.code}/settings/llm-catalog"),
            ApiBindingDef(f"{module.code}:setting:update", "PUT", f"/api/v1/{module.code}/settings/batch"),
            ApiBindingDef(f"{module.code}:setting:update", "PUT", f"/api/v1/{module.code}/settings/{{key}}"),
        )
    ),
    # 操作记录
    ApiBindingDef("platform:audit:read", "GET", "/api/v1/audit/logs"),
    # Livzon 助手飞书配置与通讯录同步
    ApiBindingDef("platform:config:read", "GET", "/api/v1/identity/feishu-config"),
    ApiBindingDef("platform:config:manage", "PUT", "/api/v1/identity/feishu-config"),
    ApiBindingDef("platform:config:manage", "POST", "/api/v1/identity/feishu-config/test"),
    ApiBindingDef("platform:config:manage", "POST", "/api/v1/identity/sync/departments"),
    ApiBindingDef("platform:config:manage", "POST", "/api/v1/identity/sync/members"),
    ApiBindingDef("platform:config:manage", "POST", "/api/v1/identity/sync/all"),
    # 角色管理
    ApiBindingDef("platform:role:read", "GET", "/api/v1/permission/roles"),
    ApiBindingDef("platform:role:manage", "POST", "/api/v1/permission/roles"),
    ApiBindingDef("platform:role:manage", "PUT", "/api/v1/permission/roles/{id}"),
    ApiBindingDef("platform:role:manage", "DELETE", "/api/v1/permission/roles/{id}"),
    ApiBindingDef("platform:role:manage", "POST", "/api/v1/permission/roles/{id}/reset-default"),
    ApiBindingDef("platform:role:manage", "POST", "/api/v1/permission/roles/batch-status"),
    ApiBindingDef("platform:role:manage", "POST", "/api/v1/permission/roles/batch-delete"),
    # 权限目录
    ApiBindingDef("platform:permission:read", "GET", "/api/v1/permission/permissions"),
    # 权限树只服务于「角色管理」勾选权限，跟随 role:read（与端点 require_permission 对齐）
    ApiBindingDef("platform:role:read", "GET", "/api/v1/permission/tree"),
    # 单权限码接口清单同样跟随 role:read（与端点 require_permission 对齐）
    ApiBindingDef("platform:role:read", "GET", "/api/v1/permission/permissions/{code}/api-bindings"),
    ApiBindingDef("platform:api-binding:read", "GET", "/api/v1/permission/api-bindings"),
    # 授权管理
    # 授权表单的部门下拉：平台 grant:read/manage 或任一模块管理入口均可（#279）
    ApiBindingDef("platform:grant:read", "GET", "/api/v1/permission/departments"),
    ApiBindingDef("platform:grant:read", "GET", "/api/v1/permission/grants"),
    ApiBindingDef("platform:grant:read", "GET", "/api/v1/permission/preview/{user_id}"),
    # 单条 / 批量授权与批量启停、删除：入口均为 require_module_management
    # （超管 / 平台角色管理员 / 任一模块负责人·代表），并逐条复用 delegation 护栏（#279）。
    # 绑定码仍登记 platform:grant:manage，供权限树展示「哪些码保护授权管理接口」。
    ApiBindingDef("platform:grant:manage", "POST", "/api/v1/permission/grants"),
    ApiBindingDef("platform:grant:manage", "POST", "/api/v1/permission/grants/batch-create"),
    ApiBindingDef("platform:grant:manage", "POST", "/api/v1/permission/grants/batch-create-all"),
    ApiBindingDef("platform:grant:manage", "PUT", "/api/v1/permission/grants/{id}"),
    ApiBindingDef("platform:grant:manage", "DELETE", "/api/v1/permission/grants/{id}"),
    ApiBindingDef("platform:grant:manage", "POST", "/api/v1/permission/grants/batch-status"),
    ApiBindingDef("platform:grant:manage", "POST", "/api/v1/permission/grants/batch-delete"),
    # 模块负责人 / 模块管理员（系统管理员侧）
    ApiBindingDef("platform:grant:manage", "GET", "/api/v1/permission/module-admins"),
    ApiBindingDef("platform:grant:manage", "POST", "/api/v1/permission/module-admins"),
    ApiBindingDef("platform:grant:manage", "POST", "/api/v1/permission/module-admins/remove"),
    # 按人查权限（离职/调岗收权兜底）
    ApiBindingDef("platform:grant:manage", "GET", "/api/v1/permission/user-access/{user_id}"),
    ApiBindingDef("platform:grant:manage", "POST", "/api/v1/permission/user-access/{user_id}/disable"),
    # 当前用户权限（登录用户自取）
    ApiBindingDef("platform:permission:read", "GET", "/api/v1/permission/my-permissions"),
    # 系统运维
    ApiBindingDef("platform:ops:read", "GET", "/api/v1/system/health"),
    ApiBindingDef("platform:ops:read", "GET", "/api/v1/system/info"),
    ApiBindingDef("platform:ops:read", "GET", "/api/v1/system/resources"),
    ApiBindingDef("platform:ops:read", "GET", "/api/v1/system/redis"),
    ApiBindingDef("platform:ops:read", "GET", "/api/v1/system/redis/keys"),
    ApiBindingDef("platform:ops:manage", "DELETE", "/api/v1/system/redis/keys"),
    ApiBindingDef("platform:ops:read", "GET", "/api/v1/system/scheduled-tasks"),
    ApiBindingDef("platform:ops:manage", "PUT", "/api/v1/system/scheduled-tasks/{name}/toggle"),
    ApiBindingDef("platform:ops:manage", "POST", "/api/v1/system/scheduled-tasks/batch-toggle"),
    ApiBindingDef("platform:ops:read", "GET", "/api/v1/system/modules"),
    # API 启停开关
    ApiBindingDef("platform:ops:read", "GET", "/api/v1/system/api-routes"),
    ApiBindingDef("platform:ops:manage", "PUT", "/api/v1/system/api-routes/switch"),
    ApiBindingDef("platform:ops:manage", "POST", "/api/v1/system/api-routes/batch-switch"),
    # 日志管理
    ApiBindingDef("platform:ops:read", "GET", "/api/v1/system/logs"),
    ApiBindingDef("platform:ops:manage", "DELETE", "/api/v1/system/logs"),
    # 数据库信息（只读：概览 + 表清单 + 表字段结构）
    ApiBindingDef("platform:ops:read", "GET", "/api/v1/system/db/tables"),
    ApiBindingDef(
        "platform:ops:read",
        "GET",
        "/api/v1/system/db/tables/{schema}/{table}/columns",
    ),
    # 菜单栏管理（显隐 / 权重 / 权限绑定 / 自定义菜单项）
    ApiBindingDef("platform:ops:manage", "PUT", "/api/v1/system/menus/config"),
    # create_module_router 注册的是 GET "/" → 实际路径带尾斜杠；中间件在路由重定向前执行，两种写法都要登记
    ApiBindingDef("research:module:read", "GET", "/api/v1/research"),
    ApiBindingDef("research:module:read", "GET", "/api/v1/research/"),
    ApiBindingDef("research:report:read", "GET", "/api/v1/research/jobs/{job_id}"),
    ApiBindingDef(
        "research:deliverable-template:delete", "DELETE", "/api/v1/research/deliverable-templates/{template_id}"
    ),
    ApiBindingDef("research:experiment-log:delete", "DELETE", "/api/v1/research/experiment-logs/{log_id}"),
    ApiBindingDef("research:route:delete", "DELETE", "/api/v1/research/experiments/{exp_id}"),
    ApiBindingDef("research:track:delete", "DELETE", "/api/v1/research/findings/{finding_id}"),
    ApiBindingDef("research:ich:delete", "DELETE", "/api/v1/research/ich/records/{record_id}"),
    ApiBindingDef("research:initiation:delete", "DELETE", "/api/v1/research/initiations/{initiation_id}"),
    ApiBindingDef("research:optimization:delete", "DELETE", "/api/v1/research/optimizations/{optimization_id}"),
    ApiBindingDef("research:pilot-workflow:delete", "DELETE", "/api/v1/research/pilot/workflow/{workflow_id}"),
    ApiBindingDef("research:track:delete", "DELETE", "/api/v1/research/projects/tracks/{track_id}"),
    ApiBindingDef("research:project:delete", "DELETE", "/api/v1/research/projects/{project_id}"),
    ApiBindingDef("research:pilot-study:delete", "DELETE", "/api/v1/research/rd-pilot-studies/{study_id}"),
    ApiBindingDef(
        "research:process-validation:delete", "DELETE", "/api/v1/research/rd-process-validations/{validation_id}"
    ),
    ApiBindingDef("research:project:delete", "DELETE", "/api/v1/research/rd-projects/{project_id}"),
    ApiBindingDef(
        "research:registration-filing:delete", "DELETE", "/api/v1/research/rd-registration-filings/{filing_id}"
    ),
    ApiBindingDef(
        "research:stage-deliverable:delete", "DELETE", "/api/v1/research/rd-stage-deliverables/{deliverable_id}"
    ),
    ApiBindingDef("research:report:delete", "DELETE", "/api/v1/research/reports/{report_id}"),
    ApiBindingDef("research:route:delete", "DELETE", "/api/v1/research/routes/{route_id}"),
    ApiBindingDef("research:deliverable-template:read", "GET", "/api/v1/research/deliverable-templates"),
    ApiBindingDef("research:experiment-log:read", "GET", "/api/v1/research/experiment-logs"),
    ApiBindingDef("research:experiment-log:export", "GET", "/api/v1/research/export/experiment-logs"),
    ApiBindingDef("research:project:export", "GET", "/api/v1/research/export/projects"),
    ApiBindingDef("research:track:export", "GET", "/api/v1/research/export/tracks"),
    ApiBindingDef("research:ich:read", "GET", "/api/v1/research/ich/jobs/{job_id}"),
    ApiBindingDef("research:ich:read", "GET", "/api/v1/research/ich/records"),
    ApiBindingDef("research:ich:read", "GET", "/api/v1/research/ich/records/{record_id}"),
    ApiBindingDef("research:initiation:read", "GET", "/api/v1/research/initiations"),
    ApiBindingDef("research:optimization:read", "GET", "/api/v1/research/edbo/jobs/{job_id}"),
    ApiBindingDef("research:optimization:read", "GET", "/api/v1/research/optimizations"),
    ApiBindingDef("research:optimization:read", "GET", "/api/v1/research/optimizations/{optimization_id}"),
    ApiBindingDef("research:pilot-study:read", "GET", "/api/v1/research/pilot-studies"),
    ApiBindingDef("research:pilot-workflow:read", "GET", "/api/v1/research/pilot/jobs/{job_id}"),
    ApiBindingDef("research:pilot-workflow:read", "GET", "/api/v1/research/pilot/workflow"),
    ApiBindingDef("research:pilot-workflow:read", "GET", "/api/v1/research/pilot/workflow/{workflow_id}"),
    ApiBindingDef(
        "research:pilot-workflow:read", "GET", "/api/v1/research/pilot/workflow/{workflow_id}/steps/{step_id}"
    ),
    ApiBindingDef("research:process-validation:read", "GET", "/api/v1/research/process-validations"),
    ApiBindingDef("research:project:read", "GET", "/api/v1/research/projects"),
    ApiBindingDef("research:project:read", "GET", "/api/v1/research/projects/{project_id}"),
    ApiBindingDef("research:project:read", "GET", "/api/v1/research/projects/{project_id}/milestones"),
    ApiBindingDef("research:project:read", "GET", "/api/v1/research/projects/{project_id}/stages"),
    ApiBindingDef("research:project:read", "GET", "/api/v1/research/projects/{project_id}/tracks"),
    ApiBindingDef("research:pilot-study:read", "GET", "/api/v1/research/rd-pilot-studies"),
    ApiBindingDef("research:process-validation:read", "GET", "/api/v1/research/rd-process-validations"),
    ApiBindingDef("research:project:read", "GET", "/api/v1/research/rd-projects"),
    ApiBindingDef("research:project:read", "GET", "/api/v1/research/rd-projects/{project_id}"),
    ApiBindingDef("research:project:read", "GET", "/api/v1/research/rd-projects/{project_id}/transition-check"),
    ApiBindingDef("research:registration-filing:read", "GET", "/api/v1/research/rd-registration-filings"),
    ApiBindingDef("research:stage-deliverable:read", "GET", "/api/v1/research/rd-stage-deliverables"),
    ApiBindingDef("research:stage-deliverable:read", "GET", "/api/v1/research/rd-stage-deliverables/{deliverable_id}"),
    ApiBindingDef(
        "research:stage-deliverable:read", "GET", "/api/v1/research/rd-stage-deliverables/{deliverable_id}/download"
    ),
    ApiBindingDef("research:registration-filing:read", "GET", "/api/v1/research/registration-filings"),
    ApiBindingDef("research:report:read", "GET", "/api/v1/research/reports"),
    ApiBindingDef("research:route:read", "GET", "/api/v1/research/routes"),
    ApiBindingDef("research:route:read", "GET", "/api/v1/research/routes/{route_id}"),
    ApiBindingDef("research:project:read", "GET", "/api/v1/research/stats/overview"),
    ApiBindingDef("research:project:read", "GET", "/api/v1/research/stats/project-progress"),
    ApiBindingDef("research:track:read", "GET", "/api/v1/research/tracks"),
    ApiBindingDef("research:track:read", "GET", "/api/v1/research/tracks/{track_id}"),
    ApiBindingDef("research:track:read", "GET", "/api/v1/research/tracks/{track_id}/conclusion-versions"),
    ApiBindingDef("research:track:read", "GET", "/api/v1/research/tracks/{track_id}/conclusions"),
    ApiBindingDef("research:track:read", "GET", "/api/v1/research/tracks/{track_id}/findings"),
    ApiBindingDef("research:deliverable-template:create", "POST", "/api/v1/research/deliverable-templates"),
    ApiBindingDef("research:optimization:create", "POST", "/api/v1/research/edbo/generate-scope"),
    ApiBindingDef("research:optimization:create", "POST", "/api/v1/research/edbo/optimize"),
    ApiBindingDef("research:experiment-log:create", "POST", "/api/v1/research/experiment-logs"),
    ApiBindingDef("research:report:create", "POST", "/api/v1/research/generate-report"),
    ApiBindingDef("research:ich:create", "POST", "/api/v1/research/ich/analyze"),
    ApiBindingDef("research:ich:create", "POST", "/api/v1/research/ich/q3c/analyze"),
    ApiBindingDef("research:initiation:create", "POST", "/api/v1/research/initiations"),
    ApiBindingDef("research:literature:create", "POST", "/api/v1/research/literature/analyze"),
    ApiBindingDef("research:optimization:create", "POST", "/api/v1/research/optimizations"),
    ApiBindingDef("research:pilot-study:create", "POST", "/api/v1/research/pilot-studies"),
    ApiBindingDef("research:pilot-workflow:create", "POST", "/api/v1/research/pilot/workflow"),
    ApiBindingDef("research:pilot-workflow:approve", "POST", "/api/v1/research/pilot/workflow/{workflow_id}/approve"),
    ApiBindingDef("research:pilot-workflow:submit", "POST", "/api/v1/research/pilot/workflow/{workflow_id}/start"),
    ApiBindingDef("research:pilot-workflow:create", "POST", "/api/v1/research/pilot/workflow/{workflow_id}/upload"),
    ApiBindingDef("research:process-validation:create", "POST", "/api/v1/research/process-validations"),
    ApiBindingDef("research:project:create", "POST", "/api/v1/research/projects"),
    ApiBindingDef("research:project:create", "POST", "/api/v1/research/projects/{project_id}/milestones"),
    ApiBindingDef("research:project:create", "POST", "/api/v1/research/projects/{project_id}/stages"),
    ApiBindingDef("research:project:create", "POST", "/api/v1/research/projects/{project_id}/tracks"),
    ApiBindingDef("research:pilot-study:create", "POST", "/api/v1/research/rd-pilot-studies"),
    ApiBindingDef("research:process-validation:create", "POST", "/api/v1/research/rd-process-validations"),
    ApiBindingDef("research:project:create", "POST", "/api/v1/research/rd-projects"),
    ApiBindingDef("research:project:submit", "POST", "/api/v1/research/rd-projects/{project_id}/transition"),
    ApiBindingDef("research:registration-filing:create", "POST", "/api/v1/research/rd-registration-filings"),
    ApiBindingDef("research:stage-deliverable:create", "POST", "/api/v1/research/rd-stage-deliverables"),
    ApiBindingDef(
        "research:stage-deliverable:create", "POST", "/api/v1/research/rd-stage-deliverables/{deliverable_id}/upload"
    ),
    ApiBindingDef("research:stage-deliverable:create", "POST", "/api/v1/research/rd-stage-deliverables/upload"),
    ApiBindingDef("research:registration-filing:create", "POST", "/api/v1/research/registration-filings"),
    ApiBindingDef("research:report:create", "POST", "/api/v1/research/reports"),
    ApiBindingDef("research:route:create", "POST", "/api/v1/research/routes"),
    ApiBindingDef("research:route:create", "POST", "/api/v1/research/routes/{route_id}/experiments"),
    ApiBindingDef("research:track:create", "POST", "/api/v1/research/tracks/{track_id}/conclusion-versions"),
    ApiBindingDef("research:track:create", "POST", "/api/v1/research/tracks/{track_id}/conclusions"),
    ApiBindingDef("research:track:create", "POST", "/api/v1/research/tracks/{track_id}/findings"),
    ApiBindingDef(
        "research:deliverable-template:update", "PUT", "/api/v1/research/deliverable-templates/{template_id}"
    ),
    ApiBindingDef("research:experiment-log:update", "PUT", "/api/v1/research/experiment-logs/{log_id}"),
    ApiBindingDef("research:route:update", "PUT", "/api/v1/research/experiments/{exp_id}"),
    ApiBindingDef("research:track:update", "PUT", "/api/v1/research/findings/{finding_id}"),
    ApiBindingDef("research:initiation:update", "PUT", "/api/v1/research/initiations/{initiation_id}"),
    ApiBindingDef("research:optimization:update", "PUT", "/api/v1/research/optimizations/{optimization_id}"),
    ApiBindingDef("research:pilot-study:update", "PUT", "/api/v1/research/pilot-studies/{study_id}"),
    ApiBindingDef("research:process-validation:update", "PUT", "/api/v1/research/process-validations/{validation_id}"),
    ApiBindingDef("research:project:update", "PUT", "/api/v1/research/projects/milestones/{milestone_id}"),
    ApiBindingDef("research:project:update", "PUT", "/api/v1/research/projects/stages/{record_id}"),
    ApiBindingDef("research:track:update", "PUT", "/api/v1/research/projects/tracks/{track_id}"),
    ApiBindingDef("research:project:update", "PUT", "/api/v1/research/projects/{project_id}"),
    ApiBindingDef("research:pilot-study:update", "PUT", "/api/v1/research/rd-pilot-studies/{study_id}"),
    ApiBindingDef(
        "research:process-validation:update", "PUT", "/api/v1/research/rd-process-validations/{validation_id}"
    ),
    ApiBindingDef("research:project:update", "PUT", "/api/v1/research/rd-projects/{project_id}"),
    ApiBindingDef("research:registration-filing:update", "PUT", "/api/v1/research/rd-registration-filings/{filing_id}"),
    ApiBindingDef(
        "research:stage-deliverable:update", "PUT", "/api/v1/research/rd-stage-deliverables/{deliverable_id}"
    ),
    ApiBindingDef("research:registration-filing:update", "PUT", "/api/v1/research/registration-filings/{filing_id}"),
    ApiBindingDef("research:report:update", "PUT", "/api/v1/research/reports/{report_id}"),
    ApiBindingDef("research:route:update", "PUT", "/api/v1/research/routes/{route_id}"),
    # ── 研发·反应安全评估（issue #255）────────────────────────────
    ApiBindingDef("research:safety-assessment:read", "GET", "/api/v1/research/safety-assessment/overview"),
    ApiBindingDef(
        "research:safety-assessment:read", "GET", "/api/v1/research/safety-assessment/projects/{project_id}/reactions"
    ),
    ApiBindingDef("research:safety-assessment:create", "POST", "/api/v1/research/safety-assessment/reactions"),
    ApiBindingDef(
        "research:safety-assessment:read", "GET", "/api/v1/research/safety-assessment/reactions/{reaction_id}"
    ),
    ApiBindingDef(
        "research:safety-assessment:update", "PUT", "/api/v1/research/safety-assessment/reactions/{reaction_id}"
    ),
    ApiBindingDef(
        "research:safety-assessment:delete", "DELETE", "/api/v1/research/safety-assessment/reactions/{reaction_id}"
    ),
    ApiBindingDef(
        "research:safety-assessment:create",
        "POST",
        "/api/v1/research/safety-assessment/reactions/{reaction_id}/materials",
    ),
    ApiBindingDef(
        "research:safety-assessment:update",
        "PUT",
        "/api/v1/research/safety-assessment/reactions/{reaction_id}/materials/{material_id}",
    ),
    ApiBindingDef(
        "research:safety-assessment:delete",
        "DELETE",
        "/api/v1/research/safety-assessment/reactions/{reaction_id}/materials/{material_id}",
    ),
    ApiBindingDef(
        "research:safety-assessment:update", "PUT", "/api/v1/research/safety-assessment/reactions/{reaction_id}/thermal"
    ),
    ApiBindingDef(
        "research:safety-assessment:update",
        "POST",
        "/api/v1/research/safety-assessment/reactions/{reaction_id}/files/equation",
    ),
    ApiBindingDef(
        "research:safety-assessment:update",
        "POST",
        "/api/v1/research/safety-assessment/reactions/{reaction_id}/files/thermal-report",
    ),
    ApiBindingDef(
        "research:safety-assessment:update",
        "POST",
        "/api/v1/research/safety-assessment/reactions/{reaction_id}/files/process-description",
    ),
    ApiBindingDef(
        "research:safety-assessment:update",
        "POST",
        "/api/v1/research/safety-assessment/reactions/{reaction_id}/files/sds",
    ),
    ApiBindingDef("research:safety-assessment:read", "GET", "/api/v1/research/safety-assessment/files/download"),
    ApiBindingDef(
        "research:safety-assessment:assess", "POST", "/api/v1/research/safety-assessment/reactions/{reaction_id}/assess"
    ),
    ApiBindingDef("research:safety-assessment:read", "GET", "/api/v1/research/safety-assessment/jobs/{run_id}"),
    ApiBindingDef(
        "research:safety-assessment:read", "GET", "/api/v1/research/safety-assessment/reactions/{reaction_id}/runs"
    ),
    ApiBindingDef("research:safety-assessment:read", "GET", "/api/v1/research/safety-assessment/runs/{run_id}"),
    ApiBindingDef(
        "research:safety-assessment:export",
        "POST",
        "/api/v1/research/safety-assessment/reactions/{reaction_id}/report/export",
    ),
    # 补登 #255 反应安全评估新增接口的绑定（此前只写了 require_permission，未在注册表登记）
    ApiBindingDef(
        "research:safety-assessment:assess",
        "POST",
        "/api/v1/research/safety-assessment/projects/{project_id}/assess-batch",
    ),
    ApiBindingDef(
        "research:safety-assessment:read",
        "POST",
        "/api/v1/research/safety-assessment/projects/{project_id}/report/export",
    ),
    ApiBindingDef(
        "research:safety-assessment:read",
        "GET",
        "/api/v1/research/safety-assessment/reactions/{reaction_id}/sds",
    ),
    ApiBindingDef(
        "research:safety-assessment:update",
        "POST",
        "/api/v1/research/safety-assessment/reactions/{reaction_id}/sds/{file_id}/parse",
    ),
    ApiBindingDef(
        "research:safety-assessment:update",
        "POST",
        "/api/v1/research/safety-assessment/reactions/{reaction_id}/sds/parse-pending",
    ),
    ApiBindingDef(
        "research:safety-assessment:read",
        "GET",
        "/api/v1/research/safety-assessment/reactions/{reaction_id}/thermal/grading",
    ),
    ApiBindingDef(
        "research:safety-assessment:update",
        "POST",
        "/api/v1/research/safety-assessment/reactions/{reaction_id}/thermal/parse-report",
    ),
    ApiBindingDef(
        "research:safety-assessment:update",
        "PUT",
        "/api/v1/research/safety-assessment/reactions/{reaction_id}/thermal-waiver",
    ),
    ApiBindingDef(
        "research:safety-assessment:update",
        "POST",
        "/api/v1/research/safety-assessment/reactions/{reaction_id}/process/extract",
    ),
    ApiBindingDef(
        "research:safety-assessment:update",
        "POST",
        "/api/v1/research/safety-assessment/reactions/{reaction_id}/equation/reparse",
    ),
    ApiBindingDef(
        "research:safety-assessment:update",
        "POST",
        "/api/v1/research/safety-assessment/reactions/{reaction_id}/materials/lookup-cas",
    ),
    ApiBindingDef(
        "research:safety-assessment:read",
        "GET",
        "/api/v1/research/safety-assessment/reactions/{reaction_id}/materials/quantities",
    ),
    ApiBindingDef(
        "research:safety-assessment:update",
        "POST",
        "/api/v1/research/safety-assessment/reactions/{reaction_id}/materials/quantities",
    ),
    ApiBindingDef(
        "research:safety-assessment:read",
        "GET",
        "/api/v1/research/safety-assessment/reactions/{reaction_id}/materials/duplicates",
    ),
    ApiBindingDef(
        "research:safety-assessment:read",
        "GET",
        "/api/v1/research/safety-assessment/reactions/{reaction_id}/overall-rating",
    ),
    ApiBindingDef(
        "research:safety-assessment:read",
        "POST",
        "/api/v1/research/safety-assessment/reactions/{reaction_id}/report/prose",
    ),
    ApiBindingDef(
        "research:safety-assessment:read",
        "GET",
        "/api/v1/research/safety-assessment/reports/exports",
    ),
    ApiBindingDef(
        "research:safety-assessment:update",
        "POST",
        "/api/v1/research/safety-assessment/reports/exports/cleanup",
    ),
    ApiBindingDef(
        "research:safety-assessment:update",
        "DELETE",
        "/api/v1/research/safety-assessment/reports/exports/{export_id}",
    ),
    # 报告母本已并入交付物模板（需求 #255 决策 13）：接口权限沿用 deliverable-template，
    # 旧的 research:safety-assessment:template 权限码保留定义（标废弃），不再绑定接口。
    ApiBindingDef(
        "research:deliverable-template:read", "GET", "/api/v1/research/deliverable-templates/{template_id}/file"
    ),
    ApiBindingDef(
        "research:deliverable-template:update", "POST", "/api/v1/research/deliverable-templates/{template_id}/file"
    ),
    ApiBindingDef(
        "research:deliverable-template:read",
        "GET",
        "/api/v1/research/deliverable-templates/safety-assessment/template",
    ),
    # ── 法规清单（需求 #255 决策 10）：独立权限码 ──
    ApiBindingDef("research:sa-regulatory-list:read", "GET", "/api/v1/research/safety-assessment/regulatory/lists"),
    ApiBindingDef(
        "research:sa-regulatory-list:read",
        "GET",
        "/api/v1/research/safety-assessment/regulatory/lists/{list_id}/hits",
    ),
    # 反应物料的法规命中属于「评估视角」，仍随反应评估的查看权限走
    ApiBindingDef(
        "research:safety-assessment:read",
        "GET",
        "/api/v1/research/safety-assessment/reactions/{reaction_id}/regulatory-hits",
    ),
    ApiBindingDef("research:sa-regulatory-list:read", "GET", "/api/v1/research/safety-assessment/regulatory/template"),
    ApiBindingDef(
        "research:sa-regulatory-list:read", "POST", "/api/v1/research/safety-assessment/regulatory/check-batch"
    ),
    ApiBindingDef(
        "research:sa-regulatory-list:create", "POST", "/api/v1/research/safety-assessment/regulatory/lists/import"
    ),
    ApiBindingDef(
        "research:sa-regulatory-list:create",
        "PUT",
        "/api/v1/research/safety-assessment/regulatory/lists/{list_id}/active",
    ),
    ApiBindingDef(
        "research:sa-regulatory-list:delete", "DELETE", "/api/v1/research/safety-assessment/regulatory/lists/{list_id}"
    ),
    # ── environment / administration / warehouse / procurement 模板端点 ──
    ApiBindingDef("environment:module:read", "GET", "/api/v1/environment"),
    ApiBindingDef("environment:module:read", "GET", "/api/v1/environment/"),
    # ── environment 业务接口 ──
    ApiBindingDef("environment:overview:read", "GET", "/api/v1/environment/overview"),
    ApiBindingDef("environment:overview:read", "GET", "/api/v1/environment/reports/batches"),
    ApiBindingDef("environment:overview:read", "GET", "/api/v1/environment/reports/batches/{batch_id}"),
    ApiBindingDef("environment:gas:upload", "POST", "/api/v1/environment/reports/documents/{doc_id}/retry"),
    ApiBindingDef("environment:overview:read", "GET", "/api/v1/environment/reports/documents/{doc_id}/file"),
    ApiBindingDef("environment:gas:upload", "POST", "/api/v1/environment/gas/upload"),
    ApiBindingDef("environment:gas:read", "GET", "/api/v1/environment/gas/records"),
    ApiBindingDef("environment:gas:read", "GET", "/api/v1/environment/gas/filter-meta"),
    ApiBindingDef("environment:gas:review", "PUT", "/api/v1/environment/gas/records/{record_id}"),
    ApiBindingDef("environment:gas:review", "POST", "/api/v1/environment/gas/records/{record_id}/confirm"),
    ApiBindingDef("environment:gas:review", "POST", "/api/v1/environment/gas/records/batch-confirm"),
    ApiBindingDef("environment:gas:void", "POST", "/api/v1/environment/gas/records/{record_id}/void"),
    ApiBindingDef("environment:gas:export", "GET", "/api/v1/environment/gas/export"),
    ApiBindingDef("environment:gas:read", "GET", "/api/v1/environment/gas/nmhc-summary"),
    ApiBindingDef("environment:water:upload", "POST", "/api/v1/environment/water/upload"),
    ApiBindingDef("environment:water:read", "GET", "/api/v1/environment/water/records"),
    ApiBindingDef("environment:water:read", "GET", "/api/v1/environment/water/filter-meta"),
    ApiBindingDef("environment:water:review", "PUT", "/api/v1/environment/water/records/{record_id}"),
    ApiBindingDef("environment:water:review", "POST", "/api/v1/environment/water/records/{record_id}/confirm"),
    ApiBindingDef("environment:water:review", "POST", "/api/v1/environment/water/records/batch-confirm"),
    ApiBindingDef("environment:water:void", "POST", "/api/v1/environment/water/records/{record_id}/void"),
    ApiBindingDef("environment:water:export", "GET", "/api/v1/environment/water/export"),
    ApiBindingDef("environment:ldar:upload", "POST", "/api/v1/environment/ldar/upload"),
    ApiBindingDef("environment:ldar:read", "GET", "/api/v1/environment/ldar/records"),
    ApiBindingDef("environment:ldar:review", "PUT", "/api/v1/environment/ldar/records/{record_id}"),
    ApiBindingDef("environment:ldar:review", "POST", "/api/v1/environment/ldar/records/{record_id}/confirm"),
    ApiBindingDef("environment:ldar:void", "POST", "/api/v1/environment/ldar/records/{record_id}/void"),
    ApiBindingDef("environment:ldar:export", "GET", "/api/v1/environment/ldar/export"),
    ApiBindingDef("environment:dictionary:read", "GET", "/api/v1/environment/dictionaries"),
    ApiBindingDef("environment:dictionary:write", "POST", "/api/v1/environment/dictionaries"),
    ApiBindingDef("environment:dictionary:write", "PUT", "/api/v1/environment/dictionaries/{alias_id}"),
    ApiBindingDef("environment:dictionary:write", "DELETE", "/api/v1/environment/dictionaries/{alias_id}"),
    ApiBindingDef("environment:hazardous-waste:read", "GET", "/api/v1/environment/hazardous-waste/records"),
    ApiBindingDef("environment:hazardous-waste:write", "POST", "/api/v1/environment/hazardous-waste/records"),
    ApiBindingDef(
        "environment:hazardous-waste:write",
        "PUT",
        "/api/v1/environment/hazardous-waste/records/{record_id}",
    ),
    ApiBindingDef(
        "environment:hazardous-waste:write",
        "POST",
        "/api/v1/environment/hazardous-waste/records/{record_id}/confirm",
    ),
    ApiBindingDef(
        "environment:hazardous-waste:void",
        "POST",
        "/api/v1/environment/hazardous-waste/records/{record_id}/void",
    ),
    ApiBindingDef("environment:hazardous-waste:read", "GET", "/api/v1/environment/hazardous-waste/sync-status"),
    ApiBindingDef("environment:hazardous-waste:sync", "POST", "/api/v1/environment/hazardous-waste/sync-trigger"),
    ApiBindingDef("environment:hazardous-waste:export", "GET", "/api/v1/environment/hazardous-waste/export"),
    ApiBindingDef("environment:activated-carbon:read", "GET", "/api/v1/environment/activated-carbon/records"),
    ApiBindingDef("environment:activated-carbon:write", "POST", "/api/v1/environment/activated-carbon/records"),
    ApiBindingDef(
        "environment:activated-carbon:write",
        "PUT",
        "/api/v1/environment/activated-carbon/records/{record_id}",
    ),
    ApiBindingDef(
        "environment:activated-carbon:write",
        "POST",
        "/api/v1/environment/activated-carbon/records/{record_id}/replace",
    ),
    ApiBindingDef(
        "environment:activated-carbon:void",
        "POST",
        "/api/v1/environment/activated-carbon/records/{record_id}/void",
    ),
    ApiBindingDef(
        "environment:activated-carbon:read",
        "GET",
        "/api/v1/environment/activated-carbon/records/{record_id}/histories",
    ),
    ApiBindingDef("environment:activated-carbon:write", "POST", "/api/v1/environment/activated-carbon/reminders/run"),
    ApiBindingDef("environment:activated-carbon:export", "GET", "/api/v1/environment/activated-carbon/export"),
    ApiBindingDef("environment:monitoring-plan:read", "GET", "/api/v1/environment/monitoring-plan/template"),
    ApiBindingDef("environment:monitoring-plan:upload", "POST", "/api/v1/environment/monitoring-plan/upload"),
    ApiBindingDef("environment:monitoring-plan:read", "GET", "/api/v1/environment/monitoring-plan/matrix"),
    ApiBindingDef("environment:monitoring-plan:export", "GET", "/api/v1/environment/monitoring-plan/export-pending"),
    ApiBindingDef("administration:module:read", "GET", "/api/v1/administration"),
    ApiBindingDef("administration:module:read", "GET", "/api/v1/administration/"),
    # ── administration 业务接口 ──
    # 车辆管理已下线，相关绑定随之移除（见 ADMINISTRATION_PERMISSIONS 注释）
    ApiBindingDef("warehouse:module:read", "GET", "/api/v1/warehouse"),
    ApiBindingDef("warehouse:module:read", "GET", "/api/v1/warehouse/"),
    ApiBindingDef("procurement:module:read", "GET", "/api/v1/procurement"),
    ApiBindingDef("procurement:module:read", "GET", "/api/v1/procurement/"),
    ApiBindingDef("safety:module:read", "GET", "/api/v1/safety"),
    ApiBindingDef("safety:module:read", "GET", "/api/v1/safety/"),
    # 飞书长连接的查询/重启属于运维动作，不随模块粗码下发
    ApiBindingDef("safety:feishu:manage", "GET", "/api/v1/safety/feishu/ws/status"),
    ApiBindingDef("safety:feishu:manage", "POST", "/api/v1/safety/feishu/ws/restart"),
    # ── safety 各资源读写接口（按 permission_map.resolve_code 生成）──
    ApiBindingDef("safety:accident:read", "GET", "/api/v1/safety/accidents"),
    ApiBindingDef("safety:accident:manage", "POST", "/api/v1/safety/accidents"),
    ApiBindingDef("safety:accident:manage", "DELETE", "/api/v1/safety/accidents/{accident_id}"),
    ApiBindingDef("safety:accident:read", "GET", "/api/v1/safety/accidents/{accident_id}"),
    ApiBindingDef("safety:accident:manage", "PUT", "/api/v1/safety/accidents/{accident_id}"),
    ApiBindingDef("safety:accident:manage", "POST", "/api/v1/safety/accidents/{accident_id}/close"),
    ApiBindingDef("safety:accident:manage", "POST", "/api/v1/safety/accidents/{accident_id}/investigate"),
    ApiBindingDef("safety:accident:manage", "POST", "/api/v1/safety/accidents/{accident_id}/resolve"),
    ApiBindingDef("safety:accident:manage", "POST", "/api/v1/safety/accidents/{accident_id}/start-capa"),
    ApiBindingDef("safety:accident:manage", "POST", "/api/v1/safety/accidents/{accident_id}/verify-capa"),
    ApiBindingDef("safety:ai-workflow-config:read", "GET", "/api/v1/safety/ai-workflow-configs"),
    ApiBindingDef("safety:ai-workflow-config:manage", "POST", "/api/v1/safety/ai-workflow-configs"),
    ApiBindingDef(
        "safety:ai-workflow-config:manage",
        "POST",
        "/api/v1/safety/ai-workflow-configs/attachments/from-knowledge",
    ),
    ApiBindingDef("safety:ai-workflow-config:manage", "POST", "/api/v1/safety/ai-workflow-configs/attachments/upload"),
    ApiBindingDef(
        "safety:ai-workflow-config:manage",
        "DELETE",
        "/api/v1/safety/ai-workflow-configs/attachments/{attachment_id}",
    ),
    ApiBindingDef(
        "safety:ai-workflow-config:read",
        "GET",
        "/api/v1/safety/ai-workflow-configs/attachments/{attachment_id}/preview",
    ),
    ApiBindingDef("safety:ai-workflow-config:manage", "DELETE", "/api/v1/safety/ai-workflow-configs/{config_id}"),
    ApiBindingDef("safety:ai-workflow-config:read", "GET", "/api/v1/safety/ai-workflow-configs/{config_id}"),
    ApiBindingDef("safety:ai-workflow-config:manage", "PUT", "/api/v1/safety/ai-workflow-configs/{config_id}"),
    ApiBindingDef("safety:check:read", "GET", "/api/v1/safety/checks"),
    ApiBindingDef("safety:check:manage", "POST", "/api/v1/safety/checks"),
    ApiBindingDef("safety:check:manage", "DELETE", "/api/v1/safety/checks/{check_id}"),
    ApiBindingDef("safety:check:read", "GET", "/api/v1/safety/checks/{check_id}"),
    ApiBindingDef("safety:check:manage", "PUT", "/api/v1/safety/checks/{check_id}"),
    ApiBindingDef("safety:check:manage", "POST", "/api/v1/safety/checks/{check_id}/confirm"),
    ApiBindingDef("safety:check:manage", "POST", "/api/v1/safety/checks/{check_id}/review"),
    ApiBindingDef("safety:check:manage", "POST", "/api/v1/safety/checks/{check_id}/submit"),
    ApiBindingDef("safety:contractor:read", "GET", "/api/v1/safety/contractors"),
    ApiBindingDef("safety:contractor:manage", "POST", "/api/v1/safety/contractors"),
    ApiBindingDef("safety:contractor:manage", "DELETE", "/api/v1/safety/contractors/{contractor_id}"),
    ApiBindingDef("safety:contractor:read", "GET", "/api/v1/safety/contractors/{contractor_id}"),
    ApiBindingDef("safety:contractor:manage", "PUT", "/api/v1/safety/contractors/{contractor_id}"),
    ApiBindingDef("safety:contractor:manage", "POST", "/api/v1/safety/contractors/{contractor_id}/activate"),
    ApiBindingDef("safety:contractor:manage", "POST", "/api/v1/safety/contractors/{contractor_id}/blacklist"),
    ApiBindingDef("safety:contractor:manage", "POST", "/api/v1/safety/contractors/{contractor_id}/update-training"),
    ApiBindingDef("safety:contractor:read", "GET", "/api/v1/safety/contractors/{contractor_id}/work-records"),
    ApiBindingDef("safety:contractor:manage", "POST", "/api/v1/safety/contractors/{contractor_id}/work-records"),
    ApiBindingDef(
        "safety:contractor:manage",
        "DELETE",
        "/api/v1/safety/contractors/{contractor_id}/work-records/{record_id}",
    ),
    ApiBindingDef(
        "safety:contractor:manage",
        "PUT",
        "/api/v1/safety/contractors/{contractor_id}/work-records/{record_id}",
    ),
    ApiBindingDef(
        "safety:contractor:manage",
        "POST",
        "/api/v1/safety/contractors/{contractor_id}/work-records/{record_id}/evaluate",
    ),
    ApiBindingDef("safety:daily-risk-report:read", "GET", "/api/v1/safety/daily-risk-reports"),
    ApiBindingDef("safety:daily-risk-report:manage", "POST", "/api/v1/safety/daily-risk-reports"),
    ApiBindingDef("safety:daily-risk-report:manage", "DELETE", "/api/v1/safety/daily-risk-reports/{report_id}"),
    ApiBindingDef("safety:daily-risk-report:read", "GET", "/api/v1/safety/daily-risk-reports/{report_id}"),
    ApiBindingDef("safety:daily-risk-report:manage", "PUT", "/api/v1/safety/daily-risk-reports/{report_id}"),
    ApiBindingDef("safety:daily-risk-report:manage", "POST", "/api/v1/safety/daily-risk-reports/{report_id}/approve"),
    ApiBindingDef("safety:daily-risk-report:manage", "POST", "/api/v1/safety/daily-risk-reports/{report_id}/reject"),
    ApiBindingDef("safety:daily-risk-report:manage", "POST", "/api/v1/safety/daily-risk-reports/{report_id}/submit"),
    ApiBindingDef("safety:ehs-change:read", "GET", "/api/v1/safety/ehs-changes"),
    ApiBindingDef("safety:ehs-change:manage", "POST", "/api/v1/safety/ehs-changes"),
    ApiBindingDef("safety:ehs-change:manage", "DELETE", "/api/v1/safety/ehs-changes/{change_id}"),
    ApiBindingDef("safety:ehs-change:read", "GET", "/api/v1/safety/ehs-changes/{change_id}"),
    ApiBindingDef("safety:ehs-change:manage", "PUT", "/api/v1/safety/ehs-changes/{change_id}"),
    ApiBindingDef("safety:ehs-change:manage", "PUT", "/api/v1/safety/ehs-changes/{change_id}/action-items/{index}"),
    ApiBindingDef("safety:ehs-change:manage", "POST", "/api/v1/safety/ehs-changes/{change_id}/approve"),
    ApiBindingDef("safety:ehs-change:manage", "POST", "/api/v1/safety/ehs-changes/{change_id}/cancel"),
    ApiBindingDef("safety:ehs-change:manage", "POST", "/api/v1/safety/ehs-changes/{change_id}/close"),
    ApiBindingDef("safety:ehs-change:manage", "POST", "/api/v1/safety/ehs-changes/{change_id}/commission"),
    ApiBindingDef("safety:ehs-change:manage", "PUT", "/api/v1/safety/ehs-changes/{change_id}/pssr-checklist"),
    ApiBindingDef("safety:ehs-change:manage", "POST", "/api/v1/safety/ehs-changes/{change_id}/reject"),
    ApiBindingDef("safety:ehs-change:manage", "POST", "/api/v1/safety/ehs-changes/{change_id}/risk-assessments"),
    ApiBindingDef("safety:ehs-change:manage", "POST", "/api/v1/safety/ehs-changes/{change_id}/start-implementation"),
    ApiBindingDef("safety:ehs-change:manage", "POST", "/api/v1/safety/ehs-changes/{change_id}/submit"),
    ApiBindingDef("safety:ehs-change:manage", "PUT", "/api/v1/safety/ehs-changes/{change_id}/verification"),
    ApiBindingDef("safety:module:read", "GET", "/api/v1/safety/enums"),
    ApiBindingDef("safety:module:read", "GET", "/api/v1/safety/files/{file_path}"),
    ApiBindingDef("safety:hazard-identification:read", "GET", "/api/v1/safety/hazard-identifications"),
    ApiBindingDef("safety:hazard-identification:manage", "POST", "/api/v1/safety/hazard-identifications"),
    ApiBindingDef("safety:hazard-identification:manage", "POST", "/api/v1/safety/hazard-identifications/batch"),
    ApiBindingDef("safety:hazard-identification:read", "POST", "/api/v1/safety/hazard-identifications/export-jobs"),
    ApiBindingDef(
        "safety:hazard-identification:read", "GET", "/api/v1/safety/hazard-identifications/export-jobs/{job_id}"
    ),
    ApiBindingDef(
        "safety:hazard-identification:read",
        "GET",
        "/api/v1/safety/hazard-identifications/export-jobs/{job_id}/download",
    ),
    ApiBindingDef("safety:hazard-identification:read", "GET", "/api/v1/safety/hazard-identifications/ledger-stats"),
    ApiBindingDef("safety:hazard-identification:read", "POST", "/api/v1/safety/hazard-identifications/parse-query"),
    ApiBindingDef("safety:hazard-identification:read", "GET", "/api/v1/safety/hazard-identifications/risk-options"),
    ApiBindingDef("safety:hazard-identification:read", "GET", "/api/v1/safety/hazard-identifications/stats"),
    ApiBindingDef("safety:hazard-identification:manage", "DELETE", "/api/v1/safety/hazard-identifications/{hid}"),
    ApiBindingDef("safety:hazard-identification:read", "GET", "/api/v1/safety/hazard-identifications/{hid}"),
    ApiBindingDef("safety:hazard-identification:manage", "PUT", "/api/v1/safety/hazard-identifications/{hid}"),
    ApiBindingDef("safety:hazard-identification:manage", "POST", "/api/v1/safety/hazard-identifications/{hid}/review"),
    ApiBindingDef(
        "safety:hazard-identification:manage",
        "POST",
        "/api/v1/safety/hazard-identifications/{hid}/run-script",
    ),
    ApiBindingDef("safety:hazard-identification:manage", "POST", "/api/v1/safety/hazard-identifications/{hid}/submit"),
    ApiBindingDef("safety:hazard-identification:manage", "POST", "/api/v1/safety/hazard-identifications/{hid}/upload"),
    ApiBindingDef("safety:equipment-facility-hazard:read", "GET", "/api/v1/safety/equipment-facility-hazards"),
    ApiBindingDef("safety:equipment-facility-hazard:manage", "POST", "/api/v1/safety/equipment-facility-hazards"),
    # 台账导出改为「异步任务 + 轮询 + 下载」（见 backend/AGENTS.md「异步任务」的 5 秒红线）：
    # 旧同步导出 GET .../export 已删除，其只读绑定由语义只读的 POST .../export-jobs 承接
    ApiBindingDef(
        "safety:equipment-facility-hazard:read", "POST", "/api/v1/safety/equipment-facility-hazards/export-jobs"
    ),
    ApiBindingDef(
        "safety:equipment-facility-hazard:read", "GET", "/api/v1/safety/equipment-facility-hazards/{hazard_id}"
    ),
    ApiBindingDef(
        "safety:equipment-facility-hazard:manage", "PUT", "/api/v1/safety/equipment-facility-hazards/{hazard_id}"
    ),
    ApiBindingDef(
        "safety:equipment-facility-hazard:manage", "DELETE", "/api/v1/safety/equipment-facility-hazards/{hazard_id}"
    ),
    ApiBindingDef("safety:work-activity-hazard:read", "GET", "/api/v1/safety/work-activity-hazards"),
    ApiBindingDef("safety:work-activity-hazard:manage", "POST", "/api/v1/safety/work-activity-hazards"),
    # 同上：台账导出改异步任务，只读提交端点承接原 GET .../export 的 read 绑定
    ApiBindingDef("safety:work-activity-hazard:read", "POST", "/api/v1/safety/work-activity-hazards/export-jobs"),
    ApiBindingDef("safety:work-activity-hazard:read", "GET", "/api/v1/safety/work-activity-hazards/{hazard_id}"),
    ApiBindingDef("safety:work-activity-hazard:manage", "PUT", "/api/v1/safety/work-activity-hazards/{hazard_id}"),
    ApiBindingDef("safety:work-activity-hazard:manage", "DELETE", "/api/v1/safety/work-activity-hazards/{hazard_id}"),
    ApiBindingDef("safety:module:read", "GET", "/api/v1/safety/enums/risk-grading"),
    # 异步导出任务的状态轮询与产物下载端点（与上方 export-jobs 配套，均为只读）
    ApiBindingDef("safety:module:read", "GET", "/api/v1/safety/jobs/{job_id}"),
    ApiBindingDef("safety:module:read", "GET", "/api/v1/safety/jobs/{job_id}/download"),
    ApiBindingDef("safety:hazard:read", "GET", "/api/v1/safety/hazard-categories"),
    ApiBindingDef("safety:hazard-category:manage", "POST", "/api/v1/safety/hazard-categories"),
    ApiBindingDef("safety:hazard-category:manage", "DELETE", "/api/v1/safety/hazard-categories/{category_id}"),
    ApiBindingDef("safety:hazard-category:manage", "PUT", "/api/v1/safety/hazard-categories/{category_id}"),
    ApiBindingDef("safety:hazard:read", "GET", "/api/v1/safety/hazards"),
    ApiBindingDef("safety:hazard:manage", "POST", "/api/v1/safety/hazards"),
    ApiBindingDef("safety:hazard:read", "GET", "/api/v1/safety/hazards/catch-up/diagnose"),
    ApiBindingDef("safety:hazard:read", "GET", "/api/v1/safety/hazards/department-leader"),
    ApiBindingDef("safety:hazard:read", "GET", "/api/v1/safety/hazards/department-safety-officer"),
    ApiBindingDef("safety:hazard:read", "GET", "/api/v1/safety/hazards/stats"),
    ApiBindingDef("safety:hazard:manage", "DELETE", "/api/v1/safety/hazards/{hazard_id}"),
    ApiBindingDef("safety:hazard:read", "GET", "/api/v1/safety/hazards/{hazard_id}"),
    ApiBindingDef("safety:hazard:manage", "PUT", "/api/v1/safety/hazards/{hazard_id}"),
    ApiBindingDef("safety:hazard:manage", "POST", "/api/v1/safety/hazards/{hazard_id}/ai/run/{script_number}"),
    ApiBindingDef(
        "safety:hazard:manage",
        "POST",
        "/api/v1/safety/hazards/{hazard_id}/rectification/notify-rectification",
    ),
    ApiBindingDef("safety:hazard:manage", "POST", "/api/v1/safety/hazards/{hazard_id}/rectification/notify-reviewer"),
    ApiBindingDef("safety:hazard:manage", "POST", "/api/v1/safety/hazards/{hazard_id}/rectification/reply"),
    ApiBindingDef("safety:hazard:manage", "POST", "/api/v1/safety/hazards/{hazard_id}/rectification/review"),
    ApiBindingDef("safety:hazard:manage", "POST", "/api/v1/safety/hazards/{hazard_id}/rectification/rework"),
    ApiBindingDef("safety:hazard:manage", "POST", "/api/v1/safety/hazards/{hazard_id}/rectification/start"),
    ApiBindingDef("safety:hazard:manage", "POST", "/api/v1/safety/hazards/{hazard_id}/rectification/verify-level"),
    ApiBindingDef("safety:hazard:manage", "POST", "/api/v1/safety/hazards/{hazard_id}/upload-photo"),
    ApiBindingDef("safety:hazard:manage", "POST", "/api/v1/safety/hazards/{hazard_id}/upload-rectification-photo"),
    ApiBindingDef("safety:knowledge-article:read", "GET", "/api/v1/safety/knowledge-articles"),
    ApiBindingDef("safety:knowledge-article:manage", "POST", "/api/v1/safety/knowledge-articles"),
    ApiBindingDef("safety:knowledge-article:manage", "POST", "/api/v1/safety/knowledge-articles/batch-import"),
    ApiBindingDef("safety:knowledge-article:manage", "DELETE", "/api/v1/safety/knowledge-articles/{article_id}"),
    ApiBindingDef("safety:knowledge-article:read", "GET", "/api/v1/safety/knowledge-articles/{article_id}"),
    ApiBindingDef("safety:knowledge-article:manage", "PUT", "/api/v1/safety/knowledge-articles/{article_id}"),
    ApiBindingDef("safety:knowledge-article:manage", "POST", "/api/v1/safety/knowledge-articles/{article_id}/archive"),
    ApiBindingDef(
        "safety:knowledge-article:manage",
        "POST",
        "/api/v1/safety/knowledge-articles/{article_id}/generate-card",
    ),
    ApiBindingDef(
        "safety:knowledge-article:read",
        "GET",
        "/api/v1/safety/knowledge-articles/ppt-jobs/{job_id}",
    ),
    ApiBindingDef(
        "safety:knowledge-article:manage",
        "POST",
        "/api/v1/safety/knowledge-articles/{article_id}/generate-ppt",
    ),
    ApiBindingDef(
        "safety:knowledge-article:manage",
        "POST",
        "/api/v1/safety/knowledge-articles/{article_id}/generate-summary",
    ),
    ApiBindingDef("safety:knowledge-article:read", "GET", "/api/v1/safety/knowledge-articles/{article_id}/ppt-history"),
    ApiBindingDef("safety:knowledge-article:manage", "POST", "/api/v1/safety/knowledge-articles/{article_id}/publish"),
    ApiBindingDef("safety:knowledge-article:manage", "POST", "/api/v1/safety/knowledge-articles/{article_id}/upload"),
    ApiBindingDef("safety:knowledge-graph:read", "GET", "/api/v1/safety/knowledge-graph/edges"),
    ApiBindingDef("safety:knowledge-graph:read", "GET", "/api/v1/safety/knowledge-graph/expand"),
    ApiBindingDef("safety:knowledge-graph:read", "GET", "/api/v1/safety/knowledge-graph/full-graph"),
    ApiBindingDef("safety:knowledge-graph:manage", "POST", "/api/v1/safety/knowledge-graph/generate"),
    ApiBindingDef("safety:knowledge-graph:read", "GET", "/api/v1/safety/knowledge-graph/nodes"),
    ApiBindingDef("safety:knowledge-graph:read", "GET", "/api/v1/safety/knowledge-graph/search"),
    ApiBindingDef("safety:oh-hazard-monitor:read", "GET", "/api/v1/safety/oh-hazard-monitors"),
    ApiBindingDef("safety:oh-hazard-monitor:manage", "POST", "/api/v1/safety/oh-hazard-monitors"),
    ApiBindingDef("safety:oh-hazard-monitor:manage", "DELETE", "/api/v1/safety/oh-hazard-monitors/{monitor_id}"),
    ApiBindingDef("safety:oh-hazard-monitor:read", "GET", "/api/v1/safety/oh-hazard-monitors/{monitor_id}"),
    ApiBindingDef("safety:oh-hazard-monitor:manage", "PUT", "/api/v1/safety/oh-hazard-monitors/{monitor_id}"),
    ApiBindingDef(
        "safety:oh-hazard-monitor:manage",
        "POST",
        "/api/v1/safety/oh-hazard-monitors/{monitor_id}/abnormality-records",
    ),
    ApiBindingDef(
        "safety:oh-hazard-monitor:manage",
        "PUT",
        "/api/v1/safety/oh-hazard-monitors/{monitor_id}/abnormality-records/{index}",
    ),
    ApiBindingDef("safety:oh-hazard-monitor:manage", "POST", "/api/v1/safety/oh-hazard-monitors/{monitor_id}/complete"),
    ApiBindingDef(
        "safety:oh-hazard-monitor:manage",
        "POST",
        "/api/v1/safety/oh-hazard-monitors/{monitor_id}/detection-results",
    ),
    ApiBindingDef(
        "safety:oh-hazard-monitor:manage",
        "DELETE",
        "/api/v1/safety/oh-hazard-monitors/{monitor_id}/detection-results/{index}",
    ),
    ApiBindingDef(
        "safety:oh-hazard-monitor:manage",
        "PUT",
        "/api/v1/safety/oh-hazard-monitors/{monitor_id}/detection-results/{index}",
    ),
    ApiBindingDef("safety:oh-hazard-monitor:manage", "POST", "/api/v1/safety/oh-hazard-monitors/{monitor_id}/start"),
    ApiBindingDef("safety:oh-hazard-monitor:manage", "POST", "/api/v1/safety/oh-hazard-monitors/{monitor_id}/verify"),
    ApiBindingDef("safety:oh-health-exam:read", "GET", "/api/v1/safety/oh-health-exams"),
    ApiBindingDef("safety:oh-health-exam:manage", "POST", "/api/v1/safety/oh-health-exams"),
    ApiBindingDef("safety:oh-health-exam:manage", "DELETE", "/api/v1/safety/oh-health-exams/{exam_id}"),
    ApiBindingDef("safety:oh-health-exam:read", "GET", "/api/v1/safety/oh-health-exams/{exam_id}"),
    ApiBindingDef("safety:oh-health-exam:manage", "PUT", "/api/v1/safety/oh-health-exams/{exam_id}"),
    ApiBindingDef(
        "safety:oh-health-exam:manage",
        "POST",
        "/api/v1/safety/oh-health-exams/{exam_id}/abnormality-records",
    ),
    ApiBindingDef(
        "safety:oh-health-exam:manage",
        "PUT",
        "/api/v1/safety/oh-health-exams/{exam_id}/abnormality-records/{index}",
    ),
    ApiBindingDef("safety:oh-health-exam:manage", "POST", "/api/v1/safety/oh-health-exams/{exam_id}/archive"),
    ApiBindingDef("safety:oh-health-exam:manage", "POST", "/api/v1/safety/oh-health-exams/{exam_id}/complete"),
    ApiBindingDef("safety:oh-health-exam:manage", "PUT", "/api/v1/safety/oh-health-exams/{exam_id}/conclusion"),
    ApiBindingDef("safety:oh-health-exam:manage", "POST", "/api/v1/safety/oh-health-exams/{exam_id}/exam-items"),
    ApiBindingDef(
        "safety:oh-health-exam:manage",
        "DELETE",
        "/api/v1/safety/oh-health-exams/{exam_id}/exam-items/{index}",
    ),
    ApiBindingDef("safety:oh-health-exam:manage", "PUT", "/api/v1/safety/oh-health-exams/{exam_id}/exam-items/{index}"),
    ApiBindingDef("safety:oh-health-exam:manage", "POST", "/api/v1/safety/oh-health-exams/{exam_id}/start"),
    ApiBindingDef("safety:regulation:read", "GET", "/api/v1/safety/regulations"),
    ApiBindingDef("safety:regulation:manage", "POST", "/api/v1/safety/regulations"),
    ApiBindingDef("safety:regulation:manage", "POST", "/api/v1/safety/regulations/generate"),
    ApiBindingDef("safety:regulation:manage", "DELETE", "/api/v1/safety/regulations/{regulation_id}"),
    ApiBindingDef("safety:regulation:read", "GET", "/api/v1/safety/regulations/{regulation_id}"),
    ApiBindingDef("safety:regulation:manage", "PUT", "/api/v1/safety/regulations/{regulation_id}"),
    ApiBindingDef("safety:regulation:read", "GET", "/api/v1/safety/regulations/{regulation_id}/content"),
    ApiBindingDef("safety:regulation:manage", "PUT", "/api/v1/safety/regulations/{regulation_id}/content"),
    ApiBindingDef("safety:regulation:read", "POST", "/api/v1/safety/regulations/{regulation_id}/export"),
    ApiBindingDef("safety:regulation:manage", "POST", "/api/v1/safety/regulations/{regulation_id}/revise"),
    ApiBindingDef("safety:regulation:read", "GET", "/api/v1/safety/regulations/{regulation_id}/stages"),
    ApiBindingDef("safety:regulation:manage", "POST", "/api/v1/safety/regulations/{regulation_id}/upload"),
    ApiBindingDef("safety:regulation-revision:read", "GET", "/api/v1/safety/revisions"),
    ApiBindingDef("safety:regulation-revision:manage", "POST", "/api/v1/safety/revisions"),
    ApiBindingDef("safety:regulation-revision:manage", "DELETE", "/api/v1/safety/revisions/{revision_id}"),
    ApiBindingDef("safety:regulation-revision:read", "GET", "/api/v1/safety/revisions/{revision_id}"),
    ApiBindingDef("safety:regulation-revision:manage", "PUT", "/api/v1/safety/revisions/{revision_id}"),
    ApiBindingDef("safety:regulation-revision:manage", "POST", "/api/v1/safety/revisions/{revision_id}/ai-confirm"),
    ApiBindingDef("safety:regulation-revision:manage", "POST", "/api/v1/safety/revisions/{revision_id}/ai-generate"),
    ApiBindingDef("safety:regulation-revision:manage", "POST", "/api/v1/safety/revisions/{revision_id}/identify-scope"),
    ApiBindingDef(
        "safety:regulation-revision:manage",
        "POST",
        "/api/v1/safety/revisions/{revision_id}/manual-complete",
    ),
    ApiBindingDef("safety:scheduled-task:read", "GET", "/api/v1/safety/scheduled-tasks"),
    ApiBindingDef("safety:scheduled-task:manage", "POST", "/api/v1/safety/scheduled-tasks"),
    ApiBindingDef("safety:scheduled-task:read", "GET", "/api/v1/safety/scheduled-tasks/data-source-options"),
    ApiBindingDef("safety:scheduled-task:read", "GET", "/api/v1/safety/scheduled-tasks/feishu-chats"),
    ApiBindingDef("safety:scheduled-task:read", "POST", "/api/v1/safety/scheduled-tasks/preview-card"),
    ApiBindingDef("safety:scheduled-task:manage", "DELETE", "/api/v1/safety/scheduled-tasks/{task_id}"),
    ApiBindingDef("safety:scheduled-task:read", "GET", "/api/v1/safety/scheduled-tasks/{task_id}"),
    ApiBindingDef("safety:scheduled-task:manage", "PUT", "/api/v1/safety/scheduled-tasks/{task_id}"),
    ApiBindingDef("safety:scheduled-task:read", "GET", "/api/v1/safety/scheduled-tasks/{task_id}/logs"),
    ApiBindingDef("safety:scheduled-task:manage", "POST", "/api/v1/safety/scheduled-tasks/{task_id}/run"),
    ApiBindingDef("safety:scheduled-task:manage", "POST", "/api/v1/safety/scheduled-tasks/{task_id}/toggle"),
    ApiBindingDef("safety:special-operation-ledger:read", "GET", "/api/v1/safety/special-operation-ledger"),
    ApiBindingDef(
        "safety:special-operation-ledger:read", "POST", "/api/v1/safety/special-operation-ledger/export-jobs"
    ),
    ApiBindingDef(
        "safety:special-operation-ledger:read",
        "GET",
        "/api/v1/safety/special-operation-ledger/export-jobs/{job_id}",
    ),
    ApiBindingDef(
        "safety:special-operation-ledger:read",
        "GET",
        "/api/v1/safety/special-operation-ledger/export-jobs/{job_id}/download",
    ),
    ApiBindingDef(
        "safety:special-operation-ledger:read",
        "POST",
        "/api/v1/safety/special-operation-ledger/parse-query",
    ),
    ApiBindingDef("safety:special-operation-ledger:read", "GET", "/api/v1/safety/special-operation-ledger/stats"),
    ApiBindingDef("safety:special-operation-permit:read", "GET", "/api/v1/safety/special-operation-permits"),
    ApiBindingDef("safety:special-operation-permit:manage", "POST", "/api/v1/safety/special-operation-permits"),
    ApiBindingDef(
        "safety:special-operation-permit:manage",
        "DELETE",
        "/api/v1/safety/special-operation-permits/{permit_id}",
    ),
    ApiBindingDef(
        "safety:special-operation-permit:read",
        "GET",
        "/api/v1/safety/special-operation-permits/{permit_id}",
    ),
    ApiBindingDef(
        "safety:special-operation-permit:manage",
        "PUT",
        "/api/v1/safety/special-operation-permits/{permit_id}",
    ),
    ApiBindingDef(
        "safety:special-operation-permit:manage",
        "POST",
        "/api/v1/safety/special-operation-permits/{permit_id}/approve",
    ),
    ApiBindingDef(
        "safety:special-operation-permit:manage",
        "POST",
        "/api/v1/safety/special-operation-permits/{permit_id}/archive",
    ),
    ApiBindingDef(
        "safety:special-operation-permit:manage",
        "POST",
        "/api/v1/safety/special-operation-permits/{permit_id}/complete",
    ),
    ApiBindingDef(
        "safety:special-operation-permit:manage",
        "POST",
        "/api/v1/safety/special-operation-permits/{permit_id}/reject",
    ),
    ApiBindingDef(
        "safety:special-operation-permit:manage",
        "POST",
        "/api/v1/safety/special-operation-permits/{permit_id}/start",
    ),
    ApiBindingDef(
        "safety:special-operation-permit:manage",
        "POST",
        "/api/v1/safety/special-operation-permits/{permit_id}/submit",
    ),
    ApiBindingDef("safety:special-operation-personnel:read", "GET", "/api/v1/safety/special-operation-personnel"),
    ApiBindingDef("safety:special-operation-personnel:manage", "POST", "/api/v1/safety/special-operation-personnel"),
    ApiBindingDef(
        "safety:special-operation-personnel:manage",
        "DELETE",
        "/api/v1/safety/special-operation-personnel/{personnel_id}",
    ),
    ApiBindingDef(
        "safety:special-operation-personnel:read",
        "GET",
        "/api/v1/safety/special-operation-personnel/{personnel_id}",
    ),
    ApiBindingDef(
        "safety:special-operation-personnel:manage",
        "PUT",
        "/api/v1/safety/special-operation-personnel/{personnel_id}",
    ),
    ApiBindingDef("safety:special-operation-report:read", "GET", "/api/v1/safety/special-operation-reports"),
    ApiBindingDef("safety:special-operation-report:manage", "POST", "/api/v1/safety/special-operation-reports"),
    ApiBindingDef(
        "safety:special-operation-report:manage",
        "DELETE",
        "/api/v1/safety/special-operation-reports/{report_id}",
    ),
    ApiBindingDef(
        "safety:special-operation-report:read",
        "GET",
        "/api/v1/safety/special-operation-reports/{report_id}",
    ),
    ApiBindingDef(
        "safety:special-operation-report:manage",
        "PUT",
        "/api/v1/safety/special-operation-reports/{report_id}",
    ),
    ApiBindingDef(
        "safety:special-operation-report:manage",
        "POST",
        "/api/v1/safety/special-operation-reports/{report_id}/approve",
    ),
    ApiBindingDef(
        "safety:special-operation-report:manage",
        "PUT",
        "/api/v1/safety/special-operation-reports/{report_id}/critical",
    ),
    ApiBindingDef(
        "safety:special-operation-report:manage",
        "POST",
        "/api/v1/safety/special-operation-reports/{report_id}/reject",
    ),
    ApiBindingDef(
        "safety:special-operation-report:manage",
        "POST",
        "/api/v1/safety/special-operation-reports/{report_id}/submit",
    ),
    ApiBindingDef("safety:training-certificate:read", "GET", "/api/v1/safety/training-certificates"),
    ApiBindingDef("safety:training-certificate:read", "GET", "/api/v1/safety/training-certificates/expiring"),
    ApiBindingDef("safety:training-record:manage", "DELETE", "/api/v1/safety/training-records/{record_id}"),
    ApiBindingDef("safety:training-record:manage", "PUT", "/api/v1/safety/training-records/{record_id}"),
    ApiBindingDef("safety:training:read", "GET", "/api/v1/safety/trainings"),
    ApiBindingDef("safety:training:manage", "POST", "/api/v1/safety/trainings"),
    ApiBindingDef("safety:training:manage", "DELETE", "/api/v1/safety/trainings/{training_id}"),
    ApiBindingDef("safety:training:read", "GET", "/api/v1/safety/trainings/{training_id}"),
    ApiBindingDef("safety:training:manage", "PUT", "/api/v1/safety/trainings/{training_id}"),
    ApiBindingDef("safety:training:manage", "POST", "/api/v1/safety/trainings/{training_id}/complete"),
    ApiBindingDef("safety:training:read", "GET", "/api/v1/safety/trainings/{training_id}/records"),
    ApiBindingDef("safety:training:manage", "POST", "/api/v1/safety/trainings/{training_id}/records"),
    ApiBindingDef("safety:training:manage", "POST", "/api/v1/safety/trainings/{training_id}/start"),
    ApiBindingDef("energy:module:read", "GET", "/api/v1/energy"),
    ApiBindingDef("energy:module:read", "GET", "/api/v1/energy/"),
    # ── warehouse 业务接口 ──
    ApiBindingDef("warehouse:raw-material:read", "GET", "/api/v1/warehouse/raw-materials"),
    ApiBindingDef("warehouse:packaging-material:read", "GET", "/api/v1/warehouse/packaging-materials"),
    ApiBindingDef("warehouse:product:read", "GET", "/api/v1/warehouse/products"),
    ApiBindingDef("warehouse:feishu-config:read", "GET", "/api/v1/warehouse/feishu-config"),
    ApiBindingDef("warehouse:feishu-config:update", "PUT", "/api/v1/warehouse/feishu-config"),
    ApiBindingDef("warehouse:feishu-config:create", "POST", "/api/v1/warehouse/feishu-config/test"),
    ApiBindingDef("warehouse:feishu-table:read", "GET", "/api/v1/warehouse/feishu/tables"),
    ApiBindingDef("warehouse:feishu-table:create", "POST", "/api/v1/warehouse/feishu/tables/refresh"),
    ApiBindingDef("warehouse:feishu-table:update", "POST", "/api/v1/warehouse/feishu/tables/enabled/batch"),
    ApiBindingDef("warehouse:feishu-table:update", "PATCH", "/api/v1/warehouse/feishu/tables/{table_id}/enabled"),
    ApiBindingDef("warehouse:feishu-table:submit", "POST", "/api/v1/warehouse/feishu/tables/{table_id}/sync"),
    ApiBindingDef("warehouse:feishu-record:read", "GET", "/api/v1/warehouse/feishu/tables/{table_id}/records"),
    ApiBindingDef("warehouse:feishu-record:read", "GET", "/api/v1/warehouse/feishu/domains/{business_domain}/records"),
    ApiBindingDef("warehouse:feishu-ws:read", "GET", "/api/v1/warehouse/feishu/ws/status"),
    ApiBindingDef("warehouse:feishu-ws:submit", "POST", "/api/v1/warehouse/feishu/ws/restart"),
    ApiBindingDef("warehouse:tanker-rule:read", "GET", "/api/v1/warehouse/inbound/tanker-rules"),
    ApiBindingDef("warehouse:tanker-rule:create", "POST", "/api/v1/warehouse/inbound/tanker-rules"),
    ApiBindingDef("warehouse:tanker-rule:update", "PUT", "/api/v1/warehouse/inbound/tanker-rules/{rule_id}"),
    ApiBindingDef("warehouse:tanker-rule:delete", "DELETE", "/api/v1/warehouse/inbound/tanker-rules/{rule_id}"),
    ApiBindingDef("warehouse:inbound:read", "GET", "/api/v1/warehouse/inbound/raw-materials"),
    ApiBindingDef("warehouse:tanker:read", "GET", "/api/v1/warehouse/inbound/tankers"),
    ApiBindingDef("warehouse:inbound:read", "GET", "/api/v1/warehouse/inbound/sync/logs"),
    ApiBindingDef("warehouse:inbound:read", "GET", "/api/v1/warehouse/inbound/sync/logs/latest"),
    ApiBindingDef("warehouse:inbound:submit", "POST", "/api/v1/warehouse/inbound/sync/excel-to-feishu"),
    ApiBindingDef("warehouse:inbound:submit", "POST", "/api/v1/warehouse/inbound/sync/feishu-to-inbound"),
    ApiBindingDef("warehouse:material-master:read", "GET", "/api/v1/warehouse/inbound/materials"),
    ApiBindingDef("warehouse:material-master:create", "POST", "/api/v1/warehouse/inbound/materials"),
    ApiBindingDef("warehouse:material-master:update", "PUT", "/api/v1/warehouse/inbound/materials/{material_id}"),
    ApiBindingDef("warehouse:material-master:delete", "DELETE", "/api/v1/warehouse/inbound/materials/{material_id}"),
    ApiBindingDef("warehouse:material-master:create", "POST", "/api/v1/warehouse/inbound/materials/ocr"),
    ApiBindingDef("warehouse:material-master:create", "GET", "/api/v1/warehouse/inbound/materials/ocr/{job_id}"),
    # ── procurement 业务接口 ──
    ApiBindingDef("procurement:invoice:create", "POST", "/api/v1/procurement/invoices/recognize"),
    ApiBindingDef("procurement:supplier:read", "GET", "/api/v1/procurement/suppliers"),
    ApiBindingDef("procurement:supplier:create", "POST", "/api/v1/procurement/suppliers/import"),
    ApiBindingDef("procurement:invoice-record:read", "GET", "/api/v1/procurement/invoices/recognition-records"),
    ApiBindingDef(
        "procurement:invoice-record:delete", "DELETE", "/api/v1/procurement/invoices/recognition-records/{record_id}"
    ),
    ApiBindingDef(
        "procurement:invoice-record:delete", "POST", "/api/v1/procurement/invoices/recognition-records/batch-delete"
    ),
    ApiBindingDef("procurement:purchase-order:read", "GET", "/api/v1/procurement/purchase-orders"),
    ApiBindingDef("procurement:purchase-order:export", "GET", "/api/v1/procurement/purchase-orders/export"),
    ApiBindingDef("procurement:purchase-request:read", "GET", "/api/v1/procurement/purchase-requests"),
    ApiBindingDef("procurement:purchase-request:create", "POST", "/api/v1/procurement/purchase-requests"),
    ApiBindingDef("procurement:purchase-request:read", "GET", "/api/v1/procurement/purchase-requests/{request_id}"),
    ApiBindingDef("procurement:purchase-request:update", "PUT", "/api/v1/procurement/purchase-requests/{request_id}"),
    ApiBindingDef(
        "procurement:purchase-request:submit", "POST", "/api/v1/procurement/purchase-requests/{request_id}/submit"
    ),
    ApiBindingDef(
        "procurement:purchase-request:approve", "POST", "/api/v1/procurement/purchase-requests/{request_id}/approve"
    ),
    ApiBindingDef(
        "procurement:purchase-request:submit", "POST", "/api/v1/procurement/purchase-requests/{request_id}/reject"
    ),
    ApiBindingDef("procurement:contract:read", "GET", "/api/v1/procurement/contracts"),
    ApiBindingDef("procurement:contract:read", "GET", "/api/v1/procurement/contracts/templates/{category}"),
    ApiBindingDef("procurement:contract:create", "POST", "/api/v1/procurement/contracts/generate"),
    ApiBindingDef("procurement:contract:read", "GET", "/api/v1/procurement/contracts/{contract_id}"),
    ApiBindingDef("procurement:contract:read", "GET", "/api/v1/procurement/contracts/{contract_id}/file"),
    # ── energy 业务接口 ──
    ApiBindingDef("energy:platform:read", "GET", "/api/v1/energy/platforms"),
    ApiBindingDef("energy:overview:read", "GET", "/api/v1/energy/overview"),
    ApiBindingDef("energy:sync:create", "POST", "/api/v1/energy/sync/bitable"),
    ApiBindingDef("energy:sync:create", "POST", "/api/v1/energy/sync/bitable/workshops"),
    ApiBindingDef("energy:sync:create", "POST", "/api/v1/energy/sync/bitable/monthly"),
    ApiBindingDef("energy:sync:create", "POST", "/api/v1/energy/sync/bitable/cross-import"),
    ApiBindingDef("energy:sync:create", "POST", "/api/v1/energy/sync/bitable/daily-import"),
    ApiBindingDef("energy:job:read", "GET", "/api/v1/energy/jobs/{job_id}"),
    ApiBindingDef("energy:target:create", "POST", "/api/v1/energy/targets"),
    ApiBindingDef("energy:target:read", "GET", "/api/v1/energy/targets/{workshop_id}/{target_month}"),
    ApiBindingDef("energy:target:update", "PUT", "/api/v1/energy/targets/{target_id}"),
    ApiBindingDef("energy:analysis:create", "POST", "/api/v1/energy/ai-analysis-v2"),
    ApiBindingDef("energy:job:read", "GET", "/api/v1/energy/ai-analysis-v2/jobs/{job_id}"),
    # devices
    ApiBindingDef("energy:device:read", "GET", "/api/v1/energy/devices"),
    ApiBindingDef("energy:device:create", "POST", "/api/v1/energy/devices"),
    ApiBindingDef("energy:device:read", "GET", "/api/v1/energy/devices/{config_id}"),
    ApiBindingDef("energy:device:update", "PUT", "/api/v1/energy/devices/{config_id}"),
    ApiBindingDef("energy:device:delete", "DELETE", "/api/v1/energy/devices/{config_id}"),
    # data
    ApiBindingDef("energy:data:read", "GET", "/api/v1/energy/data"),
    ApiBindingDef("energy:data:read", "GET", "/api/v1/energy/data/statistics"),
    # collect
    ApiBindingDef("energy:collect:read", "GET", "/api/v1/energy/collect/logs"),
    ApiBindingDef("energy:collect:read", "GET", "/api/v1/energy/collect/logs/{log_id}/detail"),
    ApiBindingDef("energy:collect:create", "POST", "/api/v1/energy/collect/trigger"),
    # alert rules
    ApiBindingDef("energy:alert-rule:read", "GET", "/api/v1/energy/alerts/rules"),
    ApiBindingDef("energy:alert-rule:create", "POST", "/api/v1/energy/alerts/rules"),
    ApiBindingDef("energy:alert-rule:read", "GET", "/api/v1/energy/alerts/rules/{rule_id}"),
    ApiBindingDef("energy:alert-rule:update", "PUT", "/api/v1/energy/alerts/rules/{rule_id}"),
    ApiBindingDef("energy:alert-rule:delete", "DELETE", "/api/v1/energy/alerts/rules/{rule_id}"),
    # alert records
    ApiBindingDef("energy:alert-record:read", "GET", "/api/v1/energy/alerts/records"),
    ApiBindingDef("energy:alert-record:update", "PUT", "/api/v1/energy/alerts/records/{record_id}/process"),
    # workshops
    ApiBindingDef("energy:workshop:read", "GET", "/api/v1/energy/workshops"),
    ApiBindingDef("energy:workshop:create", "POST", "/api/v1/energy/workshops"),
    ApiBindingDef("energy:workshop:read", "GET", "/api/v1/energy/workshops/{workshop_id}"),
    ApiBindingDef("energy:workshop:update", "PUT", "/api/v1/energy/workshops/{workshop_id}"),
    ApiBindingDef("energy:workshop:delete", "DELETE", "/api/v1/energy/workshops/{workshop_id}"),
    # monthly
    ApiBindingDef("energy:monthly-record:read", "GET", "/api/v1/energy/monthly"),
    ApiBindingDef("energy:monthly-record:create", "POST", "/api/v1/energy/monthly"),
    ApiBindingDef("energy:monthly-record:create", "POST", "/api/v1/energy/monthly/batch"),
    ApiBindingDef("energy:monthly-record:read", "GET", "/api/v1/energy/monthly/summary"),
    ApiBindingDef("energy:monthly-record:read", "GET", "/api/v1/energy/monthly/{record_id}"),
    ApiBindingDef("energy:monthly-record:delete", "DELETE", "/api/v1/energy/monthly/{record_id}"),
    ApiBindingDef("energy:monthly-record:create", "POST", "/api/v1/energy/monthly/import/feishu"),
    ApiBindingDef("energy:monthly-record:create", "GET", "/api/v1/energy/monthly/import-jobs/{job_id}"),
    # ── equipment ──
    ApiBindingDef("equipment:equipment:read", "GET", "/api/v1/equipment/categories"),
    ApiBindingDef("equipment:equipment:read", "GET", "/api/v1/equipment/categories/{category_id}"),
    ApiBindingDef("equipment:equipment:update", "PUT", "/api/v1/equipment/categories/{category_id}"),
    ApiBindingDef("equipment:equipment:delete", "DELETE", "/api/v1/equipment/categories/{category_id}"),
    ApiBindingDef("equipment:equipment:read", "GET", "/api/v1/equipment/departments"),
    ApiBindingDef("equipment:equipment:create", "POST", "/api/v1/equipment/equipments"),
    ApiBindingDef("equipment:equipment:read", "GET", "/api/v1/equipment/equipments"),
    ApiBindingDef("equipment:equipment:delete", "POST", "/api/v1/equipment/equipments/batch-delete"),
    ApiBindingDef("equipment:batch-import:create", "POST", "/api/v1/equipment/equipments/import"),
    ApiBindingDef("equipment:batch-import:create", "POST", "/api/v1/equipment/equipments/import/batch"),
    ApiBindingDef("equipment:batch-import:create", "POST", "/api/v1/equipment/equipments/import/preview"),
    ApiBindingDef("equipment:batch-import:read", "GET", "/api/v1/equipment/equipments/import/template"),
    ApiBindingDef("equipment:equipment:read", "GET", "/api/v1/equipment/equipments/statistics"),
    ApiBindingDef("equipment:equipment:read", "GET", "/api/v1/equipment/equipments/{equipment_id}"),
    ApiBindingDef("equipment:equipment:update", "PUT", "/api/v1/equipment/equipments/{equipment_id}"),
    ApiBindingDef("equipment:equipment:delete", "DELETE", "/api/v1/equipment/equipments/{equipment_id}"),
    ApiBindingDef("equipment:inspection:read", "GET", "/api/v1/equipment/inspection/history"),
    ApiBindingDef("equipment:inspection:read", "GET", "/api/v1/equipment/inspection/history/{task_id}"),
    ApiBindingDef("equipment:inspection:read", "GET", "/api/v1/equipment/inspection/photos/{photo_id}/file"),
    ApiBindingDef("equipment:inspection:create", "POST", "/api/v1/equipment/inspection/routes"),
    ApiBindingDef("equipment:inspection:read", "GET", "/api/v1/equipment/inspection/routes"),
    ApiBindingDef("equipment:inspection:read", "GET", "/api/v1/equipment/inspection/routes/{route_id}"),
    ApiBindingDef("equipment:inspection:update", "PUT", "/api/v1/equipment/inspection/routes/{route_id}"),
    ApiBindingDef("equipment:inspection:delete", "DELETE", "/api/v1/equipment/inspection/routes/{route_id}"),
    ApiBindingDef("equipment:inspection:create", "POST", "/api/v1/equipment/inspection/routes/{route_id}/locations"),
    ApiBindingDef("equipment:inspection:read", "GET", "/api/v1/equipment/inspection/routes/{route_id}/schedules"),
    ApiBindingDef("equipment:inspection:create", "POST", "/api/v1/equipment/inspection/routes/{route_id}/schedules"),
    ApiBindingDef(
        "equipment:inspection:update", "PUT", "/api/v1/equipment/inspection/routes/{route_id}/schedules/{schedule_id}"
    ),
    ApiBindingDef(
        "equipment:inspection:delete",
        "DELETE",
        "/api/v1/equipment/inspection/routes/{route_id}/schedules/{schedule_id}",
    ),
    ApiBindingDef("equipment:inspection:create", "POST", "/api/v1/equipment/inspection/tasks"),
    ApiBindingDef("equipment:inspection:read", "GET", "/api/v1/equipment/inspection/tasks"),
    ApiBindingDef("equipment:inspection:read", "GET", "/api/v1/equipment/inspection/tasks/{task_id}"),
    ApiBindingDef("equipment:inspection:manage", "PUT", "/api/v1/equipment/inspection/tasks/{task_id}/close"),
    ApiBindingDef("equipment:inspection:manage", "PUT", "/api/v1/equipment/inspection/tasks/{task_id}/complete"),
    ApiBindingDef(
        "equipment:inspection:create",
        "POST",
        "/api/v1/equipment/inspection/tasks/{task_id}/equipments/{equipment_id}/ai-analyze",
    ),
    ApiBindingDef(
        "equipment:inspection:create",
        "GET",
        "/api/v1/equipment/inspection/tasks/{task_id}/equipments/{equipment_id}/ai-analyze/jobs/{job_id}",
    ),
    ApiBindingDef(
        "equipment:inspection:create",
        "POST",
        "/api/v1/equipment/inspection/tasks/{task_id}/equipments/{equipment_id}/check",
    ),
    ApiBindingDef(
        "equipment:inspection:create",
        "POST",
        "/api/v1/equipment/inspection/tasks/{task_id}/equipments/{equipment_id}/photos",
    ),
    ApiBindingDef("equipment:inspection:create", "POST", "/api/v1/equipment/inspection/tasks/{task_id}/photos"),
    ApiBindingDef("equipment:inspection:read", "GET", "/api/v1/equipment/inspection/tasks/{task_id}/photos"),
    ApiBindingDef(
        "equipment:inspection:delete", "DELETE", "/api/v1/equipment/inspection/tasks/{task_id}/photos/{photo_id}"
    ),
    ApiBindingDef("equipment:inspection:manage", "POST", "/api/v1/equipment/inspection/tasks/{task_id}/route-check"),
    ApiBindingDef("equipment:inspection:manage", "PUT", "/api/v1/equipment/inspection/tasks/{task_id}/start"),
    ApiBindingDef("equipment:equipment:create", "POST", "/api/v1/equipment/locations"),
    ApiBindingDef("equipment:equipment:read", "GET", "/api/v1/equipment/locations"),
    ApiBindingDef("equipment:equipment:read", "GET", "/api/v1/equipment/locations/{location_id}"),
    ApiBindingDef("equipment:equipment:update", "PUT", "/api/v1/equipment/locations/{location_id}"),
    ApiBindingDef("equipment:equipment:delete", "DELETE", "/api/v1/equipment/locations/{location_id}"),
    ApiBindingDef("equipment:calibration:create", "POST", "/api/v1/equipment/maintenance/calibration/plans"),
    ApiBindingDef("equipment:calibration:read", "GET", "/api/v1/equipment/maintenance/calibration/plans"),
    ApiBindingDef("equipment:calibration:read", "GET", "/api/v1/equipment/maintenance/calibration/plans/overdue"),
    ApiBindingDef("equipment:calibration:read", "GET", "/api/v1/equipment/maintenance/calibration/plans/{plan_id}"),
    ApiBindingDef("equipment:calibration:update", "PUT", "/api/v1/equipment/maintenance/calibration/plans/{plan_id}"),
    ApiBindingDef(
        "equipment:calibration:delete", "DELETE", "/api/v1/equipment/maintenance/calibration/plans/{plan_id}"
    ),
    ApiBindingDef("equipment:calibration:create", "POST", "/api/v1/equipment/maintenance/calibration/records"),
    ApiBindingDef("equipment:calibration:read", "GET", "/api/v1/equipment/maintenance/calibration/records"),
    ApiBindingDef("equipment:calibration:read", "GET", "/api/v1/equipment/maintenance/calibration/records/{record_id}"),
    ApiBindingDef("equipment:maintenance-config:read", "GET", "/api/v1/equipment/maintenance/config/claim-timeout"),
    ApiBindingDef("equipment:maintenance-config:update", "PUT", "/api/v1/equipment/maintenance/config/claim-timeout"),
    ApiBindingDef("equipment:inspection-template:create", "POST", "/api/v1/equipment/maintenance/inspection-templates"),
    ApiBindingDef("equipment:inspection-template:read", "GET", "/api/v1/equipment/maintenance/inspection-templates"),
    ApiBindingDef(
        "equipment:inspection-template:create",
        "POST",
        "/api/v1/equipment/maintenance/inspection-templates/complete/{work_order_id}",
    ),
    ApiBindingDef(
        "equipment:inspection-template:update",
        "PUT",
        "/api/v1/equipment/maintenance/inspection-templates/items/{item_id}",
    ),
    ApiBindingDef(
        "equipment:inspection-template:delete",
        "DELETE",
        "/api/v1/equipment/maintenance/inspection-templates/items/{item_id}",
    ),
    ApiBindingDef(
        "equipment:inspection-template:read", "GET", "/api/v1/equipment/maintenance/inspection-templates/{template_id}"
    ),
    ApiBindingDef(
        "equipment:inspection-template:update",
        "PUT",
        "/api/v1/equipment/maintenance/inspection-templates/{template_id}",
    ),
    ApiBindingDef(
        "equipment:inspection-template:delete",
        "DELETE",
        "/api/v1/equipment/maintenance/inspection-templates/{template_id}",
    ),
    ApiBindingDef(
        "equipment:inspection-template:create",
        "POST",
        "/api/v1/equipment/maintenance/inspection-templates/{template_id}/items",
    ),
    ApiBindingDef("equipment:maintenance-plan:create", "POST", "/api/v1/equipment/maintenance/plans"),
    ApiBindingDef("equipment:maintenance-plan:read", "GET", "/api/v1/equipment/maintenance/plans"),
    ApiBindingDef("equipment:maintenance-plan:read", "GET", "/api/v1/equipment/maintenance/plans/overdue"),
    ApiBindingDef("equipment:maintenance-plan:read", "GET", "/api/v1/equipment/maintenance/plans/{plan_id}"),
    ApiBindingDef("equipment:maintenance-plan:update", "PUT", "/api/v1/equipment/maintenance/plans/{plan_id}"),
    ApiBindingDef("equipment:maintenance-plan:delete", "DELETE", "/api/v1/equipment/maintenance/plans/{plan_id}"),
    ApiBindingDef("equipment:maintenance-staff:read", "GET", "/api/v1/equipment/maintenance/staff/all-users"),
    ApiBindingDef("equipment:maintenance-staff:read", "GET", "/api/v1/equipment/maintenance/staff/maintainers"),
    ApiBindingDef("equipment:work-order:create", "POST", "/api/v1/equipment/maintenance/work-orders"),
    ApiBindingDef("equipment:work-order:read", "GET", "/api/v1/equipment/maintenance/work-orders"),
    ApiBindingDef("equipment:work-order:read", "GET", "/api/v1/equipment/maintenance/work-orders/statistics"),
    ApiBindingDef("equipment:work-order:update", "PUT", "/api/v1/equipment/maintenance/work-orders/{work_order_id}"),
    ApiBindingDef("equipment:work-order:read", "GET", "/api/v1/equipment/maintenance/work-orders/{work_order_id}"),
    ApiBindingDef(
        "equipment:work-order:manage", "PUT", "/api/v1/equipment/maintenance/work-orders/{work_order_id}/assign"
    ),
    ApiBindingDef(
        "equipment:work-order:update", "PUT", "/api/v1/equipment/maintenance/work-orders/{work_order_id}/claim"
    ),
    ApiBindingDef(
        "equipment:work-order:manage", "PUT", "/api/v1/equipment/maintenance/work-orders/{work_order_id}/close"
    ),
    ApiBindingDef(
        "equipment:work-order:manage", "PUT", "/api/v1/equipment/maintenance/work-orders/{work_order_id}/complete"
    ),
    ApiBindingDef(
        "equipment:work-order:create", "POST", "/api/v1/equipment/maintenance/work-orders/{work_order_id}/images"
    ),
    ApiBindingDef(
        "equipment:work-order:read", "GET", "/api/v1/equipment/maintenance/work-orders/{work_order_id}/images"
    ),
    ApiBindingDef(
        "equipment:work-order:delete",
        "DELETE",
        "/api/v1/equipment/maintenance/work-orders/{work_order_id}/images/{image_id}",
    ),
    ApiBindingDef(
        "equipment:work-order:read",
        "GET",
        "/api/v1/equipment/maintenance/work-orders/{work_order_id}/images/{image_id}/file",
    ),
    ApiBindingDef(
        "equipment:work-order:create", "POST", "/api/v1/equipment/maintenance/work-orders/{work_order_id}/materials"
    ),
    ApiBindingDef(
        "equipment:work-order:read", "GET", "/api/v1/equipment/maintenance/work-orders/{work_order_id}/materials"
    ),
    ApiBindingDef(
        "equipment:work-order:manage", "PUT", "/api/v1/equipment/maintenance/work-orders/{work_order_id}/start"
    ),
    ApiBindingDef(
        "equipment:work-order:manage", "PUT", "/api/v1/equipment/maintenance/work-orders/{work_order_id}/verify"
    ),
    ApiBindingDef("equipment:personnel:create", "POST", "/api/v1/equipment/personnel"),
    ApiBindingDef("equipment:personnel:read", "GET", "/api/v1/equipment/personnel"),
    ApiBindingDef("equipment:personnel:read", "GET", "/api/v1/equipment/personnel/candidates"),
    ApiBindingDef("equipment:personnel:create", "POST", "/api/v1/equipment/personnel/refresh-feishu"),
    ApiBindingDef("equipment:personnel:create", "POST", "/api/v1/equipment/personnel/roles"),
    ApiBindingDef("equipment:personnel:read", "GET", "/api/v1/equipment/personnel/roles"),
    ApiBindingDef("equipment:personnel:read", "GET", "/api/v1/equipment/personnel/roles/{role_id}"),
    ApiBindingDef("equipment:personnel:update", "PUT", "/api/v1/equipment/personnel/roles/{role_id}"),
    ApiBindingDef("equipment:personnel:delete", "DELETE", "/api/v1/equipment/personnel/roles/{role_id}"),
    ApiBindingDef("equipment:personnel:read", "GET", "/api/v1/equipment/personnel/{personnel_id}"),
    ApiBindingDef("equipment:personnel:update", "PUT", "/api/v1/equipment/personnel/{personnel_id}"),
    ApiBindingDef("equipment:personnel:delete", "DELETE", "/api/v1/equipment/personnel/{personnel_id}"),
    ApiBindingDef("equipment:personnel:create", "POST", "/api/v1/equipment/personnel/{personnel_id}/categories"),
    ApiBindingDef("equipment:personnel:update", "PUT", "/api/v1/equipment/personnel/{personnel_id}/categories"),
    ApiBindingDef("equipment:personnel:create", "POST", "/api/v1/equipment/personnel/{personnel_id}/roles"),
    ApiBindingDef("equipment:personnel:update", "PUT", "/api/v1/equipment/personnel/{personnel_id}/roles"),
    ApiBindingDef("equipment:spare-part:create", "POST", "/api/v1/equipment/spare-parts"),
    ApiBindingDef("equipment:spare-part:read", "GET", "/api/v1/equipment/spare-parts"),
    ApiBindingDef("equipment:spare-part:read", "GET", "/api/v1/equipment/spare-parts/stock/warnings"),
    ApiBindingDef("equipment:spare-part:read", "GET", "/api/v1/equipment/spare-parts/{spare_part_id}"),
    ApiBindingDef("equipment:spare-part:update", "PUT", "/api/v1/equipment/spare-parts/{spare_part_id}"),
    ApiBindingDef("equipment:spare-part:delete", "DELETE", "/api/v1/equipment/spare-parts/{spare_part_id}"),
    ApiBindingDef("equipment:spare-part:read", "GET", "/api/v1/equipment/spare-parts/{spare_part_id}/stock"),
    ApiBindingDef("equipment:spare-part:create", "POST", "/api/v1/equipment/spare-parts/{spare_part_id}/stock/adjust"),
    ApiBindingDef("equipment:spare-part:create", "POST", "/api/v1/equipment/spare-parts/{spare_part_id}/stock/inbound"),
    # failure-codes (dynamic f-string routes, 3 groups × 5 CRUD)
    ApiBindingDef("equipment:failure-code:create", "POST", "/api/v1/equipment/maintenance/failure-codes/symptoms"),
    ApiBindingDef("equipment:failure-code:read", "GET", "/api/v1/equipment/maintenance/failure-codes/symptoms"),
    ApiBindingDef(
        "equipment:failure-code:read", "GET", "/api/v1/equipment/maintenance/failure-codes/symptoms/{code_id}"
    ),
    ApiBindingDef(
        "equipment:failure-code:update", "PUT", "/api/v1/equipment/maintenance/failure-codes/symptoms/{code_id}"
    ),
    ApiBindingDef(
        "equipment:failure-code:delete", "DELETE", "/api/v1/equipment/maintenance/failure-codes/symptoms/{code_id}"
    ),
    ApiBindingDef("equipment:failure-code:create", "POST", "/api/v1/equipment/maintenance/failure-codes/causes"),
    ApiBindingDef("equipment:failure-code:read", "GET", "/api/v1/equipment/maintenance/failure-codes/causes"),
    ApiBindingDef("equipment:failure-code:read", "GET", "/api/v1/equipment/maintenance/failure-codes/causes/{code_id}"),
    ApiBindingDef(
        "equipment:failure-code:update", "PUT", "/api/v1/equipment/maintenance/failure-codes/causes/{code_id}"
    ),
    ApiBindingDef(
        "equipment:failure-code:delete", "DELETE", "/api/v1/equipment/maintenance/failure-codes/causes/{code_id}"
    ),
    ApiBindingDef("equipment:failure-code:create", "POST", "/api/v1/equipment/maintenance/failure-codes/actions"),
    ApiBindingDef("equipment:failure-code:read", "GET", "/api/v1/equipment/maintenance/failure-codes/actions"),
    ApiBindingDef(
        "equipment:failure-code:read", "GET", "/api/v1/equipment/maintenance/failure-codes/actions/{code_id}"
    ),
    ApiBindingDef(
        "equipment:failure-code:update", "PUT", "/api/v1/equipment/maintenance/failure-codes/actions/{code_id}"
    ),
    ApiBindingDef(
        "equipment:failure-code:delete", "DELETE", "/api/v1/equipment/maintenance/failure-codes/actions/{code_id}"
    ),
    # ── registration ──
    ApiBindingDef("registration:authorization-letter:read", "GET", "/api/v1/registration/authorization-letters"),
    ApiBindingDef(
        "registration:authorization-letter:create", "POST", "/api/v1/registration/authorization-letters/generate"
    ),
    ApiBindingDef(
        "registration:authorization-letter:read", "GET", "/api/v1/registration/authorization-letters/products"
    ),
    ApiBindingDef(
        "registration:authorization-letter:read", "GET", "/api/v1/registration/authorization-letters/filter-options"
    ),
    ApiBindingDef(
        "registration:authorization-letter:read",
        "GET",
        "/api/v1/registration/authorization-letters/{letter_id}/trails",
    ),
    ApiBindingDef(
        "registration:authorization-letter:read", "GET", "/api/v1/registration/authorization-letters/{letter_id}"
    ),
    ApiBindingDef(
        "registration:authorization-letter:delete", "DELETE", "/api/v1/registration/authorization-letters/{letter_id}"
    ),
    ApiBindingDef(
        "registration:authorization-letter:read",
        "GET",
        "/api/v1/registration/authorization-letters/{letter_id}/download",
    ),
    ApiBindingDef(
        "registration:authorization-letter:read",
        "GET",
        "/api/v1/registration/authorization-letters/{letter_id}/download-url",
    ),
    ApiBindingDef("registration:certificate:read", "GET", "/api/v1/registration/certificates"),
    ApiBindingDef("registration:certificate:create", "POST", "/api/v1/registration/certificates"),
    ApiBindingDef("registration:certificate:read", "GET", "/api/v1/registration/certificates/{certificate_id}"),
    ApiBindingDef("registration:certificate:update", "PUT", "/api/v1/registration/certificates/{certificate_id}"),
    ApiBindingDef("registration:certificate:delete", "DELETE", "/api/v1/registration/certificates/{certificate_id}"),
    ApiBindingDef("registration:dashboard:read", "GET", "/api/v1/registration/dashboard/summary"),
    ApiBindingDef("registration:drug:read", "GET", "/api/v1/registration/drugs"),
    ApiBindingDef("registration:drug:create", "POST", "/api/v1/registration/drugs"),
    ApiBindingDef("registration:drug:read", "GET", "/api/v1/registration/drugs/nodes"),
    ApiBindingDef("registration:drug:read", "GET", "/api/v1/registration/drugs/{drug_id}/prediction"),
    ApiBindingDef("registration:drug:read", "GET", "/api/v1/registration/drugs/{drug_id}"),
    ApiBindingDef("registration:drug:update", "PUT", "/api/v1/registration/drugs/{drug_id}"),
    ApiBindingDef("registration:drug:delete", "DELETE", "/api/v1/registration/drugs/{drug_id}"),
    ApiBindingDef("registration:holiday:read", "GET", "/api/v1/registration/holidays"),
    ApiBindingDef("registration:holiday:create", "POST", "/api/v1/registration/holidays"),
    ApiBindingDef("registration:holiday:update", "PUT", "/api/v1/registration/holidays/{holiday_id}"),
    ApiBindingDef("registration:holiday:delete", "DELETE", "/api/v1/registration/holidays/{holiday_id}"),
    ApiBindingDef("registration:approval-record:read", "GET", "/api/v1/registration/ledger/copp-certificates"),
    ApiBindingDef("registration:approval-record:create", "POST", "/api/v1/registration/ledger/copp-certificates"),
    ApiBindingDef("registration:approval-record:read", "GET", "/api/v1/registration/ledger/copp-certificates/export"),
    ApiBindingDef(
        "registration:approval-record:create", "POST", "/api/v1/registration/ledger/copp-certificates/import"
    ),
    ApiBindingDef("registration:approval-record:read", "GET", "/api/v1/registration/ledger/domestic-approvals"),
    ApiBindingDef("registration:approval-record:create", "POST", "/api/v1/registration/ledger/domestic-approvals"),
    ApiBindingDef("registration:approval-record:read", "GET", "/api/v1/registration/ledger/domestic-approvals/export"),
    ApiBindingDef(
        "registration:approval-record:create", "POST", "/api/v1/registration/ledger/domestic-approvals/import"
    ),
    ApiBindingDef("registration:approval-record:read", "GET", "/api/v1/registration/ledger/international-reviews"),
    ApiBindingDef("registration:approval-record:create", "POST", "/api/v1/registration/ledger/international-reviews"),
    ApiBindingDef(
        "registration:approval-record:read", "GET", "/api/v1/registration/ledger/international-reviews/export"
    ),
    ApiBindingDef(
        "registration:approval-record:create", "POST", "/api/v1/registration/ledger/international-reviews/import"
    ),
    ApiBindingDef("registration:approval-record:read", "GET", "/api/v1/registration/ledger/overseas-approvals"),
    ApiBindingDef("registration:approval-record:create", "POST", "/api/v1/registration/ledger/overseas-approvals"),
    ApiBindingDef("registration:approval-record:read", "GET", "/api/v1/registration/ledger/overseas-approvals/export"),
    ApiBindingDef(
        "registration:approval-record:create", "POST", "/api/v1/registration/ledger/overseas-approvals/import"
    ),
    ApiBindingDef("registration:approval-record:read", "GET", "/api/v1/registration/ledger/reviewing"),
    ApiBindingDef("registration:approval-record:read", "GET", "/api/v1/registration/ledger/summary"),
    ApiBindingDef("registration:approval-record:read", "GET", "/api/v1/registration/ledger/wc-certificates"),
    ApiBindingDef("registration:approval-record:create", "POST", "/api/v1/registration/ledger/wc-certificates"),
    ApiBindingDef("registration:approval-record:read", "GET", "/api/v1/registration/ledger/wc-certificates/export"),
    ApiBindingDef("registration:approval-record:create", "POST", "/api/v1/registration/ledger/wc-certificates/import"),
    ApiBindingDef("registration:project:read", "GET", "/api/v1/registration/projects"),
    ApiBindingDef("registration:project:create", "POST", "/api/v1/registration/projects"),
    ApiBindingDef("registration:project:read", "GET", "/api/v1/registration/projects/kpi"),
    ApiBindingDef("registration:project:read", "GET", "/api/v1/registration/projects/{project_id}"),
    ApiBindingDef("registration:project:update", "PUT", "/api/v1/registration/projects/{project_id}"),
    ApiBindingDef("registration:project:delete", "DELETE", "/api/v1/registration/projects/{project_id}"),
    ApiBindingDef("registration:project:read", "GET", "/api/v1/registration/projects/{project_id}/logs"),
    ApiBindingDef("registration:project:update", "POST", "/api/v1/registration/projects/{project_id}/logs"),
    ApiBindingDef("registration:project:update", "POST", "/api/v1/registration/projects/{project_id}/stage"),
    ApiBindingDef("registration:reference-standard:read", "GET", "/api/v1/registration/reference-standards"),
    ApiBindingDef(
        "registration:reference-standard:create", "POST", "/api/v1/registration/reference-standards/generate"
    ),
    ApiBindingDef(
        "registration:reference-standard:create", "POST", "/api/v1/registration/reference-standards/parse-coa"
    ),
    ApiBindingDef(
        "registration:reference-standard:read", "GET", "/api/v1/registration/reference-standards/{record_id}"
    ),
    ApiBindingDef(
        "registration:reference-standard:delete", "DELETE", "/api/v1/registration/reference-standards/{record_id}"
    ),
    ApiBindingDef(
        "registration:reference-standard:read", "GET", "/api/v1/registration/reference-standards/{record_id}/download"
    ),
    ApiBindingDef(
        "registration:reference-standard:read",
        "GET",
        "/api/v1/registration/reference-standards/{record_id}/download-url",
    ),
    ApiBindingDef("registration:reference-substance:read", "GET", "/api/v1/registration/reference-substances"),
    ApiBindingDef("registration:reference-substance:create", "POST", "/api/v1/registration/reference-substances"),
    ApiBindingDef(
        "registration:reference-substance:read", "GET", "/api/v1/registration/reference-substances/{substance_id}"
    ),
    ApiBindingDef(
        "registration:reference-substance:update", "PUT", "/api/v1/registration/reference-substances/{substance_id}"
    ),
    ApiBindingDef(
        "registration:reference-substance:delete", "DELETE", "/api/v1/registration/reference-substances/{substance_id}"
    ),
    ApiBindingDef("registration:regulatory-tracker:read", "GET", "/api/v1/registration/regulatory-documents"),
    ApiBindingDef(
        "registration:regulatory-tracker:manage", "POST", "/api/v1/registration/regulatory-documents/batch-read"
    ),
    ApiBindingDef("registration:regulatory-tracker:read", "GET", "/api/v1/registration/regulatory-documents/export"),
    ApiBindingDef(
        "registration:regulatory-tracker:read", "GET", "/api/v1/registration/regulatory-documents/{doc_id}/detail"
    ),
    ApiBindingDef(
        "registration:regulatory-tracker:manage", "PATCH", "/api/v1/registration/regulatory-documents/{doc_id}/read"
    ),
    ApiBindingDef("registration:regulatory-tracker:read", "GET", "/api/v1/registration/regulatory-tracker/dashboard"),
    ApiBindingDef("registration:regulatory-tracker:read", "GET", "/api/v1/registration/regulatory-tracker/summary"),
    ApiBindingDef("registration:regulatory-tracker:read", "GET", "/api/v1/registration/sync-jobs"),
    ApiBindingDef("registration:regulatory-tracker:manage", "POST", "/api/v1/registration/sync-jobs/trigger"),
    ApiBindingDef("quality:ai-log:read", "GET", "/api/v1/quality/ai/logs"),
    ApiBindingDef("quality:ai-log:read", "GET", "/api/v1/quality/ai/logs/{log_id}"),
    ApiBindingDef("quality:doc-check:create", "POST", "/api/v1/quality/batch"),
    ApiBindingDef("quality:doc-check:create", "POST", "/api/v1/quality/check"),
    ApiBindingDef("quality:doc-check:read", "GET", "/api/v1/quality/check"),
    ApiBindingDef("quality:doc-check:read", "GET", "/api/v1/quality/check/{check_id}"),
    ApiBindingDef("quality:doc-check:update", "PUT", "/api/v1/quality/check/{check_id}"),
    ApiBindingDef("quality:doc-check:delete", "DELETE", "/api/v1/quality/check/{check_id}"),
    ApiBindingDef("quality:doc-check:cancel", "POST", "/api/v1/quality/check/{check_id}/cancel"),
    ApiBindingDef("quality:doc-check:execute", "POST", "/api/v1/quality/check/{check_id}/execute"),
    ApiBindingDef("quality:doc-check:read", "GET", "/api/v1/quality/config"),
    ApiBindingDef("quality:doc-check:create", "POST", "/api/v1/quality/config"),
    ApiBindingDef("quality:doc-check:read", "GET", "/api/v1/quality/config/{config_id}"),
    ApiBindingDef("quality:doc-check:update", "PUT", "/api/v1/quality/config/{config_id}"),
    ApiBindingDef("quality:cpv:update", "POST", "/api/v1/quality/cpv/products/{product_id}/standards"),
    ApiBindingDef(
        "quality:qc-report:update",
        "POST",
        "/api/v1/quality/qc-report/products/{product_id}/standards/preview",
    ),
    ApiBindingDef(
        "quality:qc-report:update", "POST", "/api/v1/quality/qc-report/products/{product_id}/standards/import"
    ),
    ApiBindingDef(
        "quality:qc-report:read", "POST", "/api/v1/quality/qc-report/products/{product_id}/standards/import/preview"
    ),
    ApiBindingDef(
        "quality:qc-report:update", "POST", "/api/v1/quality/qc-report/products/{product_id}/standards/import/bundle"
    ),
    ApiBindingDef("quality:qc-report:read", "GET", "/api/v1/quality/qc-report/products/{product_id}/standards"),
    ApiBindingDef("quality:qc-report:update", "POST", "/api/v1/quality/qc-report/products/{product_id}/standards"),
    ApiBindingDef("quality:qc-report:read", "GET", "/api/v1/quality/qc-report/products/{product_id}/item-aliases"),
    ApiBindingDef("quality:qc-report:update", "POST", "/api/v1/quality/qc-report/products/{product_id}/item-aliases"),
    ApiBindingDef("quality:qc-report:update", "DELETE", "/api/v1/quality/qc-report/item-aliases/{alias_id}"),
    ApiBindingDef("quality:qc-report:update", "PUT", "/api/v1/quality/qc-report/standards/{standard_id}"),
    ApiBindingDef("quality:qc-report:update", "PUT", "/api/v1/quality/qc-report/standards/{standard_id}/cqa-items"),
    ApiBindingDef("quality:qc-report:read", "GET", "/api/v1/quality/qc-report/standards/{standard_id}/delete-impact"),
    ApiBindingDef("quality:qc-report:update", "DELETE", "/api/v1/quality/qc-report/standards/{standard_id}"),
    ApiBindingDef("quality:cpv:read", "GET", "/api/v1/quality/qc-report/cqa-group-rules"),
    ApiBindingDef("quality:cpv:update", "POST", "/api/v1/quality/qc-report/cqa-group-rules"),
    ApiBindingDef("quality:cpv:update", "PUT", "/api/v1/quality/qc-report/cqa-group-rules/{rule_id}"),
    ApiBindingDef("quality:cpv:update", "DELETE", "/api/v1/quality/qc-report/cqa-group-rules/{rule_id}"),
    ApiBindingDef("quality:cpv:import", "POST", "/api/v1/quality/cpv/import/confirm"),
    ApiBindingDef("quality:cpv:import", "POST", "/api/v1/quality/cpv/import/preview"),
    ApiBindingDef("quality:cpv:import", "GET", "/api/v1/quality/cpv/import/tasks"),
    ApiBindingDef("quality:cpv:import", "GET", "/api/v1/quality/cpv/import/tasks/{task_id}"),
    ApiBindingDef("quality:cpv:update", "PUT", "/api/v1/quality/cpv/parameters/{parameter_id}"),
    ApiBindingDef("quality:cpv:delete", "DELETE", "/api/v1/quality/cpv/parameters/{parameter_id}"),
    ApiBindingDef("quality:cpv:create", "POST", "/api/v1/quality/cpv/products"),
    ApiBindingDef("quality:cpv:create", "GET", "/api/v1/quality/cpv/qc-products"),
    ApiBindingDef("quality:cpv:read", "GET", "/api/v1/quality/cpv/products"),
    ApiBindingDef("quality:cpv:read", "GET", "/api/v1/quality/cpv/products/{product_id}"),
    ApiBindingDef("quality:cpv:update", "PUT", "/api/v1/quality/cpv/products/{product_id}"),
    ApiBindingDef("quality:cpv:delete", "DELETE", "/api/v1/quality/cpv/products/{product_id}"),
    ApiBindingDef("quality:cpv:read", "GET", "/api/v1/quality/cpv/products/{product_id}/batches"),
    ApiBindingDef("quality:cpv:read", "GET", "/api/v1/quality/cpv/products/{product_id}/cpp"),
    ApiBindingDef("quality:cpv:read", "GET", "/api/v1/quality/cpv/products/{product_id}/cqa"),
    ApiBindingDef("quality:cpv:read", "GET", "/api/v1/quality/cpv/products/{product_id}/export"),
    ApiBindingDef("quality:cpv:read", "GET", "/api/v1/quality/cpv/products/{cpv_product_id}/cqa/chips"),
    ApiBindingDef("quality:cpv:read", "GET", "/api/v1/quality/cpv/products/{product_id}/overview"),
    ApiBindingDef("quality:cpv:read", "GET", "/api/v1/quality/cpv/products/{cpv_product_id}/cqa/analysis"),
    ApiBindingDef("quality:cpv:read", "GET", "/api/v1/quality/cpv/products/{cpv_product_id}/cqa/export"),
    ApiBindingDef("quality:cpv:read", "POST", "/api/v1/quality/cpv/products/{cpv_product_id}/cqa/ai-analysis"),
    ApiBindingDef(
        "quality:cpv:read",
        "GET",
        "/api/v1/quality/cpv/products/{cpv_product_id}/cqa/ai-analysis/jobs/{job_id}",
    ),
    ApiBindingDef("quality:cpv:read", "GET", "/api/v1/quality/cpv/products/{product_id}/parameters"),
    ApiBindingDef("quality:cpv:create", "POST", "/api/v1/quality/cpv/products/{product_id}/parameters"),
    ApiBindingDef("quality:cpv:read", "GET", "/api/v1/quality/cpv/products/{product_id}/statistics"),
    ApiBindingDef("quality:cpv:read", "GET", "/api/v1/quality/cpv/products/{product_id}/trend"),
    # 质量检验台账（qc-report）：接口本期只挂 RequiredUser，但绑定必须登记，
    # 否则 PermissionBindingMiddleware 对 /api/v1/quality/* 是 fail-closed 直接 403。
    ApiBindingDef("quality:qc-report:read", "GET", "/api/v1/quality/qc-report/products"),
    ApiBindingDef("quality:qc-report:create", "POST", "/api/v1/quality/qc-report/products"),
    ApiBindingDef("quality:qc-report:read", "GET", "/api/v1/quality/qc-report/products/{product_id}"),
    ApiBindingDef("quality:qc-report:read", "GET", "/api/v1/quality/qc-report/products/{product_id}/delete-impact"),
    ApiBindingDef("quality:qc-report:update", "PUT", "/api/v1/quality/qc-report/products/{product_id}"),
    ApiBindingDef("quality:qc-report:delete", "DELETE", "/api/v1/quality/qc-report/products/{product_id}"),
    ApiBindingDef("quality:qc-report:read", "GET", "/api/v1/quality/qc-report/products/{product_id}/items"),
    ApiBindingDef("quality:qc-report:update", "PUT", "/api/v1/quality/qc-report/items/{item_id}"),
    ApiBindingDef("quality:qc-report:update", "POST", "/api/v1/quality/qc-report/products/{product_id}/rejudge"),
    ApiBindingDef("quality:qc-report:import", "POST", "/api/v1/quality/qc-report/import/preview"),
    ApiBindingDef("quality:qc-report:import", "POST", "/api/v1/quality/qc-report/import/commit"),
    ApiBindingDef("quality:qc-report:read", "GET", "/api/v1/quality/qc-report/products/{product_id}/batches"),
    ApiBindingDef("quality:qc-report:create", "POST", "/api/v1/quality/qc-report/products/{product_id}/batches"),
    # 注意：具体路径要排在带参数的同级路径之后仍能命中，
    # /batches/import 比 /batches 更具体，中间件按完整路径匹配，顺序不影响结果。
    ApiBindingDef(
        "quality:qc-report:create",
        "POST",
        "/api/v1/quality/qc-report/products/{product_id}/batches/import",
    ),
    ApiBindingDef("quality:qc-report:read", "GET", "/api/v1/quality/qc-report/products/{product_id}/stats"),
    ApiBindingDef("quality:qc-report:read", "GET", "/api/v1/quality/qc-report/attention-batches"),
    ApiBindingDef("quality:qc-report:export", "GET", "/api/v1/quality/qc-report/products/{product_id}/export"),
    ApiBindingDef("quality:deviation:read", "GET", "/api/v1/quality/deviation/ledger"),
    ApiBindingDef("quality:deviation:create", "POST", "/api/v1/quality/deviation/ledger"),
    ApiBindingDef("quality:deviation:read", "GET", "/api/v1/quality/deviation/ledger/statistics"),
    ApiBindingDef("quality:deviation:read", "GET", "/api/v1/quality/deviation/ledger/department-options"),
    ApiBindingDef("quality:deviation:read", "GET", "/api/v1/quality/deviation/ledger/investigator-options"),
    ApiBindingDef("quality:deviation:read", "GET", "/api/v1/quality/deviation/ledger/status-options"),
    ApiBindingDef(
        "quality:deviation:read",
        "GET",
        "/api/v1/quality/deviation/ledger/department-contact-options",
    ),
    ApiBindingDef("quality:deviation:read", "GET", "/api/v1/quality/deviation/ledger/{id}"),
    ApiBindingDef("quality:deviation:update", "PUT", "/api/v1/quality/deviation/ledger/{id}"),
    ApiBindingDef("quality:deviation:delete", "DELETE", "/api/v1/quality/deviation/ledger/{id}"),
    ApiBindingDef("quality:deviation:update", "PATCH", "/api/v1/quality/deviation/ledger/batch-status"),
    ApiBindingDef("quality:deviation:update", "POST", "/api/v1/quality/deviation/ledger/{id}/early-close"),
    ApiBindingDef("quality:deviation:update", "PATCH", "/api/v1/quality/deviation/ledger/{id}/manage"),
    ApiBindingDef("quality:deviation:update", "POST", "/api/v1/quality/deviation/ledger/{id}/ai-analysis"),
    ApiBindingDef(
        "quality:deviation:read",
        "GET",
        "/api/v1/quality/deviation/ledger/{id}/ai-analysis-records",
    ),
    ApiBindingDef(
        "quality:deviation:read",
        "GET",
        "/api/v1/quality/deviation/ledger/{id}/ai-analysis-records/compare",
    ),
    ApiBindingDef(
        "quality:deviation:read",
        "GET",
        "/api/v1/quality/deviation/ledger/{id}/ai-analysis-records/{record_id}",
    ),
    ApiBindingDef("quality:deviation:read", "GET", "/api/v1/quality/deviation/ledger/jobs/{job_id}"),
    ApiBindingDef(
        "quality:deviation:update",
        "POST",
        "/api/v1/quality/deviation/ledger/{id}/complete-ai-analysis",
    ),
    ApiBindingDef("quality:deviation:submit", "POST", "/api/v1/quality/deviation/ledger/{id}/investigation"),
    ApiBindingDef("quality:deviation:submit", "POST", "/api/v1/quality/deviation/ledger/{id}/investigation-records"),
    ApiBindingDef(
        "quality:deviation:submit",
        "POST",
        "/api/v1/quality/deviation/ledger/{id}/investigation-submit",
    ),
    ApiBindingDef(
        "quality:deviation:submit",
        "POST",
        "/api/v1/quality/deviation/ledger/{id}/investigation-drafts",
    ),
    ApiBindingDef(
        "quality:deviation:submit",
        "DELETE",
        "/api/v1/quality/deviation/ledger/{id}/investigation-drafts",
    ),
    ApiBindingDef(
        "quality:deviation:approve",
        "POST",
        "/api/v1/quality/deviation/ledger/{id}/cross-dept-review",
    ),
    ApiBindingDef(
        "quality:deviation:approve",
        "POST",
        "/api/v1/quality/deviation/ledger/{id}/cross-dept-review/reject",
    ),
    ApiBindingDef(
        "quality:deviation:submit",
        "POST",
        "/api/v1/quality/deviation/ledger/{id}/cross-dept-investigation",
    ),
    ApiBindingDef("quality:deviation:approve", "POST", "/api/v1/quality/deviation/ledger/{id}/review"),
    ApiBindingDef("quality:deviation:approve", "POST", "/api/v1/quality/deviation/ledger/{id}/countersigns"),
    ApiBindingDef(
        "quality:deviation:approve",
        "POST",
        "/api/v1/quality/deviation/ledger/{id}/countersigns/{round_id}/withdraw",
    ),
    ApiBindingDef("quality:deviation:submit", "POST", "/api/v1/quality/deviation/ledger/{id}/resubmit"),
    # 编辑审核意见：能查看该偏差即可调用（改正文限作者/超管，在 service 层判定）
    ApiBindingDef(
        "quality:deviation:read",
        "PATCH",
        "/api/v1/quality/deviation/ledger/{id}/review-opinions/{opinion_index}",
    ),
    ApiBindingDef("quality:deviation:update", "POST", "/api/v1/quality/deviation/ledger/{id}/final-code"),
    ApiBindingDef("quality:deviation:update", "PUT", "/api/v1/quality/deviation/ledger/{id}/report"),
    ApiBindingDef("quality:deviation:read", "GET", "/api/v1/quality/deviation/ledger/{id}/attachments"),
    ApiBindingDef("quality:deviation:update", "POST", "/api/v1/quality/deviation/ledger/{id}/attachments"),
    ApiBindingDef(
        "quality:deviation:update",
        "DELETE",
        "/api/v1/quality/deviation/ledger/{id}/attachments/{file_id}",
    ),
    ApiBindingDef(
        "quality:deviation:read",
        "GET",
        "/api/v1/quality/deviation/ledger/{id}/attachments/{file_id}/download",
    ),
    ApiBindingDef(
        "quality:deviation:read",
        "GET",
        "/api/v1/quality/deviation/ledger/{id}/attachments/{file_id}/preview",
    ),
    # 文档批注：能查看该偏差即可读写批注（改正文限作者/超管，在 service 层判定）
    ApiBindingDef(
        "quality:deviation:read",
        "GET",
        "/api/v1/quality/deviation/ledger/{id}/attachments/{file_id}/comments",
    ),
    ApiBindingDef(
        "quality:deviation:read",
        "POST",
        "/api/v1/quality/deviation/ledger/{id}/attachments/{file_id}/comments",
    ),
    ApiBindingDef(
        "quality:deviation:read",
        "PATCH",
        "/api/v1/quality/deviation/ledger/{id}/attachments/{file_id}/comments/{comment_id}",
    ),
    ApiBindingDef(
        "quality:deviation:read",
        "DELETE",
        "/api/v1/quality/deviation/ledger/{id}/attachments/{file_id}/comments/{comment_id}",
    ),
    ApiBindingDef(
        "quality:deviation:read",
        "GET",
        "/api/v1/quality/deviation/ledger/{id}/attachment-comments/summary",
    ),
    # 偏差组织配置：部门联系人 / 通知设置 / 部门周确认
    ApiBindingDef("quality:deviation:read", "GET", "/api/v1/quality/department-contacts"),
    ApiBindingDef("quality:deviation:read", "GET", "/api/v1/quality/department-contacts/member-options"),
    ApiBindingDef("quality:deviation:read", "GET", "/api/v1/quality/department-contacts/department-leader"),
    ApiBindingDef("quality:deviation:update", "POST", "/api/v1/quality/department-contacts"),
    ApiBindingDef("quality:deviation:update", "PUT", "/api/v1/quality/department-contacts/{contact_id}"),
    ApiBindingDef("quality:deviation:update", "DELETE", "/api/v1/quality/department-contacts/{contact_id}"),
    ApiBindingDef("quality:deviation:read", "GET", "/api/v1/quality/deviation/notify"),
    ApiBindingDef("quality:deviation:update", "PUT", "/api/v1/quality/deviation/notify"),
    # 与接口实现一致：测试消息接口用的是 read 权限
    ApiBindingDef("quality:deviation:read", "POST", "/api/v1/quality/deviation/notify/test"),
    ApiBindingDef("quality:deviation:read", "GET", "/api/v1/quality/deviation/weekly-confirmations"),
    ApiBindingDef("quality:deviation:update", "POST", "/api/v1/quality/deviation/weekly-confirmations"),
    ApiBindingDef("quality:export:read", "GET", "/api/v1/quality/export/{record_id}"),
    ApiBindingDef("quality:export:read", "GET", "/api/v1/quality/export/{record_id}/file"),
    ApiBindingDef("quality:fqc:create", "POST", "/api/v1/quality/fqc/inspections"),
    ApiBindingDef("quality:fqc:read", "GET", "/api/v1/quality/fqc/inspections"),
    ApiBindingDef("quality:fqc:read", "GET", "/api/v1/quality/fqc/inspections/{inspection_id}"),
    ApiBindingDef("quality:fqc:update", "PUT", "/api/v1/quality/fqc/inspections/{inspection_id}"),
    ApiBindingDef("quality:fqc:delete", "DELETE", "/api/v1/quality/fqc/inspections/{inspection_id}"),
    ApiBindingDef("quality:fqc:read", "GET", "/api/v1/quality/fqc/inspections/{inspection_id}/approvals"),
    ApiBindingDef("quality:fqc:approve", "POST", "/api/v1/quality/fqc/inspections/{inspection_id}/approve"),
    ApiBindingDef("quality:fqc:update", "POST", "/api/v1/quality/fqc/inspections/{inspection_id}/lock-batch"),
    ApiBindingDef("quality:fqc:create", "POST", "/api/v1/quality/fqc/inspections/{inspection_id}/reinspection"),
    ApiBindingDef("quality:fqc:create", "POST", "/api/v1/quality/fqc/inspections/{inspection_id}/release"),
    ApiBindingDef("quality:fqc:submit", "POST", "/api/v1/quality/fqc/inspections/{inspection_id}/submit"),
    ApiBindingDef("quality:fqc:update", "POST", "/api/v1/quality/fqc/inspections/{inspection_id}/unlock-batch"),
    ApiBindingDef("quality:instrument:read", "GET", "/api/v1/quality/instrument"),
    ApiBindingDef("quality:instrument:create", "POST", "/api/v1/quality/instrument"),
    ApiBindingDef("quality:instrument:create", "POST", "/api/v1/quality/instrument/feishu-contacts/resolve-user"),
    ApiBindingDef("quality:instrument:read", "GET", "/api/v1/quality/instrument/jobs/{job_id}"),
    ApiBindingDef("quality:instrument:create", "POST", "/api/v1/quality/instrument/recognize"),
    ApiBindingDef("quality:instrument:read", "GET", "/api/v1/quality/instrument/record/for-reminder"),
    ApiBindingDef("quality:instrument:create", "POST", "/api/v1/quality/instrument/record/remind"),
    ApiBindingDef("quality:instrument:read", "GET", "/api/v1/quality/instrument/record/upcoming"),
    ApiBindingDef("quality:instrument:read", "GET", "/api/v1/quality/instrument/records"),
    ApiBindingDef("quality:instrument:create", "POST", "/api/v1/quality/instrument/records"),
    ApiBindingDef("quality:instrument:read", "GET", "/api/v1/quality/instrument/records/{record_id}"),
    ApiBindingDef("quality:instrument:update", "PUT", "/api/v1/quality/instrument/records/{record_id}"),
    ApiBindingDef("quality:instrument:delete", "DELETE", "/api/v1/quality/instrument/records/{record_id}"),
    ApiBindingDef("quality:instrument:approve", "POST", "/api/v1/quality/instrument/records/{record_id}/approve"),
    ApiBindingDef("quality:instrument:submit", "POST", "/api/v1/quality/instrument/records/{record_id}/submit"),
    ApiBindingDef("quality:instrument:read", "GET", "/api/v1/quality/instrument/reminder-config"),
    ApiBindingDef("quality:instrument:create", "POST", "/api/v1/quality/instrument/reminder-config"),
    ApiBindingDef("quality:instrument:update", "PUT", "/api/v1/quality/instrument/reminder-config/{config_id}"),
    ApiBindingDef("quality:instrument:delete", "DELETE", "/api/v1/quality/instrument/reminder-config/{config_id}"),
    ApiBindingDef("quality:instrument:create", "POST", "/api/v1/quality/instrument/reminder/auto-trigger"),
    ApiBindingDef("quality:instrument:read", "GET", "/api/v1/quality/instrument/rules"),
    ApiBindingDef("quality:instrument:create", "POST", "/api/v1/quality/instrument/rules"),
    ApiBindingDef("quality:instrument:read", "GET", "/api/v1/quality/instrument/rules/{instrument_id}"),
    ApiBindingDef("quality:instrument:update", "PUT", "/api/v1/quality/instrument/rules/{rule_id}"),
    ApiBindingDef("quality:instrument:delete", "DELETE", "/api/v1/quality/instrument/rules/{rule_id}"),
    ApiBindingDef("quality:instrument:read", "GET", "/api/v1/quality/instrument/upcoming"),
    ApiBindingDef("quality:instrument:read", "GET", "/api/v1/quality/instrument/{instrument_id}"),
    ApiBindingDef("quality:instrument:update", "PUT", "/api/v1/quality/instrument/{instrument_id}"),
    ApiBindingDef("quality:instrument:delete", "DELETE", "/api/v1/quality/instrument/{instrument_id}"),
    ApiBindingDef("quality:instrument:create", "POST", "/api/v1/quality/instrument/{instrument_id}/activate"),
    ApiBindingDef("quality:instrument:approve", "POST", "/api/v1/quality/instrument/{instrument_id}/approve"),
    ApiBindingDef("quality:instrument:create", "POST", "/api/v1/quality/instrument/{instrument_id}/deactivate"),
    ApiBindingDef("quality:instrument:submit", "POST", "/api/v1/quality/instrument/{instrument_id}/submit"),
    ApiBindingDef("quality:qc-equipment:read", "GET", "/api/v1/quality/qc-equipment/audit-logs"),
    ApiBindingDef("quality:qc-equipment:read", "GET", "/api/v1/quality/qc-equipment/dashboard"),
    ApiBindingDef("quality:qc-equipment:read", "GET", "/api/v1/quality/qc-equipment/equipments"),
    ApiBindingDef("quality:qc-equipment:create", "POST", "/api/v1/quality/qc-equipment/equipments"),
    ApiBindingDef("quality:qc-equipment:delete", "POST", "/api/v1/quality/qc-equipment/equipments/batch-delete"),
    ApiBindingDef("quality:qc-equipment:read", "GET", "/api/v1/quality/qc-equipment/equipments/{equipment_id}"),
    ApiBindingDef("quality:qc-equipment:update", "PUT", "/api/v1/quality/qc-equipment/equipments/{equipment_id}"),
    ApiBindingDef("quality:qc-equipment:delete", "DELETE", "/api/v1/quality/qc-equipment/equipments/{equipment_id}"),
    ApiBindingDef(
        "quality:qc-equipment:read",
        "POST",
        "/api/v1/quality/qc-equipment/equipments/{equipment_id}/calibration-record",
    ),
    ApiBindingDef(
        "quality:qc-equipment:approve",
        "POST",
        "/api/v1/quality/qc-equipment/equipments/{equipment_id}/reactivate",
    ),
    ApiBindingDef(
        "quality:qc-equipment:read",
        "POST",
        "/api/v1/quality/qc-equipment/equipments/{equipment_id}/schedule",
    ),
    ApiBindingDef("quality:qc-equipment:export", "POST", "/api/v1/quality/qc-equipment/exports"),
    ApiBindingDef("quality:qc-equipment:export", "GET", "/api/v1/quality/qc-equipment/exports/{export_id}"),
    ApiBindingDef("quality:qc-equipment:export", "GET", "/api/v1/quality/qc-equipment/exports/{export_id}/download"),
    ApiBindingDef("quality:qc-equipment:import", "POST", "/api/v1/quality/qc-equipment/imports/upload"),
    ApiBindingDef("quality:qc-equipment:import", "GET", "/api/v1/quality/qc-equipment/imports/{batch_id}"),
    ApiBindingDef("quality:qc-equipment:import", "POST", "/api/v1/quality/qc-equipment/imports/{batch_id}/confirm"),
    ApiBindingDef(
        "quality:qc-equipment:import",
        "GET",
        "/api/v1/quality/qc-equipment/imports/{batch_id}/failed-export",
    ),
    ApiBindingDef("quality:qc-equipment:import", "GET", "/api/v1/quality/qc-equipment/imports/{batch_id}/rows"),
    ApiBindingDef("quality:qc-equipment:read", "GET", "/api/v1/quality/qc-equipment/locations"),
    ApiBindingDef("quality:qc-equipment:read", "GET", "/api/v1/quality/qc-equipment/recipients"),
    ApiBindingDef("quality:qc-equipment:approve", "POST", "/api/v1/quality/qc-equipment/recipients"),
    ApiBindingDef("quality:qc-equipment:approve", "POST", "/api/v1/quality/qc-equipment/recipients/batch"),
    ApiBindingDef("quality:qc-equipment:approve", "PUT", "/api/v1/quality/qc-equipment/recipients/{recipient_id}"),
    ApiBindingDef("quality:qc-equipment:approve", "DELETE", "/api/v1/quality/qc-equipment/recipients/{recipient_id}"),
    ApiBindingDef("quality:qc-equipment:read", "GET", "/api/v1/quality/qc-equipment/reminders/logs"),
    ApiBindingDef("quality:qc-equipment:submit", "POST", "/api/v1/quality/qc-equipment/reminders/push"),
    ApiBindingDef("quality:qc-equipment:read", "GET", "/api/v1/quality/qc-equipment/settings"),
    ApiBindingDef("quality:qc-equipment:approve", "PUT", "/api/v1/quality/qc-equipment/settings"),
    ApiBindingDef("quality:qc-equipment:read", "GET", "/api/v1/quality/qc-equipment/template"),
    ApiBindingDef("quality:qc-equipment:read", "GET", "/api/v1/quality/qc-equipment/view"),
    ApiBindingDef("quality:qc-equipment:read", "PUT", "/api/v1/quality/qc-equipment/view"),
    ApiBindingDef("quality:qc-equipment:read", "DELETE", "/api/v1/quality/qc-equipment/view"),
    ApiBindingDef("quality:ipqc:create", "POST", "/api/v1/quality/ipqc/inspections"),
    ApiBindingDef("quality:ipqc:read", "GET", "/api/v1/quality/ipqc/inspections"),
    ApiBindingDef("quality:ipqc:read", "GET", "/api/v1/quality/ipqc/inspections/{inspection_id}"),
    ApiBindingDef("quality:ipqc:update", "PUT", "/api/v1/quality/ipqc/inspections/{inspection_id}"),
    ApiBindingDef("quality:ipqc:delete", "DELETE", "/api/v1/quality/ipqc/inspections/{inspection_id}"),
    ApiBindingDef("quality:ipqc:read", "GET", "/api/v1/quality/ipqc/inspections/{inspection_id}/approvals"),
    ApiBindingDef("quality:ipqc:approve", "POST", "/api/v1/quality/ipqc/inspections/{inspection_id}/approve"),
    ApiBindingDef("quality:ipqc:update", "POST", "/api/v1/quality/ipqc/inspections/{inspection_id}/lock-batch"),
    ApiBindingDef("quality:ipqc:submit", "POST", "/api/v1/quality/ipqc/inspections/{inspection_id}/submit"),
    ApiBindingDef("quality:ipqc:update", "POST", "/api/v1/quality/ipqc/inspections/{inspection_id}/unlock-batch"),
    ApiBindingDef("quality:iqc:create", "POST", "/api/v1/quality/iqc/inspections"),
    ApiBindingDef("quality:iqc:read", "GET", "/api/v1/quality/iqc/inspections"),
    ApiBindingDef("quality:iqc:read", "GET", "/api/v1/quality/iqc/inspections/{inspection_id}"),
    ApiBindingDef("quality:iqc:update", "PUT", "/api/v1/quality/iqc/inspections/{inspection_id}"),
    ApiBindingDef("quality:iqc:delete", "DELETE", "/api/v1/quality/iqc/inspections/{inspection_id}"),
    ApiBindingDef("quality:iqc:read", "GET", "/api/v1/quality/iqc/inspections/{inspection_id}/approvals"),
    ApiBindingDef("quality:iqc:approve", "POST", "/api/v1/quality/iqc/inspections/{inspection_id}/approve"),
    ApiBindingDef("quality:iqc:submit", "POST", "/api/v1/quality/iqc/inspections/{inspection_id}/submit"),
    ApiBindingDef("quality:label-verification:read", "GET", "/api/v1/quality/label-verifications"),
    ApiBindingDef("quality:label-verification:create", "POST", "/api/v1/quality/label-verifications"),
    ApiBindingDef("quality:label-verification:read", "GET", "/api/v1/quality/label-verifications/batch/{batch_number}"),
    ApiBindingDef("quality:label-verification:read", "GET", "/api/v1/quality/label-verifications/statistics"),
    ApiBindingDef("quality:label-verification:read", "GET", "/api/v1/quality/label-verifications/jobs/{job_id}"),
    ApiBindingDef("quality:label-verification:read", "GET", "/api/v1/quality/label-verifications/{verification_id}"),
    ApiBindingDef("quality:label-verification:update", "PUT", "/api/v1/quality/label-verifications/{verification_id}"),
    ApiBindingDef(
        "quality:label-verification:delete", "DELETE", "/api/v1/quality/label-verifications/{verification_id}"
    ),
    ApiBindingDef("quality:label-verification:create", "POST", "/api/v1/quality/label-verifications/upload-video"),
    ApiBindingDef("quality:label-verification:create", "POST", "/api/v1/quality/label-verifications/analyze-video"),
    ApiBindingDef("quality:label-verification:create", "POST", "/api/v1/quality/label-verifications/auto-compare"),
    ApiBindingDef("quality:material-report:read", "GET", "/api/v1/quality/material-report/"),
    ApiBindingDef("quality:material-report:create", "POST", "/api/v1/quality/material-report/"),
    ApiBindingDef("quality:material-report:read", "GET", "/api/v1/quality/material-report/statistics"),
    ApiBindingDef("quality:material-report:read", "GET", "/api/v1/quality/material-report/template"),
    ApiBindingDef("quality:material-report:read", "POST", "/api/v1/quality/material-report/template/"),
    ApiBindingDef("quality:material-report:read", "GET", "/api/v1/quality/material-report/template/{template_id}"),
    ApiBindingDef("quality:material-report:read", "PUT", "/api/v1/quality/material-report/template/{template_id}"),
    ApiBindingDef("quality:material-report:read", "DELETE", "/api/v1/quality/material-report/template/{template_id}"),
    ApiBindingDef(
        "quality:material-report:read", "GET", "/api/v1/quality/material-report/template/{template_id}/preview"
    ),
    ApiBindingDef("quality:material-report:read", "GET", "/api/v1/quality/material-report/{report_id}"),
    ApiBindingDef("quality:material-report:update", "PUT", "/api/v1/quality/material-report/{report_id}"),
    ApiBindingDef("quality:material-report:delete", "DELETE", "/api/v1/quality/material-report/{report_id}"),
    ApiBindingDef("quality:material-report:create", "POST", "/api/v1/quality/material-report/{report_id}/generate"),
    ApiBindingDef("quality:material-report:create", "POST", "/api/v1/quality/material-report/{report_id}/images"),
    ApiBindingDef("quality:material-report:read", "GET", "/api/v1/quality/material-report/{report_id}/images"),
    ApiBindingDef("quality:material-report:create", "POST", "/api/v1/quality/material-report/{report_id}/items"),
    ApiBindingDef("quality:material-report:submit", "POST", "/api/v1/quality/material-report/{report_id}/submit"),
    ApiBindingDef("quality:problem:read", "GET", "/api/v1/quality/problems"),
    ApiBindingDef("quality:problem:create", "PUT", "/api/v1/quality/problems/batch"),
    ApiBindingDef("quality:problem:update", "PUT", "/api/v1/quality/problems/{problem_id}"),
    ApiBindingDef("quality:reagent:create", "POST", "/api/v1/quality/reagent"),
    ApiBindingDef("quality:reagent-reminder:create", "POST", "/api/v1/quality/reagent-reminder/check"),
    ApiBindingDef("quality:reagent-reminder:read", "GET", "/api/v1/quality/reagent-reminder/config"),
    ApiBindingDef("quality:reagent-reminder:create", "POST", "/api/v1/quality/reagent-reminder/config"),
    ApiBindingDef("quality:reagent-reminder:create", "POST", "/api/v1/quality/reagent-reminder/item-reminder"),
    ApiBindingDef(
        "quality:reagent-reminder:read", "GET", "/api/v1/quality/reagent-reminder/item-reminder/{reagent_name}"
    ),
    ApiBindingDef("quality:reagent-reminder:read", "GET", "/api/v1/quality/reagent-reminder/low-stock"),
    ApiBindingDef("quality:reagent:export", "GET", "/api/v1/quality/reagent/export"),
    ApiBindingDef("quality:reagent:read", "GET", "/api/v1/quality/reagent/list"),
    ApiBindingDef("quality:reagent:read", "GET", "/api/v1/quality/reagent/next-lot-no"),
    ApiBindingDef("quality:reagent:create", "POST", "/api/v1/quality/reagent/recognize"),
    ApiBindingDef("quality:reagent:read", "GET", "/api/v1/quality/reagent/{reagent_id}"),
    ApiBindingDef("quality:reagent:update", "PUT", "/api/v1/quality/reagent/{reagent_id}"),
    ApiBindingDef("quality:reagent:delete", "DELETE", "/api/v1/quality/reagent/{reagent_id}"),
    ApiBindingDef("quality:record:read", "GET", "/api/v1/quality/records"),
    ApiBindingDef("quality:sampling:create", "POST", "/api/v1/quality/sampling/orders"),
    ApiBindingDef("quality:sampling:read", "GET", "/api/v1/quality/sampling/orders"),
    ApiBindingDef("quality:sampling:read", "GET", "/api/v1/quality/sampling/orders/{order_id}"),
    ApiBindingDef("quality:sampling:update", "PUT", "/api/v1/quality/sampling/orders/{order_id}"),
    ApiBindingDef("quality:sampling:delete", "DELETE", "/api/v1/quality/sampling/orders/{order_id}"),
    ApiBindingDef("quality:sampling:read", "GET", "/api/v1/quality/sampling/orders/{order_id}/approvals"),
    ApiBindingDef("quality:sampling:approve", "POST", "/api/v1/quality/sampling/orders/{order_id}/approve"),
    ApiBindingDef("quality:sampling:submit", "POST", "/api/v1/quality/sampling/orders/{order_id}/submit"),
    ApiBindingDef("quality:sampling:read", "GET", "/api/v1/quality/sampling/retention-ledger"),
    ApiBindingDef("quality:sop-ai:create", "POST", "/api/v1/quality/sop-ai/check/batch"),
    ApiBindingDef("quality:sop-ai:create", "POST", "/api/v1/quality/sop-ai/check/single"),
    ApiBindingDef("quality:sop-ai:read", "GET", "/api/v1/quality/sop-ai/config"),
    ApiBindingDef("quality:sop-ai:read", "GET", "/api/v1/quality/sop-ai/config/{config_key}"),
    ApiBindingDef("quality:sop-ai:update", "PUT", "/api/v1/quality/sop-ai/config/{config_key}"),
    ApiBindingDef("quality:sop-ai:export", "GET", "/api/v1/quality/sop-ai/export/{id}"),
    ApiBindingDef("quality:sop-ai:read", "GET", "/api/v1/quality/sop-ai/jobs"),
    ApiBindingDef("quality:sop-ai:create", "POST", "/api/v1/quality/sop-ai/jobs"),
    ApiBindingDef("quality:sop-ai:delete", "DELETE", "/api/v1/quality/sop-ai/jobs/{job_id}"),
    ApiBindingDef("quality:sop-ai:update", "PUT", "/api/v1/quality/sop-ai/problems/{problem_id}"),
    ApiBindingDef("quality:sop-ai:read", "GET", "/api/v1/quality/sop-ai/records"),
    ApiBindingDef("quality:sop-ai:read", "GET", "/api/v1/quality/sop-ai/records/{id}"),
    ApiBindingDef("quality:stability:create", "POST", "/api/v1/quality/stability/inspections"),
    ApiBindingDef("quality:stability:read", "GET", "/api/v1/quality/stability/inspections"),
    ApiBindingDef("quality:stability:read", "GET", "/api/v1/quality/stability/inspections/{inspection_id}"),
    ApiBindingDef("quality:stability:update", "PUT", "/api/v1/quality/stability/inspections/{inspection_id}"),
    ApiBindingDef("quality:stability:submit", "POST", "/api/v1/quality/stability/inspections/{inspection_id}/submit"),
    ApiBindingDef("quality:stability:update", "PUT", "/api/v1/quality/stability/sample-nodes/{node_id}"),
    ApiBindingDef("quality:stability:create", "POST", "/api/v1/quality/stability/studies"),
    ApiBindingDef("quality:stability:read", "GET", "/api/v1/quality/stability/studies"),
    ApiBindingDef("quality:stability:read", "GET", "/api/v1/quality/stability/studies/{study_id}"),
    ApiBindingDef("quality:stability:update", "PUT", "/api/v1/quality/stability/studies/{study_id}"),
    ApiBindingDef("quality:stability:delete", "DELETE", "/api/v1/quality/stability/studies/{study_id}"),
    ApiBindingDef("quality:stability:approve", "POST", "/api/v1/quality/stability/studies/{study_id}/approve"),
    ApiBindingDef("quality:stability:read", "GET", "/api/v1/quality/stability/studies/{study_id}/sample-nodes"),
    ApiBindingDef("quality:stability:submit", "POST", "/api/v1/quality/stability/studies/{study_id}/submit"),
    ApiBindingDef("quality:stability:read", "GET", "/api/v1/quality/stability/studies/{study_id}/trend"),
    ApiBindingDef("quality:standard:read", "GET", "/api/v1/quality/standards"),
    ApiBindingDef("quality:standard:create", "POST", "/api/v1/quality/standards"),
    ApiBindingDef("quality:standard:create", "POST", "/api/v1/quality/standards/copy"),
    ApiBindingDef("quality:standard:read", "GET", "/api/v1/quality/standards/effective"),
    ApiBindingDef("quality:static-data:read", "GET", "/api/v1/quality/static-data/chrom-column"),
    ApiBindingDef("quality:static-data:create", "POST", "/api/v1/quality/static-data/chrom-column"),
    ApiBindingDef("quality:static-data:read", "GET", "/api/v1/quality/static-data/chrom-column/template"),
    ApiBindingDef("quality:static-data:read", "GET", "/api/v1/quality/static-data/chrom-column/{id}"),
    ApiBindingDef("quality:static-data:update", "PUT", "/api/v1/quality/static-data/chrom-column/{id}"),
    ApiBindingDef("quality:static-data:delete", "DELETE", "/api/v1/quality/static-data/chrom-column/{id}"),
    ApiBindingDef("quality:static-data:read", "GET", "/api/v1/quality/static-data/dict/{dict_type}"),
    ApiBindingDef("quality:static-data:read", "GET", "/api/v1/quality/static-data/hplc-reference"),
    ApiBindingDef("quality:static-data:create", "POST", "/api/v1/quality/static-data/hplc-reference"),
    ApiBindingDef("quality:static-data:create", "POST", "/api/v1/quality/static-data/hplc-reference/batch-import"),
    ApiBindingDef("quality:static-data:read", "GET", "/api/v1/quality/static-data/hplc-reference/need-recal"),
    ApiBindingDef("quality:static-data:read", "GET", "/api/v1/quality/static-data/hplc-reference/template"),
    ApiBindingDef("quality:static-data:read", "GET", "/api/v1/quality/static-data/hplc-reference/{id}"),
    ApiBindingDef("quality:static-data:update", "PUT", "/api/v1/quality/static-data/hplc-reference/{id}"),
    ApiBindingDef("quality:static-data:delete", "DELETE", "/api/v1/quality/static-data/hplc-reference/{id}"),
    ApiBindingDef("quality:static-data:read", "GET", "/api/v1/quality/static-data/hplc-reference/{id}/usage-history"),
    ApiBindingDef("quality:static-data:update", "POST", "/api/v1/quality/static-data/hplc-reference/{id}/use"),
    ApiBindingDef("quality:static-data:read", "GET", "/api/v1/quality/static-data/medium/stats"),
    ApiBindingDef("quality:static-data:read", "GET", "/api/v1/quality/static-data/medium"),
    ApiBindingDef("quality:static-data:create", "POST", "/api/v1/quality/static-data/medium"),
    ApiBindingDef("quality:static-data:read", "GET", "/api/v1/quality/static-data/medium/{id}"),
    ApiBindingDef("quality:static-data:update", "PUT", "/api/v1/quality/static-data/medium/{id}"),
    ApiBindingDef("quality:static-data:delete", "DELETE", "/api/v1/quality/static-data/medium/{id}"),
    ApiBindingDef("quality:static-data:update", "POST", "/api/v1/quality/static-data/medium/{id}/adjust-stock"),
    ApiBindingDef("quality:static-data:read", "GET", "/api/v1/quality/static-data/standard/stats"),
    ApiBindingDef("quality:static-data:read", "GET", "/api/v1/quality/static-data/standard"),
    ApiBindingDef("quality:static-data:create", "POST", "/api/v1/quality/static-data/standard"),
    ApiBindingDef("quality:static-data:read", "GET", "/api/v1/quality/static-data/standard/{id}"),
    ApiBindingDef("quality:static-data:update", "PUT", "/api/v1/quality/static-data/standard/{id}"),
    ApiBindingDef("quality:static-data:delete", "DELETE", "/api/v1/quality/static-data/standard/{id}"),
    ApiBindingDef("quality:static-data:update", "POST", "/api/v1/quality/static-data/standard/{id}/adjust-quantity"),
    ApiBindingDef("quality:static-data:read", "GET", "/api/v1/quality/static-data/storage-condition"),
    ApiBindingDef("quality:static-data:create", "POST", "/api/v1/quality/static-data/storage-condition"),
    ApiBindingDef("quality:static-data:read", "GET", "/api/v1/quality/static-data/storage-condition/options"),
    ApiBindingDef("quality:static-data:read", "GET", "/api/v1/quality/static-data/storage-condition/{id}"),
    ApiBindingDef("quality:static-data:update", "PUT", "/api/v1/quality/static-data/storage-condition/{id}"),
    ApiBindingDef("quality:static-data:delete", "DELETE", "/api/v1/quality/static-data/storage-condition/{id}"),
    ApiBindingDef("quality:static-data:read", "GET", "/api/v1/quality/static-data/unit/options"),
    ApiBindingDef("quality:doc-check:create", "POST", "/api/v1/quality/upload"),
    ApiBindingDef("hr:employees:read", "GET", "/api/v1/hr/employees"),
    ApiBindingDef("hr:employees:create", "POST", "/api/v1/hr/employees"),
    ApiBindingDef("hr:employees:sync", "POST", "/api/v1/hr/employees/sync-from-feishu"),
    ApiBindingDef("hr:employees:sync", "GET", "/api/v1/hr/employees/sync-status"),
    ApiBindingDef("hr:employees:read", "GET", "/api/v1/hr/employees/by-number/{employee_number}"),
    ApiBindingDef("hr:employees:read", "GET", "/api/v1/hr/employees/{employee_id}"),
    ApiBindingDef("hr:employees:update", "PUT", "/api/v1/hr/employees/{employee_id}"),
    ApiBindingDef("hr:employees:delete", "DELETE", "/api/v1/hr/employees/{employee_id}"),
    ApiBindingDef("hr:employees:sync", "POST", "/api/v1/hr/employees/{employee_id}/sync-to-feishu"),
    ApiBindingDef("hr:employees:read", "GET", "/api/v1/hr/employees/{employee_id}/onboarding-training-record"),
    ApiBindingDef("hr:employees:read", "GET", "/api/v1/hr/employees/{employee_id}/prejob-training-plan"),
    ApiBindingDef("hr:employees:create", "POST", "/api/v1/hr/employees/{employee_id}/prejob-training-plan"),
    ApiBindingDef("hr:employees:read", "GET", "/api/v1/hr/employees/{employee_id}/onboarding-evaluation"),
    ApiBindingDef("hr:training-sign-in-sheet:create", "POST", "/api/v1/hr/training-sign-in-sheet"),
    ApiBindingDef("hr:training-notifications:create", "POST", "/api/v1/hr/training-notifications/send"),
    ApiBindingDef("hr:training-notifications:create", "GET", "/api/v1/hr/training-notifications/jobs/{job_id}"),
    ApiBindingDef("hr:training-select-tasks:create", "POST", "/api/v1/hr/training-select-tasks/send"),
    ApiBindingDef("hr:training-select-tasks:read", "GET", "/api/v1/hr/training-select-tasks/{token}"),
    ApiBindingDef("hr:training-select-tasks:update", "POST", "/api/v1/hr/training-select-tasks/{token}/submit"),
    ApiBindingDef("hr:training-select-tasks:read", "GET", "/api/v1/hr/training-select-tasks"),
    ApiBindingDef("hr:training-select-tasks:read", "GET", "/api/v1/hr/training-select-tasks/{token}/result"),
    ApiBindingDef("hr:training-notification:create", "POST", "/api/v1/hr/training-notification"),
    ApiBindingDef("hr:training-evaluation:create", "POST", "/api/v1/hr/training-evaluation"),
    ApiBindingDef("hr:onboarding-evaluation:create", "POST", "/api/v1/hr/onboarding-evaluation"),
    ApiBindingDef("hr:departments:read", "GET", "/api/v1/hr/departments"),
    ApiBindingDef("hr:departments:read", "GET", "/api/v1/hr/departments/{department_id}"),
    ApiBindingDef("hr:departments:read", "GET", "/api/v1/hr/org/departments"),
    ApiBindingDef("hr:departments:read", "GET", "/api/v1/hr/org/sync-status"),
    ApiBindingDef("hr:departments:sync", "POST", "/api/v1/hr/org/sync"),
    ApiBindingDef("hr:personnel:read", "GET", "/api/v1/hr/people"),
    ApiBindingDef("hr:personnel:read", "GET", "/api/v1/hr/people/departments"),
    ApiBindingDef("hr:personnel:read", "GET", "/api/v1/hr/people/{person_id}"),
    ApiBindingDef("hr:onboarding-records:read", "GET", "/api/v1/hr/onboarding-records"),
    ApiBindingDef("hr:onboarding-records:create", "POST", "/api/v1/hr/onboarding-records"),
    ApiBindingDef("hr:onboarding-records:read", "GET", "/api/v1/hr/onboarding-records/{record_id}"),
    ApiBindingDef("hr:onboarding-records:update", "PUT", "/api/v1/hr/onboarding-records/{record_id}"),
    ApiBindingDef("hr:onboarding-records:delete", "DELETE", "/api/v1/hr/onboarding-records/{record_id}"),
    ApiBindingDef("hr:departure-records:read", "GET", "/api/v1/hr/departure-records"),
    ApiBindingDef("hr:departure-records:create", "POST", "/api/v1/hr/departure-records"),
    ApiBindingDef("hr:departure-records:read", "GET", "/api/v1/hr/departure-records/{record_id}"),
    ApiBindingDef("hr:departure-records:update", "PUT", "/api/v1/hr/departure-records/{record_id}"),
    ApiBindingDef("hr:departure-records:delete", "DELETE", "/api/v1/hr/departure-records/{record_id}"),
    ApiBindingDef("hr:offboarding:read", "GET", "/api/v1/hr/offboarding/flows"),
    ApiBindingDef("hr:offboarding:self", "GET", "/api/v1/hr/offboarding/apply-link"),
    ApiBindingDef("hr:offboarding:self", "GET", "/api/v1/hr/offboarding/my-flows"),
    ApiBindingDef("hr:offboarding:self", "GET", "/api/v1/hr/offboarding/my-flows/{flow_id}"),
    ApiBindingDef("hr:offboarding:read", "GET", "/api/v1/hr/offboarding/flows/{flow_id}"),
    ApiBindingDef("hr:offboarding:manage", "POST", "/api/v1/hr/offboarding/flows/{flow_id}/sync"),
    ApiBindingDef("hr:offboarding:manage", "POST", "/api/v1/hr/offboarding/sync"),
    ApiBindingDef("hr:offboarding:manage", "PATCH", "/api/v1/hr/offboarding/flows/{flow_id}/person-info"),
    ApiBindingDef("hr:offboarding:clearance", "PATCH", "/api/v1/hr/offboarding/clearance/{item_id}"),
    ApiBindingDef(
        "hr:offboarding:clearance",
        "POST",
        "/api/v1/hr/offboarding/clearance/{item_id}/disable-erp-account",
    ),
    ApiBindingDef("hr:offboarding:manage", "POST", "/api/v1/hr/offboarding/flows/{flow_id}/close"),
    ApiBindingDef("hr:offboarding:manage", "POST", "/api/v1/hr/offboarding/flows/{flow_id}/archive"),
    ApiBindingDef("hr:offboarding:certificate", "POST", "/api/v1/hr/offboarding/flows/{flow_id}/certificate"),
    ApiBindingDef("hr:offboarding:certificate", "POST", "/api/v1/hr/offboarding/certificates/{cert_id}/void"),
    ApiBindingDef("hr:offboarding:certificate", "GET", "/api/v1/hr/offboarding/certificates/{cert_id}/download"),
    ApiBindingDef("hr:offboarding:action", "PATCH", "/api/v1/hr/offboarding/after-actions/{action_id}"),
    ApiBindingDef("hr:offboarding:read", "GET", "/api/v1/hr/offboarding/board"),
    ApiBindingDef("hr:offboarding:read", "GET", "/api/v1/hr/offboarding/reconciliation"),
    ApiBindingDef("hr:offboarding:manage", "POST", "/api/v1/hr/offboarding/reconciliation/run"),
    ApiBindingDef("hr:offboarding:manage", "POST", "/api/v1/hr/offboarding/reconciliation/{item_id}/backfill"),
    ApiBindingDef("hr:offboarding:manage", "POST", "/api/v1/hr/offboarding/reconciliation/{item_id}/ignore"),
    ApiBindingDef("hr:offboarding:self", "GET", "/api/v1/hr/offboarding/todos"),
    ApiBindingDef("hr:offboarding:manage", "POST", "/api/v1/hr/offboarding/alerts/remind"),
    ApiBindingDef("hr:system-settings:read", "GET", "/api/v1/hr/offboarding/feishu-health"),
    ApiBindingDef("hr:training-ledgers:read", "GET", "/api/v1/hr/training-ledgers"),
    ApiBindingDef("hr:training-ledgers:create", "POST", "/api/v1/hr/training-ledgers"),
    ApiBindingDef("hr:training-ledgers:read", "GET", "/api/v1/hr/training-ledgers/pages"),
    ApiBindingDef("hr:training-ledgers:create", "POST", "/api/v1/hr/training-ledgers/pages"),
    ApiBindingDef("hr:training-ledgers:export", "GET", "/api/v1/hr/training-ledgers/export"),
    ApiBindingDef("hr:training-ledgers:read", "GET", "/api/v1/hr/training-ledgers/{record_id}"),
    ApiBindingDef("hr:training-ledgers:update", "PUT", "/api/v1/hr/training-ledgers/{record_id}"),
    ApiBindingDef("hr:training-ledgers:delete", "DELETE", "/api/v1/hr/training-ledgers/{record_id}"),
    ApiBindingDef("hr:annual-training-plans:read", "GET", "/api/v1/hr/annual-training-plans"),
    ApiBindingDef("hr:annual-training-plans:create", "POST", "/api/v1/hr/annual-training-plans"),
    ApiBindingDef("hr:annual-training-plans:read", "GET", "/api/v1/hr/annual-training-plans/{plan_id}"),
    ApiBindingDef("hr:annual-training-plans:update", "PUT", "/api/v1/hr/annual-training-plans/{plan_id}"),
    ApiBindingDef("hr:annual-training-plans:delete", "DELETE", "/api/v1/hr/annual-training-plans/{plan_id}"),
    ApiBindingDef("hr:annual-training-plans:read", "GET", "/api/v1/hr/annual-training-plans/{plan_id}/items"),
    ApiBindingDef("hr:annual-training-plans:update", "PUT", "/api/v1/hr/annual-training-plans/{plan_id}/items/batch"),
    ApiBindingDef("hr:annual-training-plans:export", "GET", "/api/v1/hr/annual-training-plans/{plan_id}/export"),
    ApiBindingDef("hr:candidates:read", "GET", "/api/v1/hr/jobs/{job_id}"),
    ApiBindingDef("hr:candidates:read", "GET", "/api/v1/hr/candidates"),
    ApiBindingDef("hr:candidates:read", "POST", "/api/v1/hr/candidates/parse-preview"),
    ApiBindingDef("hr:candidates:create", "POST", "/api/v1/hr/candidates"),
    ApiBindingDef("hr:candidates:sync", "POST", "/api/v1/hr/candidates/sync-from-feishu"),
    ApiBindingDef("hr:candidates:sync", "GET", "/api/v1/hr/candidates/sync-status"),
    ApiBindingDef("hr:candidates:sync", "POST", "/api/v1/hr/candidates/{candidate_id}/sync-to-feishu"),
    ApiBindingDef("hr:candidates:read", "GET", "/api/v1/hr/candidates/{candidate_id}"),
    ApiBindingDef("hr:candidates:update", "PUT", "/api/v1/hr/candidates/{candidate_id}"),
    ApiBindingDef("hr:candidates:delete", "DELETE", "/api/v1/hr/candidates/{candidate_id}"),
    ApiBindingDef("hr:candidates:update", "PUT", "/api/v1/hr/candidates/{candidate_id}/recommendation-level"),
    ApiBindingDef("hr:candidates:read", "GET", "/api/v1/hr/candidates/{candidate_id}/resume-preview"),
    ApiBindingDef("hr:training-sessions:read", "GET", "/api/v1/hr/training-sessions"),
    ApiBindingDef("hr:training-sessions:create", "POST", "/api/v1/hr/training-sessions"),
    ApiBindingDef("hr:training-sessions:update", "PUT", "/api/v1/hr/training-sessions/{session_id}/status"),
    ApiBindingDef("hr:training-sessions:read", "GET", "/api/v1/hr/training-sessions/{session_id}"),
    ApiBindingDef("hr:training-sessions:update", "PUT", "/api/v1/hr/training-sessions/{session_id}"),
    ApiBindingDef("hr:training-sessions:delete", "DELETE", "/api/v1/hr/training-sessions/{session_id}"),
    ApiBindingDef("hr:training-sessions:create", "POST", "/api/v1/hr/training-sessions/{session_id}/send-select-tasks"),
    ApiBindingDef("hr:training-sessions:read", "GET", "/api/v1/hr/training-sessions/{session_id}/select-tasks"),
    ApiBindingDef("hr:training-specialists:read", "GET", "/api/v1/hr/training-specialists"),
    ApiBindingDef("hr:training-specialists:create", "POST", "/api/v1/hr/training-specialists"),
    ApiBindingDef("hr:training-specialists:delete", "DELETE", "/api/v1/hr/training-specialists/{specialist_id}"),
    ApiBindingDef("hr:training-specialists:sync", "POST", "/api/v1/hr/training-specialists/sync-feishu-openids"),
    ApiBindingDef("hr:training-teams:read", "GET", "/api/v1/hr/training-teams"),
    ApiBindingDef("hr:training-teams:create", "POST", "/api/v1/hr/training-teams"),
    ApiBindingDef("hr:training-teams:update", "PUT", "/api/v1/hr/training-teams/{team_id}"),
    ApiBindingDef("hr:training-teams:delete", "DELETE", "/api/v1/hr/training-teams/{team_id}"),
    ApiBindingDef("hr:prejob-training-templates:read", "GET", "/api/v1/hr/prejob-training-templates"),
    ApiBindingDef("hr:prejob-training-templates:update", "PUT", "/api/v1/hr/prejob-training-templates"),
    ApiBindingDef("hr:system-settings:read", "GET", "/api/v1/hr/system-settings"),
    ApiBindingDef("hr:system-settings:update", "PUT", "/api/v1/hr/system-settings"),
    ApiBindingDef("hr:turnover-analysis:read", "POST", "/api/v1/hr/turnover-analysis"),
    ApiBindingDef("hr:ai-exam:generate", "POST", "/api/v1/hr/ai-exam/generate"),
    ApiBindingDef("hr:ai-exam:export", "POST", "/api/v1/hr/ai-exam/export"),
    ApiBindingDef("production:batches:read", "GET", "/api/v1/production/batches"),
    ApiBindingDef("production:batches:read", "GET", "/api/v1/production/batches/{batch_id}"),
    ApiBindingDef("production:batches:create", "POST", "/api/v1/production/batches"),
    ApiBindingDef("production:batches:update", "PUT", "/api/v1/production/batches/{batch_id}"),
    ApiBindingDef("production:batches:update", "PUT", "/api/v1/production/batches/{batch_id}/status"),
    ApiBindingDef("production:batches:delete", "DELETE", "/api/v1/production/batches/{batch_id}"),
    ApiBindingDef("production:batches:read", "GET", "/api/v1/production/batches/{batch_id}/materials"),
    ApiBindingDef("production:batches:create", "POST", "/api/v1/production/batches/{batch_id}/materials"),
    ApiBindingDef("production:materials:update", "PUT", "/api/v1/production/materials/{material_id}"),
    ApiBindingDef("production:materials:delete", "DELETE", "/api/v1/production/materials/{material_id}"),
    ApiBindingDef("production:products:read", "GET", "/api/v1/production/products"),
    ApiBindingDef("production:products:read", "GET", "/api/v1/production/products/workshop/{workshop}"),
    ApiBindingDef("production:products:read", "GET", "/api/v1/production/products/{product_id}"),
    ApiBindingDef("production:products:create", "POST", "/api/v1/production/products"),
    ApiBindingDef("production:products:update", "PUT", "/api/v1/production/products/{product_id}"),
    ApiBindingDef("production:products:delete", "DELETE", "/api/v1/production/products/{product_id}"),
    ApiBindingDef("production:product-output:read", "GET", "/api/v1/production/product-output/workshops"),
    ApiBindingDef("production:product-output:read", "GET", "/api/v1/production/product-output"),
    ApiBindingDef("production:product-output:read", "GET", "/api/v1/production/product-output/summary"),
    ApiBindingDef("production:product-output:read", "GET", "/api/v1/production/product-output/batch-count"),
    ApiBindingDef("production:product-output:export", "POST", "/api/v1/production/product-output/export"),
    ApiBindingDef(
        "production:product-output:export",
        "GET",
        "/api/v1/production/product-output/export-jobs/{job_id}",
    ),
    ApiBindingDef(
        "production:product-output:export",
        "GET",
        "/api/v1/production/product-output/export-jobs/{job_id}/download",
    ),
    ApiBindingDef("production:product-output:read", "GET", "/api/v1/production/product-output/annual-review"),
    ApiBindingDef("production:product-output:export", "POST", "/api/v1/production/product-output/annual-review/export"),
    ApiBindingDef("production:product-output:read", "GET", "/api/v1/production/product-output/{record_id}"),
    ApiBindingDef("production:product-output:create", "POST", "/api/v1/production/product-output"),
    ApiBindingDef("production:product-output:update", "PUT", "/api/v1/production/product-output/{record_id}"),
    ApiBindingDef("production:product-output:delete", "DELETE", "/api/v1/production/product-output/batch"),
    ApiBindingDef("production:product-output:delete", "DELETE", "/api/v1/production/product-output/{record_id}"),
    ApiBindingDef("production:product-output:import", "POST", "/api/v1/production/product-output/import/preview"),
    ApiBindingDef("production:product-output:import", "POST", "/api/v1/production/product-output/import"),
    ApiBindingDef("production:product-output:import", "DELETE", "/api/v1/production/product-output/import/{batch_id}"),
    ApiBindingDef("production:product-output:import", "POST", "/api/v1/production/product-output/import-from-bitable"),
    ApiBindingDef(
        "production:product-output:import",
        "GET",
        "/api/v1/production/product-output/import-from-bitable/jobs/{job_id}",
    ),
    ApiBindingDef("production:product-sync-config:read", "GET", "/api/v1/production/product-sync-config/{product_id}"),
    ApiBindingDef("production:product-sync-config:create", "POST", "/api/v1/production/product-sync-config"),
    ApiBindingDef("production:product-sync-config:update", "PUT", "/api/v1/production/product-sync-config/{config_id}"),
    ApiBindingDef(
        "production:product-sync-config:delete", "DELETE", "/api/v1/production/product-sync-config/{config_id}"
    ),
    ApiBindingDef(
        "production:product-sync-config:sync", "POST", "/api/v1/production/product-sync-config/{product_id}/push"
    ),
    ApiBindingDef(
        "production:product-sync-config:sync", "POST", "/api/v1/production/product-sync-config/{product_id}/pull"
    ),
    ApiBindingDef(
        "production:product-sync-config:sync", "POST", "/api/v1/production/product-sync-config/{product_id}/sync"
    ),
    ApiBindingDef(
        "production:product-sync-config:read",
        "POST",
        "/api/v1/production/product-sync-config/{product_id}/preview-push",
    ),
    ApiBindingDef(
        "production:product-sync-config:read",
        "POST",
        "/api/v1/production/product-sync-config/{product_id}/preview-pull",
    ),
    ApiBindingDef(
        "production:product-sync-config:read",
        "GET",
        "/api/v1/production/product-sync-config/{product_id}/push-jobs/{job_id}",
    ),
    ApiBindingDef(
        "production:product-sync-config:read",
        "GET",
        "/api/v1/production/product-sync-config/{product_id}/pull-jobs/{job_id}",
    ),
    ApiBindingDef(
        "production:product-sync-config:read",
        "GET",
        "/api/v1/production/product-sync-config/{product_id}/sync-jobs/{job_id}",
    ),
    ApiBindingDef(
        "production:product-sync-config:read",
        "GET",
        "/api/v1/production/product-sync-config/{product_id}/preview-push-jobs/{job_id}",
    ),
    ApiBindingDef(
        "production:product-sync-config:read",
        "GET",
        "/api/v1/production/product-sync-config/{product_id}/preview-pull-jobs/{job_id}",
    ),
    ApiBindingDef(
        "production:product-sync-config:update",
        "POST",
        "/api/v1/production/product-sync-config/{product_id}/undo-last-sync",
    ),
    ApiBindingDef("production:pressure-dashboard:read", "GET", "/api/v1/production/pressure/dashboard"),
    ApiBindingDef("production:pressure-point-mappings:read", "GET", "/api/v1/production/pressure/point-mappings"),
    ApiBindingDef(
        "production:pressure-point-mappings:read", "GET", "/api/v1/production/pressure/point-mappings/check-unique"
    ),
    ApiBindingDef("production:pressure-point-mappings:create", "POST", "/api/v1/production/pressure/point-mappings"),
    ApiBindingDef(
        "production:pressure-point-mappings:read", "GET", "/api/v1/production/pressure/point-mappings/{mapping_id}"
    ),
    ApiBindingDef(
        "production:pressure-point-mappings:update", "PUT", "/api/v1/production/pressure/point-mappings/{mapping_id}"
    ),
    ApiBindingDef(
        "production:pressure-point-mappings:delete", "DELETE", "/api/v1/production/pressure/point-mappings/{mapping_id}"
    ),
    ApiBindingDef("production:pressure-records:read", "GET", "/api/v1/production/pressure/records"),
    ApiBindingDef("production:pressure-records:read", "GET", "/api/v1/production/pressure/records/merged"),
    ApiBindingDef("production:pressure-records:export", "GET", "/api/v1/production/pressure/records/export/by-area"),
    ApiBindingDef("production:pressure-records:create", "POST", "/api/v1/production/pressure/records/manual"),
    ApiBindingDef("production:pressure-records:create", "POST", "/api/v1/production/pressure/records/manual/batch"),
    ApiBindingDef("production:pressure-records:create", "POST", "/api/v1/production/pressure/records/ocr"),
    ApiBindingDef("production:pressure-records:create", "POST", "/api/v1/production/pressure/records/merged/delete"),
    ApiBindingDef(
        "production:pressure-records:delete", "POST", "/api/v1/production/pressure/records/merged/batch-delete"
    ),
    ApiBindingDef("production:pressure-records:create", "POST", "/api/v1/production/pressure/records/merged/update"),
    ApiBindingDef("production:pressure-records:read", "GET", "/api/v1/production/pressure/records/{record_id}"),
    ApiBindingDef(
        "production:pressure-records:update", "PATCH", "/api/v1/production/pressure/records/{record_id}/audit"
    ),
    ApiBindingDef("production:pressure-records:update", "PATCH", "/api/v1/production/pressure/records/batch-audit"),
    ApiBindingDef("production:pressure-records:delete", "DELETE", "/api/v1/production/pressure/records/{record_id}"),
    ApiBindingDef("production:pressure-records:delete", "POST", "/api/v1/production/pressure/records/batch-delete"),
    ApiBindingDef("production:pressure-audit:read", "GET", "/api/v1/production/pressure/audit/stats"),
    ApiBindingDef("production:pressure-ocr-tasks:read", "GET", "/api/v1/production/pressure/ocr-tasks"),
    ApiBindingDef("production:pressure-ocr-tasks:create", "POST", "/api/v1/production/pressure/ocr-tasks"),
    ApiBindingDef("production:pressure-ocr-tasks:read", "GET", "/api/v1/production/pressure/ocr-tasks/{task_id}"),
    ApiBindingDef(
        "production:pressure-ocr-tasks:update", "POST", "/api/v1/production/pressure/ocr-tasks/{task_id}/submit"
    ),
    ApiBindingDef("production:pressure-data-master:read", "GET", "/api/v1/production/pressure/data-master"),
    ApiBindingDef("production:pressure-data-master:create", "POST", "/api/v1/production/pressure/data-master"),
    ApiBindingDef("production:pressure-data-master:create", "POST", "/api/v1/production/pressure/data-master/batch"),
    ApiBindingDef("production:pressure-data-master:read", "GET", "/api/v1/production/pressure/data-master/{item_id}"),
    ApiBindingDef("production:pressure-data-master:update", "PUT", "/api/v1/production/pressure/data-master/{item_id}"),
    ApiBindingDef(
        "production:pressure-data-master:delete", "DELETE", "/api/v1/production/pressure/data-master/{item_id}"
    ),
    ApiBindingDef(
        "production:pressure-data-master:delete", "POST", "/api/v1/production/pressure/data-master/batch-delete"
    ),
    ApiBindingDef("production:pressure-notifications:read", "GET", "/api/v1/production/pressure/notifications"),
    ApiBindingDef(
        "production:pressure-notifications:update",
        "PATCH",
        "/api/v1/production/pressure/notifications/{notification_id}/read",
    ),
    ApiBindingDef(
        "production:pressure-notifications:update", "PATCH", "/api/v1/production/pressure/notifications/read-all"
    ),
    # ── 生产计划 / 销售计划主数据（M0）──
    ApiBindingDef("production:workshops:read", "GET", "/api/v1/production/plan-workshops"),
    ApiBindingDef("production:workshops:read", "GET", "/api/v1/production/plan-workshops/{workshop_id}"),
    ApiBindingDef("production:workshops:create", "POST", "/api/v1/production/plan-workshops"),
    ApiBindingDef("production:workshops:update", "PUT", "/api/v1/production/plan-workshops/{workshop_id}"),
    ApiBindingDef("production:workshops:delete", "DELETE", "/api/v1/production/plan-workshops/{workshop_id}"),
    ApiBindingDef("production:plan-steps:read", "GET", "/api/v1/production/plan-steps"),
    ApiBindingDef("production:plan-steps:read", "GET", "/api/v1/production/plan-steps/{step_id}"),
    ApiBindingDef("production:plan-steps:create", "POST", "/api/v1/production/plan-steps"),
    ApiBindingDef("production:plan-steps:update", "PUT", "/api/v1/production/plan-steps/{step_id}"),
    ApiBindingDef("production:plan-steps:delete", "DELETE", "/api/v1/production/plan-steps/{step_id}"),
    ApiBindingDef("production:workshop-steps:read", "GET", "/api/v1/production/plan-workshop-steps"),
    ApiBindingDef("production:workshop-steps:create", "POST", "/api/v1/production/plan-workshop-steps"),
    ApiBindingDef("production:workshop-steps:delete", "DELETE", "/api/v1/production/plan-workshop-steps/{link_id}"),
    ApiBindingDef("production:step-links:read", "GET", "/api/v1/production/plan-step-links"),
    ApiBindingDef("production:step-links:create", "POST", "/api/v1/production/plan-step-links"),
    ApiBindingDef("production:step-links:update", "PUT", "/api/v1/production/plan-step-links/{link_id}"),
    ApiBindingDef("production:step-links:delete", "DELETE", "/api/v1/production/plan-step-links/{link_id}"),
    ApiBindingDef("production:product-catalog:read", "GET", "/api/v1/production/product-catalog"),
    ApiBindingDef("production:product-catalog:read", "GET", "/api/v1/production/product-catalog/{product_id}"),
    ApiBindingDef("production:product-catalog:create", "POST", "/api/v1/production/product-catalog"),
    ApiBindingDef("production:product-catalog:update", "PUT", "/api/v1/production/product-catalog/{product_id}"),
    ApiBindingDef("production:product-catalog:delete", "DELETE", "/api/v1/production/product-catalog/{product_id}"),
    ApiBindingDef("production:customers:read", "GET", "/api/v1/production/customers"),
    ApiBindingDef("production:customers:read", "GET", "/api/v1/production/customers/{customer_id}"),
    ApiBindingDef("production:customers:create", "POST", "/api/v1/production/customers"),
    ApiBindingDef("production:customers:update", "PUT", "/api/v1/production/customers/{customer_id}"),
    ApiBindingDef("production:customers:delete", "DELETE", "/api/v1/production/customers/{customer_id}"),
    ApiBindingDef("production:salespeople:read", "GET", "/api/v1/production/salespeople"),
    ApiBindingDef("production:salespeople:read", "GET", "/api/v1/production/salespeople/{salesperson_id}"),
    ApiBindingDef("production:salespeople:create", "POST", "/api/v1/production/salespeople"),
    ApiBindingDef("production:salespeople:update", "PUT", "/api/v1/production/salespeople/{salesperson_id}"),
    ApiBindingDef("production:salespeople:delete", "DELETE", "/api/v1/production/salespeople/{salesperson_id}"),
    ApiBindingDef("production:batch-sizes:read", "GET", "/api/v1/production/batch-sizes"),
    ApiBindingDef("production:batch-sizes:read", "GET", "/api/v1/production/batch-sizes/{batch_size_id}"),
    ApiBindingDef("production:batch-sizes:create", "POST", "/api/v1/production/batch-sizes"),
    ApiBindingDef("production:batch-sizes:update", "PUT", "/api/v1/production/batch-sizes/{batch_size_id}"),
    ApiBindingDef("production:batch-sizes:delete", "DELETE", "/api/v1/production/batch-sizes/{batch_size_id}"),
    # ── 生产计划矩阵（M1）──
    ApiBindingDef("production:plans:read", "GET", "/api/v1/production/plans"),
    ApiBindingDef("production:plans:create", "POST", "/api/v1/production/plans"),
    ApiBindingDef("production:plans:read", "GET", "/api/v1/production/plans/{plan_id}"),
    ApiBindingDef("production:plans:update", "PUT", "/api/v1/production/plans/{plan_id}"),
    ApiBindingDef("production:plans:delete", "DELETE", "/api/v1/production/plans/{plan_id}"),
    ApiBindingDef("production:plans:submit", "POST", "/api/v1/production/plans/{plan_id}/submit"),
    ApiBindingDef("production:plans:review", "POST", "/api/v1/production/plans/{plan_id}/review"),
    ApiBindingDef("production:plans:approve", "POST", "/api/v1/production/plans/{plan_id}/approve"),
    ApiBindingDef("production:plans:read", "GET", "/api/v1/production/plans/{plan_id}/matrix"),
    ApiBindingDef("production:plans:read", "GET", "/api/v1/production/plans/{plan_id}/validation"),
    ApiBindingDef("production:plans:read", "GET", "/api/v1/production/plans/{plan_id}/step-summary"),
    ApiBindingDef("production:plans:read", "GET", "/api/v1/production/plans/{plan_id}/achievement"),
    ApiBindingDef("production:plans:export", "GET", "/api/v1/production/plans/{plan_id}/export"),
    ApiBindingDef("production:plans:create", "GET", "/api/v1/production/plans/next-no"),
    ApiBindingDef("production:plans:create", "GET", "/api/v1/production/plans/previous-locked"),
    ApiBindingDef("production:plans:import", "POST", "/api/v1/production/plans/import/inspect"),
    ApiBindingDef("production:plans:import", "POST", "/api/v1/production/plans/{plan_id}/import/preview"),
    ApiBindingDef("production:plans:import", "POST", "/api/v1/production/plans/{plan_id}/import/commit"),
    ApiBindingDef("production:plan-lines:read", "GET", "/api/v1/production/plans/{plan_id}/lines"),
    ApiBindingDef("production:plan-lines:create", "POST", "/api/v1/production/plans/{plan_id}/lines"),
    ApiBindingDef("production:plan-lines:update", "PUT", "/api/v1/production/lines/{line_id}"),
    ApiBindingDef("production:plan-lines:delete", "DELETE", "/api/v1/production/lines/{line_id}"),
    ApiBindingDef("production:plan-cells:update", "PUT", "/api/v1/production/lines/{line_id}/cells"),
    ApiBindingDef("production:plan-cells:update", "POST", "/api/v1/production/lines/{line_id}/actuals"),
    ApiBindingDef("production:plan-events:read", "GET", "/api/v1/production/lines/{line_id}/events"),
    ApiBindingDef("production:plan-events:create", "POST", "/api/v1/production/lines/{line_id}/events"),
    ApiBindingDef("production:plan-events:update", "PUT", "/api/v1/production/plan-events/{event_id}"),
    ApiBindingDef("production:plan-events:delete", "DELETE", "/api/v1/production/plan-events/{event_id}"),
    ApiBindingDef("production:plan-outsource:read", "GET", "/api/v1/production/lines/{line_id}/outsource"),
    ApiBindingDef("production:plan-outsource:create", "POST", "/api/v1/production/lines/{line_id}/outsource"),
    ApiBindingDef("production:plan-outsource:update", "PUT", "/api/v1/production/plan-outsource/{record_id}"),
    ApiBindingDef("production:plan-changes:read", "GET", "/api/v1/production/plan-changes"),
    ApiBindingDef("production:plan-changes:create", "POST", "/api/v1/production/plan-changes"),
    ApiBindingDef("production:plan-changes:approve", "POST", "/api/v1/production/plan-changes/{change_id}/approve"),
    # ── 销售计划（M2）──
    ApiBindingDef("production:sales-plans:read", "GET", "/api/v1/production/sales-plans"),
    ApiBindingDef("production:sales-plans:create", "POST", "/api/v1/production/sales-plans"),
    ApiBindingDef("production:sales-plans:create", "GET", "/api/v1/production/sales-plans/next-no"),
    ApiBindingDef("production:sales-plans:read", "GET", "/api/v1/production/sales-plans/{plan_id}"),
    ApiBindingDef("production:sales-plans:update", "PUT", "/api/v1/production/sales-plans/{plan_id}"),
    ApiBindingDef("production:sales-plans:delete", "DELETE", "/api/v1/production/sales-plans/{plan_id}"),
    ApiBindingDef("production:sales-plans:submit", "POST", "/api/v1/production/sales-plans/{plan_id}/submit"),
    ApiBindingDef("production:sales-plans:approve", "POST", "/api/v1/production/sales-plans/{plan_id}/approve"),
    ApiBindingDef("production:sales-plans:create", "POST", "/api/v1/production/sales-plans/{plan_id}/revise"),
    ApiBindingDef("production:sales-plans:read", "GET", "/api/v1/production/sales-plans/{plan_id}/versions"),
    ApiBindingDef("production:sales-plans:read", "GET", "/api/v1/production/sales-plans/{plan_id}/validation"),
    ApiBindingDef("production:sales-plans:export", "GET", "/api/v1/production/sales-plans/{plan_id}/export"),
    ApiBindingDef("production:sales-lines:read", "GET", "/api/v1/production/sales-plans/{plan_id}/lines"),
    ApiBindingDef("production:sales-lines:create", "POST", "/api/v1/production/sales-plans/{plan_id}/lines"),
    ApiBindingDef("production:sales-lines:update", "PUT", "/api/v1/production/sales-lines/{line_id}"),
    ApiBindingDef("production:sales-lines:delete", "DELETE", "/api/v1/production/sales-lines/{line_id}"),
    ApiBindingDef("production:sales-summaries:read", "GET", "/api/v1/production/sales-plans/{plan_id}/summaries"),
    ApiBindingDef("production:sales-summaries:create", "POST", "/api/v1/production/sales-plans/{plan_id}/summaries"),
    ApiBindingDef("production:sales-summaries:update", "PUT", "/api/v1/production/sales-summaries/{summary_id}"),
    ApiBindingDef("production:sales-deliveries:update", "POST", "/api/v1/production/sales-lines/{line_id}/delivery"),
    ApiBindingDef("production:sales-deliveries:update", "PUT", "/api/v1/production/sales-lines/{line_id}/delivery"),
    ApiBindingDef(
        "production:sales-deliveries:update", "POST", "/api/v1/production/sales-lines/{line_id}/delivery/cancel"
    ),
    ApiBindingDef(
        "production:sales-deliveries:read", "GET", "/api/v1/production/sales-lines/{line_id}/delivery-changes"
    ),
    ApiBindingDef("production:sales-deliveries:read", "GET", "/api/v1/production/sales-deliveries/pending"),
    ApiBindingDef("production:sales-deliveries:read", "GET", "/api/v1/production/sales-deliveries/overdue"),
    ApiBindingDef("production:stock-snapshots:read", "GET", "/api/v1/production/stock-snapshots"),
    ApiBindingDef("production:stock-snapshots:create", "POST", "/api/v1/production/stock-snapshots"),
    ApiBindingDef("production:stock-snapshots:update", "PUT", "/api/v1/production/stock-snapshots/{snapshot_id}"),
    ApiBindingDef("production:sales-gaps:read", "GET", "/api/v1/production/sales-gaps"),
    ApiBindingDef("production:sales-gaps:update", "POST", "/api/v1/production/sales-gaps/{gap_id}/push"),
    ApiBindingDef("production:sales-imports:read", "GET", "/api/v1/production/sales-imports/templates/{template_kind}"),
    ApiBindingDef("production:sales-imports:create", "POST", "/api/v1/production/sales-imports/shipments/preview"),
    ApiBindingDef("production:sales-imports:create", "POST", "/api/v1/production/sales-imports/shipments/import"),
    ApiBindingDef("production:sales-imports:create", "POST", "/api/v1/production/sales-imports/invoices/preview"),
    ApiBindingDef("production:sales-imports:create", "POST", "/api/v1/production/sales-imports/invoices/import"),
    ApiBindingDef(
        "production:sales-imports:create", "POST", "/api/v1/production/sales-imports/stock-snapshots/preview"
    ),
    ApiBindingDef("production:sales-imports:create", "POST", "/api/v1/production/sales-imports/stock-snapshots/import"),
    ApiBindingDef("production:sales-imports:create", "POST", "/api/v1/production/sales-plans/import/inspect"),
    ApiBindingDef("production:sales-imports:create", "POST", "/api/v1/production/sales-plans/{plan_id}/import"),
    ApiBindingDef("production:sales-imports:create", "POST", "/api/v1/production/sales-imports/sales-lines/preview"),
    ApiBindingDef("production:sales-imports:create", "POST", "/api/v1/production/sales-plans/{plan_id}/lines-import"),
    ApiBindingDef("production:sales-imports:delete", "DELETE", "/api/v1/production/sales-imports/{batch_id}"),
    ApiBindingDef("production:plan-analytics:read", "GET", "/api/v1/production/analytics/plan-accuracy"),
    ApiBindingDef("production:plan-analytics:read", "GET", "/api/v1/production/analytics/customer-structure"),
    ApiBindingDef("production:plan-analytics:read", "GET", "/api/v1/production/analytics/capacity-utilization"),
    ApiBindingDef("production:plan-analytics:read", "GET", "/api/v1/production/analytics/delivery-achievement"),
    # ── 存量接口补登记（2026-10-23，按路由实际权限码）──
    ApiBindingDef("platform:audit:read", "GET", "/api/v1/audit/logs/export"),
    ApiBindingDef("energy:alert-record:update", "DELETE", "/api/v1/energy/alerts/records/{record_id}"),
    ApiBindingDef("equipment:module:read", "GET", "/api/v1/equipment/"),
    ApiBindingDef("equipment:equipment:create", "POST", "/api/v1/equipment/categories"),
    ApiBindingDef("equipment:batch-import:create", "POST", "/api/v1/equipment/equipments/import-v4/batch"),
    ApiBindingDef("equipment:batch-import:read", "POST", "/api/v1/equipment/equipments/import-v4/preview"),
    ApiBindingDef("equipment:batch-import:create", "POST", "/api/v1/equipment/equipments/sync-excel"),
    ApiBindingDef("hr:module:read", "GET", "/api/v1/hr/"),
    ApiBindingDef("production:module:read", "GET", "/api/v1/production/"),
    ApiBindingDef("quality:module:read", "GET", "/api/v1/quality/"),
    ApiBindingDef("quality:capa:read", "GET", "/api/v1/quality/capas"),
    ApiBindingDef("quality:capa:create", "POST", "/api/v1/quality/capas"),
    ApiBindingDef("quality:capa:delete", "DELETE", "/api/v1/quality/capas/{capa_id}"),
    ApiBindingDef("quality:capa:read", "GET", "/api/v1/quality/capas/{capa_id}"),
    ApiBindingDef("quality:capa:update", "PUT", "/api/v1/quality/capas/{capa_id}"),
    ApiBindingDef("quality:capa:approve", "POST", "/api/v1/quality/capas/{capa_id}/approve"),
    ApiBindingDef("quality:capa:update", "POST", "/api/v1/quality/capas/{capa_id}/complete-part"),
    ApiBindingDef("quality:capa:approve", "POST", "/api/v1/quality/capas/{capa_id}/confirm-dept-head"),
    ApiBindingDef("quality:capa:approve", "POST", "/api/v1/quality/capas/{capa_id}/confirm-execution"),
    ApiBindingDef("quality:capa:update", "POST", "/api/v1/quality/capas/{capa_id}/evaluate"),
    ApiBindingDef("quality:capa:update", "POST", "/api/v1/quality/capas/{capa_id}/execution-tracks"),
    ApiBindingDef("quality:capa:update", "DELETE", "/api/v1/quality/capas/{capa_id}/execution-tracks/{track_id}"),
    ApiBindingDef("quality:capa:submit", "POST", "/api/v1/quality/capas/{capa_id}/resubmit"),
    ApiBindingDef("quality:capa:submit", "POST", "/api/v1/quality/capas/{capa_id}/submit"),
    ApiBindingDef("quality:doc-check:read", "GET", "/api/v1/quality/check/{check_id}/progress"),
    ApiBindingDef("quality:module:read", "GET", "/api/v1/quality/records/{record_id}"),
    ApiBindingDef("quality:doc-check:update", "POST", "/api/v1/quality/records/{record_id}/confirm"),
    ApiBindingDef("quality:sampling:read", "GET", "/api/v1/quality/sampling/retention-ledger/order/{order_id}"),
    ApiBindingDef("quality:standard:delete", "DELETE", "/api/v1/quality/standards/{standard_id}"),
    ApiBindingDef("quality:standard:read", "GET", "/api/v1/quality/standards/{standard_id}"),
    ApiBindingDef("quality:standard:update", "PUT", "/api/v1/quality/standards/{standard_id}"),
    ApiBindingDef("quality:standard:read", "GET", "/api/v1/quality/standards/{standard_id}/approvals"),
    ApiBindingDef("quality:standard:approve", "POST", "/api/v1/quality/standards/{standard_id}/approve"),
    ApiBindingDef("quality:standard:read", "GET", "/api/v1/quality/standards/{standard_id}/items"),
    ApiBindingDef("quality:standard:approve", "POST", "/api/v1/quality/standards/{standard_id}/obsolete"),
    ApiBindingDef("quality:standard:approve", "POST", "/api/v1/quality/standards/{standard_id}/reject"),
    ApiBindingDef("quality:standard:submit", "POST", "/api/v1/quality/standards/{standard_id}/submit"),
    ApiBindingDef("quality:static-data:create", "POST", "/api/v1/quality/static-data/chrom-column/batch-import"),
    ApiBindingDef("quality:module:read", "POST", "/api/v1/quality/static-data/chrom-column/{id}/increment-usage"),
    ApiBindingDef(
        "quality:static-data:update",
        "POST",
        "/api/v1/quality/static-data/hplc-reference/{id}/adjust-quantity",
    ),
    ApiBindingDef("quality:static-data:read", "GET", "/api/v1/quality/static-data/jobs/{job_id}"),
    ApiBindingDef("quality:doc-check:read", "GET", "/api/v1/quality/upload/{upload_id}/progress"),
    ApiBindingDef("registration:module:read", "GET", "/api/v1/registration/"),
    ApiBindingDef("registration:dossier:delete", "DELETE", "/api/v1/registration/dossier-writer/assets/{asset_id}"),
    ApiBindingDef("registration:dossier:update", "PATCH", "/api/v1/registration/dossier-writer/assets/{asset_id}"),
    ApiBindingDef(
        "registration:dossier:read",
        "POST",
        "/api/v1/registration/dossier-writer/assets/{asset_id}/split-preview",
    ),
    ApiBindingDef(
        "registration:dossier:read",
        "GET",
        "/api/v1/registration/dossier-writer/chapters/{chapter_code}/appendix-slots",
    ),
    ApiBindingDef(
        "registration:dossier:read",
        "GET",
        "/api/v1/registration/dossier-writer/chapters/{chapter_code}/asset-categories",
    ),
    ApiBindingDef(
        "registration:dossier:read",
        "GET",
        "/api/v1/registration/dossier-writer/chapters/{chapter_code}/field-mappings",
    ),
    ApiBindingDef("registration:dossier:read", "GET", "/api/v1/registration/dossier-writer/chapters/{chapter_id}"),
    ApiBindingDef(
        "registration:dossier:create",
        "POST",
        "/api/v1/registration/dossier-writer/chapters/{chapter_id}/ai-confirm",
    ),
    ApiBindingDef(
        "registration:dossier:read",
        "POST",
        "/api/v1/registration/dossier-writer/chapters/{chapter_id}/ai-preview",
    ),
    ApiBindingDef(
        "registration:dossier:read",
        "GET",
        "/api/v1/registration/dossier-writer/jobs/{job_id}",
    ),
    ApiBindingDef(
        "registration:dossier:read",
        "GET",
        "/api/v1/registration/dossier-writer/async-jobs/{job_id}",
    ),
    ApiBindingDef(
        "registration:dossier:update",
        "PATCH",
        "/api/v1/registration/dossier-writer/chapters/{chapter_id}/asset-usages/{asset_id}",
    ),
    ApiBindingDef(
        "registration:dossier:read",
        "GET",
        "/api/v1/registration/dossier-writer/chapters/{chapter_id}/assets",
    ),
    ApiBindingDef(
        "registration:dossier:create",
        "POST",
        "/api/v1/registration/dossier-writer/chapters/{chapter_id}/assets",
    ),
    ApiBindingDef(
        "registration:dossier:read",
        "GET",
        "/api/v1/registration/dossier-writer/chapters/{chapter_id}/available-assets",
    ),
    ApiBindingDef(
        "registration:dossier:read",
        "GET",
        "/api/v1/registration/dossier-writer/chapters/{chapter_id}/docx-file",
    ),
    ApiBindingDef(
        "registration:dossier:create",
        "POST",
        "/api/v1/registration/dossier-writer/chapters/{chapter_id}/fill-fields",
    ),
    ApiBindingDef(
        "registration:dossier:read",
        "GET",
        "/api/v1/registration/dossier-writer/chapters/{chapter_id}/fill-results",
    ),
    ApiBindingDef(
        "registration:dossier:read",
        "GET",
        "/api/v1/registration/dossier-writer/chapters/{chapter_id}/preview",
    ),
    ApiBindingDef(
        "registration:dossier:read",
        "GET",
        "/api/v1/registration/dossier-writer/chapters/{chapter_id}/selected-assets",
    ),
    ApiBindingDef(
        "registration:dossier:create",
        "POST",
        "/api/v1/registration/dossier-writer/chapters/{chapter_id}/split-confirm",
    ),
    ApiBindingDef("registration:dossier:create", "POST", "/api/v1/registration/dossier-writer/field-mappings/init-s6"),
    ApiBindingDef("registration:dossier:create", "POST", "/api/v1/registration/dossier-writer/field-mappings/init-s7"),
    ApiBindingDef("registration:dossier:read", "GET", "/api/v1/registration/dossier-writer/products"),
    ApiBindingDef("registration:dossier:create", "POST", "/api/v1/registration/dossier-writer/products"),
    ApiBindingDef("registration:dossier:delete", "DELETE", "/api/v1/registration/dossier-writer/products/{dossier_id}"),
    ApiBindingDef("registration:dossier:read", "GET", "/api/v1/registration/dossier-writer/products/{dossier_id}"),
    ApiBindingDef("registration:dossier:update", "PUT", "/api/v1/registration/dossier-writer/products/{dossier_id}"),
    ApiBindingDef(
        "registration:dossier:read",
        "GET",
        "/api/v1/registration/dossier-writer/products/{dossier_id}/chapters",
    ),
    ApiBindingDef(
        "registration:dossier:read",
        "GET",
        "/api/v1/registration/dossier-writer/products/{dossier_id}/download",
    ),
    ApiBindingDef(
        "registration:dossier:create",
        "POST",
        "/api/v1/registration/dossier-writer/products/{dossier_id}/export",
    ),
    ApiBindingDef(
        "registration:dossier:create",
        "POST",
        "/api/v1/registration/dossier-writer/products/{dossier_id}/match-assets",
    ),
    ApiBindingDef(
        "registration:dossier:create",
        "POST",
        "/api/v1/registration/dossier-writer/products/{dossier_id}/parse",
    ),
    ApiBindingDef(
        "registration:dossier:create",
        "POST",
        "/api/v1/registration/dossier-writer/products/{dossier_id}/templates",
    ),
    # ── docx-translator（文档翻译）──────────────────────────────
    ApiBindingDef("registration:docx-translator:create", "POST", "/api/v1/registration/docx-translator/jobs"),
    ApiBindingDef(
        "registration:docx-translator:read",
        "GET",
        "/api/v1/registration/docx-translator/jobs",
    ),
    ApiBindingDef(
        "registration:docx-translator:read",
        "GET",
        "/api/v1/registration/docx-translator/jobs/{job_id}",
    ),
    ApiBindingDef(
        "registration:docx-translator:read",
        "GET",
        "/api/v1/registration/docx-translator/jobs/{job_id}/files/{file_index}",
    ),
    ApiBindingDef("registration:docx-translator:read", "GET", "/api/v1/registration/docx-translator/glossary"),
    ApiBindingDef("registration:docx-translator:create", "POST", "/api/v1/registration/docx-translator/glossary"),
    ApiBindingDef(
        "registration:docx-translator:update",
        "PUT",
        "/api/v1/registration/docx-translator/glossary/{term_id}",
    ),
    ApiBindingDef(
        "registration:docx-translator:delete",
        "DELETE",
        "/api/v1/registration/docx-translator/glossary/{term_id}",
    ),
    ApiBindingDef(
        "registration:docx-translator:create",
        "POST",
        "/api/v1/registration/docx-translator/glossary/import",
    ),
    ApiBindingDef(
        "registration:docx-translator:read",
        "GET",
        "/api/v1/registration/docx-translator/glossary/export",
    ),
    ApiBindingDef(
        "registration:docx-translator:read",
        "GET",
        "/api/v1/registration/docx-translator/files",
    ),
    ApiBindingDef(
        "registration:docx-translator:read",
        "GET",
        "/api/v1/registration/docx-translator/files/{file_id}/download",
    ),
    # ── 任务级历史 ──
    ApiBindingDef(
        "registration:docx-translator:read",
        "GET",
        "/api/v1/registration/docx-translator/tasks",
    ),
    ApiBindingDef(
        "registration:docx-translator:read",
        "GET",
        "/api/v1/registration/docx-translator/tasks/{task_id}",
    ),
    ApiBindingDef(
        "registration:docx-translator:create",
        "POST",
        "/api/v1/registration/docx-translator/tasks/{task_id}/retranslate",
    ),
    # 删除任务：同文件删除，端点内判「创建人 or docx-translator:delete」
    ApiBindingDef(
        "registration:docx-translator:read",
        "DELETE",
        "/api/v1/registration/docx-translator/tasks/{task_id}",
    ),
    # 删除历史文件：端点只要求 read，内部再判「创建人 or docx-translator:delete」，
    # 因此这里绑定 read 才是实际生效的权限码。
    ApiBindingDef(
        "registration:docx-translator:read",
        "DELETE",
        "/api/v1/registration/docx-translator/files/{file_id}",
    ),
    # 智能体 - PPT 配音视频
    ApiBindingDef("agent:ppt-video:read", "GET", "/api/v1/agent/voices"),
    ApiBindingDef("agent:ppt-video:read", "GET", "/api/v1/agent/ppt-videos"),
    ApiBindingDef("agent:ppt-video:manage", "POST", "/api/v1/agent/ppt-videos"),
    ApiBindingDef(
        "agent:ppt-video:read",
        "GET",
        "/api/v1/agent/ppt-videos/versions/{version_id}/manifest",
    ),
    ApiBindingDef(
        "agent:ppt-video:read",
        "GET",
        "/api/v1/agent/ppt-videos/versions/{version_id}/file",
    ),
    ApiBindingDef("agent:ppt-video:read", "GET", "/api/v1/agent/ppt-videos/{project_id}"),
    ApiBindingDef("agent:ppt-video:manage", "PATCH", "/api/v1/agent/ppt-videos/{project_id}"),
    ApiBindingDef("agent:ppt-video:manage", "DELETE", "/api/v1/agent/ppt-videos/{project_id}"),
    ApiBindingDef(
        "agent:ppt-video:manage",
        "PUT",
        "/api/v1/agent/ppt-videos/{project_id}/slides/{slide_no}",
    ),
    ApiBindingDef(
        "agent:ppt-video:manage",
        "POST",
        "/api/v1/agent/ppt-videos/{project_id}/slides/{slide_no}/preview",
    ),
    ApiBindingDef(
        "agent:ppt-video:read",
        "GET",
        "/api/v1/agent/ppt-videos/{project_id}/slides/{slide_no}/image",
    ),
    ApiBindingDef(
        "agent:ppt-video:read",
        "GET",
        "/api/v1/agent/ppt-videos/{project_id}/slides/{slide_no}/audio",
    ),
    ApiBindingDef("agent:ppt-video:manage", "POST", "/api/v1/agent/ppt-videos/{project_id}/render"),
    ApiBindingDef("agent:ppt-video:manage", "POST", "/api/v1/agent/ppt-videos/{project_id}/script-ai"),
    # 页图重生成与状态查询：重试属写操作，状态查询只读（左栏进度条轮询）
    ApiBindingDef("agent:ppt-video:manage", "POST", "/api/v1/agent/ppt-videos/{project_id}/page-images"),
    ApiBindingDef(
        "agent:ppt-video:read",
        "GET",
        "/api/v1/agent/ppt-videos/{project_id}/page-images/status",
    ),
    ApiBindingDef("agent:ppt-video:read", "GET", "/api/v1/agent/ppt-videos/{project_id}/job"),
    # 解析进度：只读查询 / 失败重试（写，复用 manage）
    ApiBindingDef("agent:ppt-video:read", "GET", "/api/v1/agent/ppt-videos/{project_id}/parse"),
    ApiBindingDef("agent:ppt-video:manage", "POST", "/api/v1/agent/ppt-videos/{project_id}/parse"),
    # 异步任务进度与产物（试听 / 换源预览）：只读
    ApiBindingDef("agent:ppt-video:read", "GET", "/api/v1/agent/ppt-videos/{project_id}/jobs/{job_id}"),
    ApiBindingDef("agent:ppt-video:read", "GET", "/api/v1/agent/ppt-videos/{project_id}/versions"),
    # 智能体 - AI 配置（自定义模型与全局默认模型；全局写入在函数内再校验平台管理员）
    ApiBindingDef("agent:ppt-video:read", "GET", "/api/v1/agent/ai-configs"),
    ApiBindingDef("agent:ppt-video:manage", "POST", "/api/v1/agent/ai-configs"),
    ApiBindingDef("agent:ppt-video:read", "PUT", "/api/v1/agent/ai-configs/global"),
    ApiBindingDef("agent:ppt-video:manage", "POST", "/api/v1/agent/ai-configs/test"),
    ApiBindingDef("agent:ppt-video:manage", "POST", "/api/v1/agent/ai-configs/models"),
    ApiBindingDef("agent:ppt-video:manage", "PATCH", "/api/v1/agent/ai-configs/{config_id}"),
    ApiBindingDef("agent:ppt-video:manage", "DELETE", "/api/v1/agent/ai-configs/{config_id}"),
    # 智能体 - 项目级 AI 设置、讲稿改写与修订回滚
    ApiBindingDef("agent:ppt-video:manage", "PUT", "/api/v1/agent/ppt-videos/{project_id}/ai"),
    ApiBindingDef("agent:ppt-video:manage", "POST", "/api/v1/agent/ppt-videos/{project_id}/script-rewrite"),
    ApiBindingDef("agent:ppt-video:read", "GET", "/api/v1/agent/ppt-videos/{project_id}/revisions"),
    ApiBindingDef(
        "agent:ppt-video:manage",
        "POST",
        "/api/v1/agent/ppt-videos/{project_id}/revisions/{revision_id}/rollback",
    ),
    # 智能体 - 换源
    ApiBindingDef("agent:ppt-video:manage", "POST", "/api/v1/agent/ppt-videos/{project_id}/source"),
    ApiBindingDef("agent:ppt-video:manage", "POST", "/api/v1/agent/ppt-videos/{project_id}/source/apply"),
    ApiBindingDef("agent:ppt-video:read", "GET", "/api/v1/agent/ppt-videos/{project_id}/source/file"),
    # 智能体 - 页级轻量编辑
    ApiBindingDef(
        "agent:ppt-video:manage",
        "GET",
        "/api/v1/agent/ppt-videos/{project_id}/slides/{slide_uid}/shapes",
    ),
    ApiBindingDef(
        "agent:ppt-video:manage",
        "PUT",
        "/api/v1/agent/ppt-videos/{project_id}/slides/{slide_uid}/edit-text",
    ),
    ApiBindingDef(
        "agent:ppt-video:manage",
        "POST",
        "/api/v1/agent/ppt-videos/{project_id}/slides/{slide_uid}/edit-image",
    ),
    # 智能体 - 页级覆盖度重算、区域清单与缩略图
    ApiBindingDef(
        "agent:ppt-video:manage",
        "POST",
        "/api/v1/agent/ppt-videos/{project_id}/slides/{slide_uid}/recheck-coverage",
    ),
    ApiBindingDef(
        "agent:ppt-video:read",
        "GET",
        "/api/v1/agent/ppt-videos/{project_id}/slides/{slide_uid}/regions",
    ),
    ApiBindingDef(
        "agent:ppt-video:read",
        "GET",
        "/api/v1/agent/ppt-videos/{project_id}/slides/{slide_no}/thumb",
    ),
)
# ── 登录入口 / 当前用户自取（豁免绑定兜底）─────────────────────────
# 这些接口无法绑定权限码，若按「未登记即 403」处理，开启
# `PERMISSION_ENFORCE_ENABLED` 后登录会整体挂掉：
# - 登录入口（auth/*）：调用方还没登录，不可能持有权限码；
# - 当前用户自取（me）：只要求「已登录」，权限判定交给路由自身的 require_user；
# - 外部系统回调（webhook）：飞书服务器无用户登录态，改用回调签名/token 校验；
# - 登录即可的公共能力（选人下拉）：内容已按最小面收口，不设独立权限码。
# 因此它们只做豁免登记，不参与权限绑定。
EXEMPT_ROUTES: tuple[tuple[str, str], ...] = (
    ("GET", "/api/v1/identity/auth/login"),
    ("GET", "/api/v1/identity/auth/callback"),
    ("GET", "/api/v1/identity/auth/logout"),
    ("POST", "/api/v1/identity/auth/local/login"),
    ("POST", "/api/v1/identity/auth/test-login"),
    ("GET", "/api/v1/identity/me"),
    # 自助改密：任何登录用户都可能需要（尤其被标记「首登强制改密」时），
    # 不挂权限码，判定交给路由自身的 require_user
    ("POST", "/api/v1/identity/me/password"),
    # 选人下拉（人员查询）：各业务模块表单、模块负责人授权页都要用，
    # 只要求登录，不挂权限码 —— 否则模块负责人必须先持有一枚平台级权限才能选人。
    # 返回内容已收口为「HR 在册 + 启用账号」的姓名/账号/部门/职务/头像，不含联系方式。
    ("GET", "/api/v1/identity/users/lookup"),
    # 选人下拉（HR 主数据）：PersonSelect / DepartmentTreeSelect 的数据源，
    # 端点只有 RequiredUser（modules/hr/directory_api.py），不挂权限码。
    ("GET", "/api/v1/hr/directory/departments"),
    ("GET", "/api/v1/hr/directory/people"),
    # 菜单栏配置读取：每个登录用户的导航渲染都要读，只要求已登录（写操作用 ops:manage）
    ("GET", "/api/v1/system/menus/config"),
    # 模块联系人（无权限页「找谁申请」）：调用方就是无该模块权限的用户，
    # 不能要求任何业务/平台权限码；返回内容已收口为模块代表与负责人的姓名。
    ("GET", "/api/v1/permission/module-contacts/{module_code}"),
    # 飞书审批完成回调：由飞书服务器发起，不可能携带用户 JWT，
    # 鉴权改为「verification token + 签名校验」（见 hr/api.py 的回调校验）。
    ("POST", "/api/v1/hr/webhook/feishu-approval"),
    # Livzon 助手飞书交互卡片 HTTP 回调：由飞书服务器发起，不可能携带用户 JWT，
    # 鉴权改为「Encrypt Key 签名 + Verification Token 校验」（见 identity/api.py）。
    ("POST", "/api/v1/identity/feishu/card-callback"),
    # 访问记录上报：所有登录用户都会产生页面访问，不挂权限码；
    # 查询与导出在 api_bindings 里挂 platform:audit:read。
    ("POST", "/api/v1/audit/access-events"),
    # 首页工作台：登录用户只读自己的待办 / 流程，不挂模块权限码；
    # 内部按 effective_permission_codes 逐数据源门控（无权限的源不返回数据）。
    ("GET", "/api/v1/workbench/overview"),
)


# ── 便捷索引 ──────────────────────────────────────────────────────

PERMISSIONS_BY_CODE: dict[str, PermissionDef] = {p.code: p for p in ALL_PERMISSIONS}
ROLES_BY_CODE: dict[str, RoleDef] = {r.code: r for r in ALL_BUILTIN_ROLES}
BINDINGS_BY_ROUTE: dict[tuple[str, str], ApiBindingDef] = {(b.method, b.route_template): b for b in API_BINDINGS}

# 受保护路由前缀：这些前缀下的请求必须已登记绑定，否则 403
PROTECTED_ROUTE_PREFIXES: tuple[str, ...] = tuple(
    f"/api/v1/{module.path.lstrip('/')}" for module in BUSINESS_MODULES
) + (
    "/api/v1/permission",
    "/api/v1/identity",
    "/api/v1/system",
    "/api/v1/audit",
)


def is_protected_route(path: str) -> bool:
    """判断路由是否属于受保护前缀。"""
    return any(path == prefix or path.startswith(prefix + "/") for prefix in PROTECTED_ROUTE_PREFIXES)


# ── 按模块灰度强制 ────────────────────────────────────────────────
# `PERMISSION_ENFORCE_MODULES`（config.py）允许只对已完成绑定的模块开强制，
# 未完成的模块暂不受兜底影响（接入一个开一个，避免一刀切 403）。

# 路径前缀 → 模块码（含平台域伪模块码，用于灰度集合取值）
_PREFIX_TO_MODULE: dict[str, str] = {
    **{f"/api/v1/{m.path.lstrip('/')}": m.code for m in BUSINESS_MODULES},
    "/api/v1/permission": "permission",
    "/api/v1/identity": "identity",
    "/api/v1/system": "system",
    "/api/v1/audit": "audit",
}

# 灰度集合可用模块码全集（校验配置拼写用）
ENFORCEABLE_MODULE_CODES: frozenset[str] = frozenset(_PREFIX_TO_MODULE.values())

# ── 已完成接入的模块（CI 完整性门禁范围）─────────────────────────
# 模块的全部接口绑定登记完成后，把模块码加到这里：
# - scripts/ci/check_permissions.py 会对它执行完整性校验
#   （每个路由都有绑定或豁免、每个 require_permission 码都存在）；
# - 此后才允许把该模块码加入部署配置的 PERMISSION_ENFORCE_MODULES 开强制。
ENFORCE_READY_MODULES: tuple[str, ...] = (
    "research",
    "environment",
    "administration",
    "warehouse",
    "procurement",
    "safety",
    "energy",
    "equipment",
    "registration",
    "quality",
    "hr",
    "production",
    "agent",
)


def module_for_path(path: str) -> str | None:
    """反查请求路径所属模块码；非受保护路径返回 None。"""
    for prefix, code in _PREFIX_TO_MODULE.items():
        if path == prefix or path.startswith(prefix + "/"):
            return code
    return None


def is_enforced_route(path: str, enabled_modules: frozenset[str]) -> bool:
    """该路径是否处于强制兜底范围：受保护 且 （灰度集合为空=全部 / 或所属模块在集合内）。"""
    code = module_for_path(path)
    if code is None:
        return False
    return not enabled_modules or code in enabled_modules
