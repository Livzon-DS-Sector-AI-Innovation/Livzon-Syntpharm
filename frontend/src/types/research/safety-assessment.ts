/**
 * 反应安全评估 —— 与后端 `schemas.OverviewResponse` 一一对应的类型。
 *
 * 后端字段为 snake_case，前端不做重命名，避免与 OpenAPI 契约漂移。
 */

import { NEUTRAL, SEMANTIC } from '@/lib/design'
import type { components, paths } from '@/types/generated/schema'

type Schemas = components['schemas']
type SafetyFilePaths = Extract<
  keyof paths,
  `/api/v1/research/safety-assessment/reactions/{reaction_id}/files/${string}`
>

export type SaRiskGrade = Schemas['ProjectOverviewItem']['max_grade']

/** 总览卡片里的单个反应步骤摘要 */
export type SaReactionSummary = Schemas['ReactionSummary']

/** 总览卡片：一个研发项目及其下所有反应评分 */
export type SaProjectOverviewItem = Schemas['ProjectOverviewItem']

export type SaOverviewStats = Schemas['OverviewStats']

export type SaOverviewResponse = Schemas['OverviewResponse']

/** 等级中文名。未知等级统一显示为「未评估」，避免卡片上出现 unknown。 */
export const SA_GRADE_LABELS: Record<SaRiskGrade, string> = {
  unknown: '未评估',
  low: '低风险',
  medium: '中风险',
  high: '高风险',
}

/** 等级主色：灰 / 绿 / 黄 / 红，取自设计系统语义色（不在业务代码里写 hex） */
export const SA_GRADE_COLORS: Record<SaRiskGrade, string> = {
  unknown: NEUTRAL.textQuaternary,
  low: SEMANTIC.success.base,
  medium: SEMANTIC.warning.base,
  high: SEMANTIC.error.base,
}

/** antd Tag 的预设色板名 */
export const SA_GRADE_TAG_COLORS: Record<SaRiskGrade, string> = {
  unknown: 'default',
  low: 'green',
  medium: 'gold',
  high: 'red',
}

/** 把后端可能返回的非枚举值收敛到 unknown，防止颜色映射取到 undefined */
export function normalizeGrade(value: string | null | undefined): SaRiskGrade {
  if (value === 'low' || value === 'medium' || value === 'high') return value
  return 'unknown'
}

/* ------------------------------------------------------------------ 反应 */

/** 反应在项目中的处理状态，对应后端 sa_reactions.status 检查约束 */
export type SaReactionStatus = Schemas['ReactionRead']['status']

type ReactionStatusKey = 'draft' | 'assessing' | 'assessed' | 'failed'

export const SA_REACTION_STATUS_LABELS: Record<ReactionStatusKey, string> = {
  draft: '草稿',
  assessing: '评估中',
  assessed: '已评估',
  failed: '评估失败',
}

export function normalizeReactionStatus(value: string | null | undefined): ReactionStatusKey {
  if (value === 'assessing' || value === 'assessed' || value === 'failed') return value
  return 'draft'
}

export const SA_REACTION_STATUS_TAG_COLORS: Record<ReactionStatusKey, string> = {
  draft: 'default',
  assessing: 'processing',
  assessed: 'green',
  failed: 'red',
}

/** 反应详情，对应后端 `schemas.ReactionRead` */
export type SaReactionRead = Schemas['ReactionRead']

/* ------------------------------------------------------------------ 物料 */

/** 物料在反应中的角色，对应后端 sa_materials.role 检查约束 */
export type SaMaterialRole = Schemas['MaterialRead']['role']

export const SA_MATERIAL_ROLE_LABELS: Record<SaMaterialRole, string> = {
  reactant: '反应物',
  product: '产物',
  reagent: '试剂',
  solvent: '溶剂',
  catalyst: '催化剂',
  impurity: '杂质',
}

export const SA_MATERIAL_ROLE_OPTIONS = (Object.keys(SA_MATERIAL_ROLE_LABELS) as SaMaterialRole[]).map((value) => ({
  value,
  label: SA_MATERIAL_ROLE_LABELS[value],
}))

/** 物料条目，对应后端 `schemas.MaterialRead` */
export type SaMaterialRead = Schemas['MaterialRead']

/** 新增/编辑物料时提交的字段（编辑时全部可选） */
export type SaMaterialInput = Schemas['MaterialUpdate']

/* ------------------------------------------------------------------ 放热参数 */

/** 热释放八参数，对应后端 `schemas.ThermalParams`（单位见字段注释） */
export type SaThermalParams = Schemas['ThermalParams']

/** 放热研究记录，对应后端 `schemas.ThermalStudyRead` */
export type SaThermalStudyRead = Schemas['ThermalStudyRead']

/* ------------------------------------------------------------------ 投料与三废 */

/** 投料环节风险条目（评估时生成，对应 sa_feeding_risks） */
export type SaFeedingRisk = Schemas['FeedingRiskRead']

/** 三废条目（评估时生成，对应 sa_waste_streams） */
export type SaWasteStream = Schemas['WasteStreamRead']

/** 三废类别（后端存的英文枚举）→ 中文名 */
export const SA_WASTE_TYPE_LABELS: Record<string, string> = {
  gas: '废气',
  liquid: '废液',
  solid: '废固',
}

export function wasteTypeLabel(value: string | null | undefined): string {
  if (!value) return '未分类'
  return SA_WASTE_TYPE_LABELS[value] ?? value
}

/** 投料风险等级 → 标签颜色 */
export function feedingLevelColor(level: string | null | undefined): string {
  if (level === 'high') return 'red'
  if (level === 'medium') return 'orange'
  if (level === 'low') return 'green'
  return 'default'
}

/** 反应完整详情：基础字段 + 物料清单 + 放热记录 + 投料/三废 */
export type SaReactionDetail = Schemas['ReactionDetail']

/* ------------------------------------------------------------------ 研发项目 */

/** 安全评估工作台头部需要的研发项目字段（对应后端 `/research/rd-projects/{id}` 的返回） */
export type SaProjectInfo = Pick<
  Schemas['RdProjectResponse'],
  | 'id'
  | 'name'
  | 'api_name'
  | 'cas_number'
  | 'molecular_formula'
  | 'molecular_weight'
  | 'project_type'
  | 'current_stage'
  | 'status'
  | 'priority'
  | 'notes'
  | 'start_date'
  | 'target_filing_date'
>

/** 研发项目阶段编码的中文名；未登记的阶段直接显示原编码 */
// 与研发主数据模块（types/research/rd-project.ts 的 STAGE_LABELS）保持同一套编码与措辞，
// 否则安全评估页改完阶段，研发项目页会显示成未知。
export const SA_STAGE_LABELS: Record<string, string> = {
  initiation: '立项',
  route_dev: '打通路线',
  optimization: '工艺优化',
  pilot: '中试研究',
  validation: '工艺验证',
  filing: '申报资料',
}

/** 历史遗留的阶段编码（早期写过 process_dev / closed），仅用于显示兜底 */
export const SA_STAGE_LEGACY_LABELS: Record<string, string> = {
  process_dev: '工艺优化',
  closed: '已结项',
}

/** 项目状态（rd_projects.status） */
export const SA_PROJECT_STATUS_LABELS: Record<string, string> = {
  initiation: '立项中',
  active: '进行中',
  completed: '已完成',
  on_hold: '暂停',
  terminated: '已终止',
}

/** 优先级（rd_projects.priority） */
export const SA_PRIORITY_LABELS: Record<string, string> = {
  low: '低',
  normal: '普通',
  high: '高',
  urgent: '紧急',
}

/** 在安全评估页新建研发项目时提交的字段（写入研发主数据 research.rd_projects） */
export type SaProjectCreateInput = Pick<Schemas['RdProjectCreate'], 'name' | 'api_name' | 'cas_number' | 'notes'>

/** 新增/编辑反应时提交的字段 */
export type SaReactionInput = Pick<Schemas['ReactionCreate'], 'step_no' | 'step_name' | 'process_description' | 'notes'>

/** Server Action 统一返回结构：不让异常穿透到客户端组件 */
export type SaActionResult = { ok: true; message?: string } | { ok: false; message: string }

/* ------------------------------------------------------------------ 附件上传 */

/** 四类附件的类型键，对应后端 `/reactions/{id}/files/{kind}` */
export type SaFileKind = {
  [P in SafetyFilePaths]: P extends `/api/v1/research/safety-assessment/reactions/{reaction_id}/files/${infer Kind}`
    ? Kind
    : never
}[SafetyFilePaths]

export const SA_FILE_KIND_LABELS: Record<SaFileKind, string> = {
  equation: '化学方程式文件',
  'thermal-report': '放热研究报告',
  'process-description': '工艺描述',
  sds: '物质 SDS',
}

/** 上传接口返回，对应后端 `schemas.SaUploadResult` */
export type SaUploadResult = Schemas['SaUploadResult']

/* ------------------------------------------------------------------ 法规清单 */

/** 法规清单定义（四类） */
export type SaRegulatoryList = Schemas['RegulatoryListRead']

/** 清单条目 / 命中记录 */
export type SaRegulatoryHit = Schemas['RegulatoryHitRead']

/** 清单条目分页 */
export type SaRegulatoryHitPage = Schemas['RegulatoryHitPage']

/* ------------------------------------------------------------------ SDS 解析 */

/** SDS 解析状态 */
export type SaSdsStatus = 'pending' | 'parsing' | 'done' | 'failed'

export const SA_SDS_STATUS_LABELS: Record<SaSdsStatus, string> = {
  pending: '待解析',
  parsing: '解析中',
  done: '已解析',
  failed: '解析失败',
}

export const SA_SDS_STATUS_TAG_COLORS: Record<SaSdsStatus, string> = {
  pending: 'default',
  parsing: 'processing',
  done: 'green',
  failed: 'red',
}

export function normalizeSdsStatus(value: string | null | undefined): SaSdsStatus {
  if (value === 'parsing' || value === 'done' || value === 'failed') return value
  return 'pending'
}

/** SDS 文件与解析结果，对应后端 `schemas.SdsFileRead` */
export type SaSdsFile = Schemas['SdsFileRead']

/* ------------------------------------------------------------ GB/T 42300 五项评级 */

/** 五项评级的键，顺序与后端 `GBT_RATINGS` 一致 */
export type SaGbtRatingKey = 'decomposition' | 'severity' | 'likelihood' | 'matrix' | 'hazard'

/** 单项评级，对应后端 `schemas.GbtRatingItem` */
export type SaGbtRatingItem = Schemas['GbtRatingItem']

/** 热释放维度的五项评级结果，对应后端 `schemas.GbtThermalResult` */
export type SaGbtThermalResult = Schemas['GbtThermalResult']

/** 等级 1~5 对应的功能色（1 级最轻 → 5 级最重）；中间档用语义色按比例混出来，保证五档可区分 */
export const GBT_LEVEL_COLORS: readonly string[] = [
  SEMANTIC.success.base,
  `color-mix(in srgb, ${SEMANTIC.warning.base} 55%, ${SEMANTIC.success.base})`,
  SEMANTIC.warning.base,
  `color-mix(in srgb, ${SEMANTIC.error.base} 60%, ${SEMANTIC.warning.base})`,
  SEMANTIC.error.base,
]

/** 等级 1~5 对应的 antd Tag 色板名 */
export const GBT_LEVEL_TAG_COLORS: readonly string[] = ['green', 'gold', 'orange', 'red', 'magenta']

/** 参数不足时用中性灰 */
export const GBT_UNKNOWN_COLOR = NEUTRAL.textQuaternary

/** 按等级取颜色；参数不足返回灰色 */
export function gbtLevelColor(levelIndex: number | null): string {
  if (levelIndex == null) return GBT_UNKNOWN_COLOR
  return GBT_LEVEL_COLORS[Math.min(Math.max(levelIndex, 1), GBT_LEVEL_COLORS.length) - 1]
}

/** 按等级取 antd Tag 色板名；参数不足返回 default */
export function gbtLevelTagColor(levelIndex: number | null): string {
  if (levelIndex == null) return 'default'
  return GBT_LEVEL_TAG_COLORS[Math.min(Math.max(levelIndex, 1), GBT_LEVEL_TAG_COLORS.length) - 1]
}
/* ------------------------------------------------------------------ 综合评价 */

/** 反应级综合评价：热释放(风险矩阵) 与 HAZOP 取更差 */
export type SaOverallRating = Schemas['OverallRatingRead']

/* ------------------------------------------------------------------ 报告模板 */

/** 报告母本信息，对应后端 TemplateFileInfo */
export type SaReportTemplate = Schemas['TemplateFileInfo']

/* ---------------------------------------------------------- 法规清单管理 */

/** 导入校验报告：成功多少、跳过多少、每行原因 */
export type SaRegulatoryImportReport = Schemas['RegulatoryImportReportRead']

/** 批量检查结果：反应 × 清单命中矩阵 */
export type SaRegulatoryBatchRow = Schemas['RegulatoryBatchRow']

export type SaRegulatoryBatchResult = Schemas['RegulatoryBatchCheckRead']

/* ---------------------------------------------------------- 历史导出报告 */

export type SaReportExportItem = Schemas['ReportExportItem']

export type SaReportExportPage = Schemas['ReportExportPage']

/** 一条「从工艺描述提取的投料量」建议 */
export type SaQuantityProposal = Schemas['QuantityProposalRead']

/** 一组疑似重复的物料 */
export type SaDuplicateGroup = Schemas['DuplicateGroupRead']

/** 批量评估里的一步 */
export type SaBatchAssessItem = Schemas['BatchAssessItem']
