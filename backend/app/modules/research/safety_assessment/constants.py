"""反应安全评估的枚举与阈值常量。

阈值来源：GB/T 42300-2022《精细化工反应安全风险评估规范》。
所有判定表集中在此处，service 层只做查表，便于表驱动测试 1:1 对照标准。
"""

from typing import Final

# ---------------------------------------------------------------- 风险等级
GRADE_LOW: Final = "low"
GRADE_MEDIUM: Final = "medium"
GRADE_HIGH: Final = "high"
GRADE_UNKNOWN: Final = "unknown"

GRADE_LABELS: Final[dict[str, str]] = {
    GRADE_LOW: "低风险",
    GRADE_MEDIUM: "中风险",
    GRADE_HIGH: "高风险",
    GRADE_UNKNOWN: "未评估",
}

# 等级排序：用于「取最严重」与卡片色块
GRADE_ORDER: Final[dict[str, int]] = {
    GRADE_UNKNOWN: 0,
    GRADE_LOW: 1,
    GRADE_MEDIUM: 2,
    GRADE_HIGH: 3,
}

# ---------------------------------------------------------------- 反应状态
REACTION_STATUS_DRAFT: Final = "draft"
REACTION_STATUS_ASSESSING: Final = "assessing"
REACTION_STATUS_ASSESSED: Final = "assessed"
REACTION_STATUS_FAILED: Final = "failed"

#: 反应状态中文标签（报告与导出使用）
REACTION_STATUS_LABELS: Final[dict[str, str]] = {
    REACTION_STATUS_DRAFT: "草稿",
    REACTION_STATUS_ASSESSING: "评估中",
    REACTION_STATUS_ASSESSED: "已评估",
    REACTION_STATUS_FAILED: "评估失败",
}

REACTION_STATUSES: Final = (
    REACTION_STATUS_DRAFT,
    REACTION_STATUS_ASSESSING,
    REACTION_STATUS_ASSESSED,
    REACTION_STATUS_FAILED,
)

# ---------------------------------------------------------------- 运行状态
RUN_STATUS_RUNNING: Final = "running"
RUN_STATUS_SUCCEEDED: Final = "succeeded"
RUN_STATUS_FAILED: Final = "failed"

RUN_STATUSES: Final = (RUN_STATUS_RUNNING, RUN_STATUS_SUCCEEDED, RUN_STATUS_FAILED)

# 阶段文案：写入 background_jobs.result["stage"]，前端轮询展示
STAGE_QUEUED: Final = "排队中"
STAGE_PARSING: Final = "解析方程式"
STAGE_BALANCING: Final = "校验配平"
STAGE_HAZARD: Final = "查询物质危害"
STAGE_SDS: Final = "解析 SDS"
STAGE_THERMAL: Final = "计算热风险指标"
STAGE_FEEDING: Final = "评估投料风险"
STAGE_WASTE: Final = "推断三废"
STAGE_REGULATORY: Final = "比对法规清单"
STAGE_SAVING: Final = "写入评估结果"
STAGE_DONE: Final = "完成"

STAGE_SEQUENCE: Final = (
    STAGE_QUEUED,
    STAGE_PARSING,
    STAGE_BALANCING,
    STAGE_HAZARD,
    STAGE_SDS,
    STAGE_THERMAL,
    STAGE_FEEDING,
    STAGE_WASTE,
    STAGE_REGULATORY,
    STAGE_SAVING,
    STAGE_DONE,
)

# ---------------------------------------------------------------- 物料角色
ROLE_REACTANT: Final = "reactant"
ROLE_PRODUCT: Final = "product"
ROLE_REAGENT: Final = "reagent"
ROLE_SOLVENT: Final = "solvent"
ROLE_CATALYST: Final = "catalyst"
ROLE_IMPURITY: Final = "impurity"

MATERIAL_ROLES: Final = (
    ROLE_REACTANT,
    ROLE_PRODUCT,
    ROLE_REAGENT,
    ROLE_SOLVENT,
    ROLE_CATALYST,
    ROLE_IMPURITY,
)

MATERIAL_ROLE_LABELS: Final[dict[str, str]] = {
    ROLE_REACTANT: "反应物",
    ROLE_PRODUCT: "产物",
    ROLE_REAGENT: "试剂",
    ROLE_SOLVENT: "溶剂",
    ROLE_CATALYST: "催化剂",
    ROLE_IMPURITY: "杂质",
}

# ---------------------------------------------------------------- 方程式格式
EQUATION_FORMATS: Final = ("cdxml", "cdx", "int", "manual")

# ---------------------------------------------------------------- 发现分类
FINDING_CATEGORY_THERMAL: Final = "thermal"
FINDING_CATEGORY_HAZARD: Final = "hazard"
FINDING_CATEGORY_FEEDING: Final = "feeding"
FINDING_CATEGORY_WASTE: Final = "waste"
FINDING_CATEGORY_REGULATORY: Final = "regulatory"

FINDING_CATEGORIES: Final = (
    FINDING_CATEGORY_THERMAL,
    FINDING_CATEGORY_HAZARD,
    FINDING_CATEGORY_FEEDING,
    FINDING_CATEGORY_WASTE,
    FINDING_CATEGORY_REGULATORY,
)

FINDING_CATEGORY_LABELS: Final[dict[str, str]] = {
    FINDING_CATEGORY_THERMAL: "热风险",
    FINDING_CATEGORY_HAZARD: "物质危害",
    FINDING_CATEGORY_FEEDING: "投料",
    FINDING_CATEGORY_WASTE: "三废",
    FINDING_CATEGORY_REGULATORY: "法规",
}

SEVERITY_LABELS: Final[dict[str, str]] = {
    "info": "提示",
    "low": "低",
    "medium": "中",
    "high": "高",
}

# ---------------------------------------------------------------- 三废类型
WASTE_GAS: Final = "gas"
WASTE_LIQUID: Final = "liquid"
WASTE_SOLID: Final = "solid"

WASTE_TYPES: Final = (WASTE_GAS, WASTE_LIQUID, WASTE_SOLID)

WASTE_LABELS: Final[dict[str, str]] = {
    WASTE_GAS: "废气",
    WASTE_LIQUID: "废液",
    WASTE_SOLID: "固废",
}

# ---------------------------------------------------------------- GB/T 42300 判定表
# 字段含义见 service/thermal.py；此处只放数值阈值，单位与实际工艺一致（℃、h、kJ/kg）
THERMAL_THRESHOLDS: Final[dict[str, dict[str, float]]] = {
    # 工艺温度 Tp 与起始分解温度 T_D24 的差值
    "tp_td24": {"low": 50.0, "medium": 20.0},
    # 最大反应速率到达时间 TMRad
    "tmrad": {"low": 24.0, "medium": 8.0},
    # 绝热温升 ΔTad
    "delta_tad": {"low": 50.0, "medium": 200.0},
    # 最高温度 MTSR 与 MTT 的差值
    "mtsr_mtt": {"low": 50.0, "medium": 20.0},
    # 分解热（kJ/kg）
    "decomposition_heat": {"low": 400.0, "medium": 1000.0},
}

# 热风险五项指标：顺序即前端展示顺序
THERMAL_INDICATORS: Final = ("tp_td24", "tmrad", "delta_tad", "mtsr_mtt", "decomposition_heat")

# 判定方向：差值类「越大越安全」，绝热温升/分解热「越小越安全」
THERMAL_DIRECTION: Final[dict[str, str]] = {
    "tp_td24": "higher_safer",
    "tmrad": "higher_safer",
    "delta_tad": "lower_safer",
    "mtsr_mtt": "higher_safer",
    "decomposition_heat": "lower_safer",
}

THERMAL_INDICATOR_LABELS: Final[dict[str, str]] = {
    "tp_td24": "工艺温度与分解温度差",
    "tmrad": "最大反应速率到达时间",
    "delta_tad": "绝热温升",
    "mtsr_mtt": "MTSR 与 MTT 差值",
    "decomposition_heat": "分解热",
}

# 放热报告 PDF 中需要抽取的 8 个参数键（与报告模板措辞解耦）
THERMAL_PARAM_KEYS: Final = (
    "tp",
    "mtt",
    "mtsr",
    "tmrad",
    "td24",
    "delta_tad",
    "delta_h",
    "decomposition_heat",
)

THERMAL_PARAM_LABELS: Final[dict[str, str]] = {
    "tp": "工艺温度 Tp",
    "mtt": "最大技术温度 MTT",
    "mtsr": "最高合成反应温度 MTSR",
    "tmrad": "TMRad",
    "td24": "T_D24",
    "delta_tad": "绝热温升 ΔTad",
    "delta_h": "反应热 ΔH",
    "decomposition_heat": "分解热",
}

# ---------------------------------------------------------------- GB/T 42300 五项评级
# 与上面三档判定（THERMAL_THRESHOLDS）并存，用途不同：
# - 三档判定（low/medium/high）供「一键评估」汇总为卡片上的综合等级；
# - 五项评级（1~4 级 / I~III / 1~5 级）供热释放页签按国标表 2.3~2.5、图 2.2、图 2.3 展示明细。
# 两者阈值口径不同，不要互相替代。

GBT_RATING_DECOMPOSITION: Final = "decomposition"
GBT_RATING_SEVERITY: Final = "severity"
GBT_RATING_LIKELIHOOD: Final = "likelihood"
GBT_RATING_MATRIX: Final = "matrix"
GBT_RATING_HAZARD: Final = "hazard"

# 五项评级的展示顺序
GBT_RATINGS: Final = (
    GBT_RATING_DECOMPOSITION,
    GBT_RATING_SEVERITY,
    GBT_RATING_LIKELIHOOD,
    GBT_RATING_MATRIX,
    GBT_RATING_HAZARD,
)

GBT_RATING_LABELS: Final[dict[str, str]] = {
    GBT_RATING_DECOMPOSITION: "物质分解热评估",
    GBT_RATING_SEVERITY: "失控严重度评估",
    GBT_RATING_LIKELIHOOD: "失控可能性评估",
    GBT_RATING_MATRIX: "风险矩阵评估",
    GBT_RATING_HAZARD: "工艺危险度评估",
}

# 每项评级依据的参数（用于「缺参数所以评不出」的提示）
GBT_RATING_PARAMS: Final[dict[str, tuple[str, ...]]] = {
    GBT_RATING_DECOMPOSITION: ("decomposition_heat",),
    GBT_RATING_SEVERITY: ("delta_tad",),
    GBT_RATING_LIKELIHOOD: ("tmrad",),
    GBT_RATING_MATRIX: ("delta_tad", "tmrad"),
    GBT_RATING_HAZARD: ("tp", "mtt", "mtsr", "td24"),
}

# 物质分解热 ΔH (J/g)：<400 → 1级，≤1200 → 2级，<3000 → 3级，否则 4级
GBT_DECOMPOSITION_THRESHOLDS: Final = (400.0, 1200.0, 3000.0)
# 失控严重度 ΔTad (K)：≤50 → 1级，<200 → 2级，<400 → 3级，否则 4级
GBT_SEVERITY_THRESHOLDS: Final = (50.0, 200.0, 400.0)
# 失控可能性 TMRad (h)：≥24 → 1级，>8 → 2级，>1 → 3级，否则 4级
GBT_LIKELIHOOD_THRESHOLDS: Final = (24.0, 8.0, 1.0)

GBT_LEVEL_LABELS: Final = ("1级", "2级", "3级", "4级", "5级")

# 风险矩阵 I~III：键为 (失控可能性等级, 失控严重度等级)，源自国标图 2.2
GBT_RISK_MATRIX: Final[dict[tuple[int, int], str]] = {
    (1, 1): "I",
    (1, 2): "I",
    (1, 3): "I",
    (1, 4): "II",
    (2, 1): "I",
    (2, 2): "II",
    (2, 3): "II",
    (2, 4): "III",
    (3, 1): "I",
    (3, 2): "II",
    (3, 3): "III",
    (3, 4): "III",
    (4, 1): "II",
    (4, 2): "III",
    (4, 3): "III",
    (4, 4): "III",
}

# 风险矩阵等级 → 展示用风险色（与总览卡片的等级色板对齐）
GBT_MATRIX_SEVERITY: Final[dict[str, str]] = {
    "I": "low",
    "II": "medium",
    "III": "high",
}

# 每项评级的判级口径说明（前端展示，帮助使用者理解为什么是这个等级）
GBT_RATING_HINTS: Final[dict[str, str]] = {
    GBT_RATING_DECOMPOSITION: "ΔH <400 → 1级；≤1200 → 2级；<3000 → 3级；≥3000 → 4级",
    GBT_RATING_SEVERITY: "ΔTad ≤50 → 1级；<200 → 2级；<400 → 3级；≥400 → 4级",
    GBT_RATING_LIKELIHOOD: "TMRad ≥24h → 1级；>8h → 2级；>1h → 3级；≤1h → 4级",
    GBT_RATING_MATRIX: "严重度 × 可能性 查图 2.2 得 I / II / III",
    GBT_RATING_HAZARD: "按 Tp、MTT、MTSR、TD24 的大小关系判 1~5 级（图 2.3）",
}

GBT_RATING_UNITS: Final[dict[str, str]] = {
    GBT_RATING_DECOMPOSITION: "J/g",
    GBT_RATING_SEVERITY: "K",
    GBT_RATING_LIKELIHOOD: "h",
    GBT_RATING_MATRIX: "",
    GBT_RATING_HAZARD: "",
}
