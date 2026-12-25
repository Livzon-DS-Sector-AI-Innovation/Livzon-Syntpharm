/**
 * 反应安全评估 —— 与后端 `schemas.OverviewResponse` 一一对应的类型。
 *
 * 后端字段为 snake_case，前端不做重命名，避免与 OpenAPI 契约漂移。
 */

import { NEUTRAL, SEMANTIC } from '@/lib/design'

export type SaRiskGrade = 'low' | 'medium' | 'high' | 'unknown'

/** 总览卡片里的单个反应步骤摘要 */
export interface SaReactionSummary {
  id: string
  step_no: number
  step_name: string
  status: string
  latest_grade: string | null
  assessed_at: string | null
  /** 免于量热测试：等级为空时显示「免评估」而不是「未评估」 */
  thermal_waived?: boolean
}

/** 总览卡片：一个研发项目及其下所有反应评分 */
export interface SaProjectOverviewItem {
  project_id: string
  project_name: string
  cas_number: string | null
  reaction_count: number
  assessed_count: number
  max_grade: SaRiskGrade
  last_assessed_at: string | null
  reactions: SaReactionSummary[]
}

export interface SaOverviewStats {
  project_total: number
  reaction_total: number
  high_risk_total: number
  pending_total: number
}

export interface SaOverviewResponse {
  stats: SaOverviewStats
  items: SaProjectOverviewItem[]
}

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
export type SaReactionStatus = 'draft' | 'assessing' | 'assessed' | 'failed'

export const SA_REACTION_STATUS_LABELS: Record<SaReactionStatus, string> = {
  draft: '草稿',
  assessing: '评估中',
  assessed: '已评估',
  failed: '评估失败',
}

export function normalizeReactionStatus(value: string | null | undefined): SaReactionStatus {
  if (value === 'assessing' || value === 'assessed' || value === 'failed') return value
  return 'draft'
}

export const SA_REACTION_STATUS_TAG_COLORS: Record<SaReactionStatus, string> = {
  draft: 'default',
  assessing: 'processing',
  assessed: 'green',
  failed: 'red',
}

/** 反应详情，对应后端 `schemas.ReactionRead` */
export interface SaReactionRead {
  id: string
  project_id: string
  step_no: number
  step_name: string
  equation_text: string | null
  equation_format: string | null
  /** 结构文件对象键，用于下载原文件 */
  equation_object_key: string | null
  /** 方程式结构图（PNG data URI），无 SMILES 时为空 */
  equation_structure: string | null
  is_balanced: boolean | null
  balance_message: string | null
  process_description: string | null
  /** 工艺描述原文件对象键，用于下载原文件（历史上传的记录为空） */
  process_object_key: string | null
  process_file_name: string | null
  status: SaReactionStatus
  latest_grade: string | null
  latest_run_id: string | null
  assessed_at: string | null
  /** 免于量热测试（低热风险步骤不做量热，等级为空但不算「未评估」） */
  thermal_waived?: boolean
  thermal_waive_reason?: string | null
  notes: string | null
  created_at: string
  updated_at: string
}

/* ------------------------------------------------------------------ 物料 */

/** 物料在反应中的角色，对应后端 sa_materials.role 检查约束 */
export type SaMaterialRole = 'reactant' | 'product' | 'reagent' | 'solvent' | 'catalyst' | 'impurity'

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
export interface SaMaterialRead {
  alias: string | null
  id: string
  reaction_id: string
  role: SaMaterialRole
  name: string
  cas_number: string | null
  molecular_formula: string | null
  molecular_weight: number | null
  equivalents: number | null
  mass: number | null
  is_limiting: boolean
  sort_order: number
  /** SMILES（结构式来源） */
  smiles: string | null
  /** IUPAC 名称 */
  iupac_name: string | null
  /** 结构式缩略图（PNG data URI），无 SMILES 时为空 */
  structure: string | null
  /** 命中该物料的法规清单名称 */
  regulatory_lists: string[]
  /** 人工备注（系统不再自动写入 SMILES 等痕迹） */
  notes: string | null
  /** 该 CAS 是否已有 SDS 文件 */
  has_sds: boolean
  notes: string | null
}

/** 新增/编辑物料时提交的字段（编辑时全部可选） */
export interface SaMaterialInput {
  /** 别名：内部代号等，多个用 / 分隔（投料量提取会一起匹配） */
  alias?: string | null
  role: SaMaterialRole
  name: string
  cas_number?: string | null
  molecular_formula?: string | null
  molecular_weight?: number | null
  equivalents?: number | null
  mass?: number | null
  is_limiting?: boolean
  sort_order?: number
  notes?: string | null
  /** SMILES，用于结构式渲染 */
  smiles?: string | null
}

/* ------------------------------------------------------------------ 放热参数 */

/** 热释放八参数，对应后端 `schemas.ThermalParams`（单位见字段注释） */
export interface SaThermalParams {
  /** 工艺温度 ℃ */
  tp?: number | null
  /** 技术原因最高温度 ℃ */
  mtt?: number | null
  /** 合成反应最高温度 ℃ */
  mtsr?: number | null
  /** 绝热最大反应速率到达时间 h */
  tmrad?: number | null
  /** TMRad = 24h 对应温度 ℃ */
  td24?: number | null
  /** 绝热温升 K */
  delta_tad?: number | null
  /** 反应放热量 J/g */
  delta_h?: number | null
  /** 分解放热量 J/g */
  decomposition_heat?: number | null
}

/** 放热研究记录，对应后端 `schemas.ThermalStudyRead` */
export interface SaThermalStudyRead {
  id: string
  reaction_id: string
  file_name: string | null
  object_key: string | null
  file_size: number | null
  params: SaThermalParams | null
  source: string
  study_ref: string | null
  /** 报告中对应页码（报告表4「评估报告页码」列） */
  report_page: string | null
  notes: string | null
  created_at: string
}

/* ------------------------------------------------------------------ 投料与三废 */

/** 投料环节风险条目（评估时生成，对应 sa_feeding_risks） */
export interface SaFeedingRisk {
  id: string
  run_id: string
  reaction_id: string
  step_desc: string | null
  risk_level: string | null
  reason: string | null
  suggestion: string | null
  source: string | null
  sort_order: number
}

/** 三废条目（评估时生成，对应 sa_waste_streams） */
export interface SaWasteStream {
  id: string
  run_id: string
  waste_type: string | null
  component: string | null
  amount: string | null
  handling: string | null
  sort_order: number
}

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
export interface SaReactionDetail extends SaReactionRead {
  /** 免于量热测试（低热风险步骤可不做量热，但要在报告里说明理由） */
  thermal_waived?: boolean
  thermal_waive_reason?: string | null
  materials: SaMaterialRead[]
  thermal: SaThermalStudyRead | null
  feeding_risks: SaFeedingRisk[]
  waste_streams: SaWasteStream[]
  /** 最近一次运行状态（succeeded/failed/running）；failed 时页面提示重新评估 */
  latest_run_status?: string | null
  latest_run_error?: string | null
}

/* ------------------------------------------------------------------ 研发项目 */

/** 安全评估工作台头部需要的研发项目字段（对应后端 `/research/rd-projects/{id}` 的返回） */
export interface SaProjectInfo {
  id: string
  name: string
  /** 品种名 */
  api_name: string | null
  cas_number: string | null
  molecular_formula: string | null
  molecular_weight: number | null
  project_type: string | null
  /** 当前阶段编码（如 route_dev） */
  current_stage: string | null
  status: string | null
  priority: string | null
  notes: string | null
  start_date: string | null
  target_filing_date: string | null
}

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
export interface SaProjectCreateInput {
  name: string
  api_name: string
  cas_number?: string | null
  notes?: string | null
}

/** 新增/编辑反应时提交的字段 */
export interface SaReactionInput {
  step_no: number
  step_name: string
  process_description?: string | null
  notes?: string | null
}

/** Server Action 统一返回结构：不让异常穿透到客户端组件 */
export type SaActionResult = { ok: true; message?: string } | { ok: false; message: string }

/* ------------------------------------------------------------------ 附件上传 */

/** 四类附件的类型键，对应后端 `/reactions/{id}/files/{kind}` */
export type SaFileKind = 'equation' | 'thermal-report' | 'process-description' | 'sds'

export const SA_FILE_KIND_LABELS: Record<SaFileKind, string> = {
  equation: '化学方程式文件',
  'thermal-report': '放热研究报告',
  'process-description': '工艺描述',
  sds: '物质 SDS',
}

/** 上传接口返回，对应后端 `schemas.SaUploadResult` */
export interface SaUploadResult {
  object_key: string
  file_name: string
  file_size: number
  content_type: string | null
}

/* ------------------------------------------------------------------ 法规清单 */

/** 法规清单定义（四类） */
export interface SaRegulatoryList {
  id: string
  /** precursor / explosive_precursor / monitored / hazardous */
  code: string
  name: string
  authority: string | null
  version: string | null
  description: string | null
  is_active: boolean
  sort_order: number
  /** 条目数（列表页直接展示） */
  entry_count?: number
  /** seed=内置名录 / upload=企业上传 */
  source?: string
}

/** 清单条目 / 命中记录 */
export interface SaRegulatoryHit {
  id: string
  list_id: string
  cas_number: string
  material_name: string
  matched_item: string
  category: string | null
  limit_value: string | null
  source: string
}

/** 清单条目分页 */
export interface SaRegulatoryHitPage {
  items: SaRegulatoryHit[]
  total: number
  page: number
  page_size: number
}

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
export interface SaSdsFile {
  id: string
  cas_number: string | null
  file_name: string
  file_size: number | null
  object_key: string
  status: string
  product_name: string | null
  signal_word: string | null
  ghs_codes: string[]
  hazard_statements: string[]
  physical_state: string | null
  is_flammable: boolean | null
  is_toxic: boolean | null
  is_corrosive: boolean | null
  is_explosive: boolean | null
  flash_point: string | null
  boiling_point: string | null
  lel: string | null
  uel: string | null
  error: string | null
  created_at: string
}

/* ------------------------------------------------------------ GB/T 42300 五项评级 */

/** 五项评级的键，顺序与后端 `GBT_RATINGS` 一致 */
export type SaGbtRatingKey = 'decomposition' | 'severity' | 'likelihood' | 'matrix' | 'hazard'

/** 单项评级，对应后端 `schemas.GbtRatingItem` */
export interface SaGbtRatingItem {
  key: SaGbtRatingKey
  label: string
  /** 等级文案，如「1级」「I」；参数不足时为 null */
  level: string | null
  /** 等级数值（I 记为 1），供配色与排序使用 */
  level_index: number | null
  value: number | null
  unit: string | null
  hint: string | null
  basis: string | null
  /** 该项评级缺少的参数键 */
  missing_params: string[]
}

/** 热释放维度的五项评级结果，对应后端 `schemas.GbtThermalResult` */
export interface SaGbtThermalResult {
  has_params: boolean
  params: Record<string, number> | null
  ratings: SaGbtRatingItem[]
  /** 由风险矩阵映射的风险色 */
  risk_grade: SaRiskGrade | null
  /** MTSR > MTT：存在冲料（二次反应）风险 */
  mtsr_over_mtt: boolean
  /** 全部缺失的参数键 */
  missing: string[]
  note: string
}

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
/* ------------------------------------------------------------------ HAZOP */

/** 一个阶段的判断（得分与档位由后端按风险矩阵现算） */
export interface SaHazopStage {
  likelihood: number | null
  severity: string | null
  score: number | null
  band: string | null
}

/** HAZOP 偏差单元格 */
export interface SaHazopDeviation {
  id: string
  node_id: string
  parameter: string
  guide_word: string
  deviation_text: string
  applicable: boolean
  causes: string | null
  consequences: string | null
  existing_safeguards: string | null
  recommendation: string | null
  original: SaHazopStage
  reduced: SaHazopStage
  suggested: SaHazopStage
  edited: boolean
}

/** HAZOP 节点（一道工序） */
export interface SaHazopNode {
  id: string
  step_index: number
  operation: string | null
  design_intent: string | null
  source_passage: string | null
  deviations: SaHazopDeviation[]
}

/** 按档位统计 */
export interface SaHazopBandStats {
  very_high: number
  high: number
  medium: number
  low: number
  unknown: number
}

/** 整张 HAZOP 网格 */
export interface SaHazopGrid {
  nodes: SaHazopNode[]
  node_count: number
  deviation_count: number
  applicable_count: number
  stats: SaHazopBandStats
}

/** 人工修订提交体（只传改动的字段） */
export interface SaHazopDeviationInput {
  causes?: string | null
  consequences?: string | null
  existing_safeguards?: string | null
  recommendation?: string | null
  original_likelihood?: number | null
  original_severity?: string | null
  reduced_likelihood?: number | null
  reduced_severity?: string | null
  suggested_likelihood?: number | null
  suggested_severity?: string | null
}

/** 档位 → 标签颜色 */
export function hazopBandColor(band: string | null | undefined): string {
  if (band === '很高') return 'red'
  if (band === '高') return 'volcano'
  if (band === '中') return 'gold'
  if (band === '低') return 'green'
  return 'default'
}

export const HAZOP_SEVERITIES = ['A', 'B', 'C', 'D', 'E'] as const

/* ------------------------------------------------------------------ 综合评价 */

/** 反应级综合评价：热释放(风险矩阵) 与 HAZOP 取更差 */
export interface SaOverallRating {
  reaction_id: string
  /** low / medium / high / unknown */
  overall_grade: string
  heat_grade: string | null
  hazop_grade: string | null
  /** 工艺危险度 1~5 级，单独展示，不并入综合等级 */
  hazard_level: string | null
  hazop_top_band: string | null
  hazop_counts: Record<string, number>
  has_thermal: boolean
  has_hazop: boolean
  /** 免于量热测试 */
  thermal_waived?: boolean
  hazop_deviations: number
  note: string
}

/* ------------------------------------------------------------------ 报告模板 */

/** 报告母本信息，对应后端 TemplateFileInfo */
export interface SaReportTemplate {
  id: string
  name: string
  deliverable_type: string
  file_name: string | null
  file_size: number | null
  file_object_key: string | null
  updated_at: string | null
}

/* ---------------------------------------------------------- 法规清单管理 */

/** 导入校验报告：成功多少、跳过多少、每行原因 */
export interface SaRegulatoryImportReport {
  list_id: string | null
  list_name: string
  mode: string
  inserted: number
  replaced: number
  skipped_total: number
  skipped: { row: number; reason: string }[]
}

/** 批量检查结果：反应 × 清单命中矩阵 */
export interface SaRegulatoryBatchRow {
  reaction_id: string
  step_no: number
  step_name: string
  counts: Record<string, number>
  /** 命中组合数（物质 × 清单） */
  total: number
  /** 涉及的物质种类数（按 CAS 去重） */
  cas_count: number
  details: {
    materials: string[]
    cas: string
    list_id: string
    list_name: string
    item: string
    category: string | null
    limit: string | null
  }[]
}

export interface SaRegulatoryBatchResult {
  lists: { id: string; name: string }[]
  rows: SaRegulatoryBatchRow[]
  totals: Record<string, number>
}

/* ---------------------------------------------------------- 历史导出报告 */

export interface SaReportExportItem {
  id: string
  /** reaction=单反应报告 / project=项目汇总报告 */
  scope: string
  project_id: string
  reaction_id: string | null
  step_name: string | null
  file_name: string
  object_key: string
  file_size: number | null
  template_name: string | null
  created_at: string
}

export interface SaReportExportPage {
  items: SaReportExportItem[]
  total: number
  page: number
  page_size: number
}

/** 一条「从工艺描述提取的投料量」建议 */
export interface SaQuantityProposal {
  material_id: string
  name: string
  role: string
  current_mass: number | null
  current_equivalents: number | null
  mass: number | null
  equivalents: number | null
  volume: string | null
  snippet: string
  fillable: boolean
}

/** 一组疑似重复的物料 */
export interface SaDuplicateGroup {
  key: string
  cas_number: string | null
  name: string
  /** 角色一致说明大概率是真重复；不一致时要人工判断 */
  same_role: boolean
  members: {
    id: string
    name: string
    cas_number: string | null
    role: string
    role_label: string
    mass: number | null
    equivalents: number | null
  }[]
}

/** 批量评估里的一步 */
export interface SaBatchAssessItem {
  reaction_id: string
  step_no: number
  step_name: string
  run_id: string | null
  job_id: string | null
  reused: boolean
  error: string | null
}
