import type { components } from '@/types/generated/schema'

// CPV 类型定义

// 产品
export interface CpvProduct {
  id: string
  name: string
  qc_product_id: string | null
  specification: string | null
  process_version: string | null
  status: string
  description: string | null
  created_at: string
  updated_at: string
  created_by: string | null
  updated_by: string | null
}

export interface CpvProductWithStats extends CpvProduct {
  abbr: string | null
  std_codes: string[]
  batch_count: number
  cqa_item_count: number
  cpp_parameter_count: number
  cqa_parameter_count: number
  cpp_batch_count: number
  cqa_batch_count: number
  last_batch_no: string | null
  avg_value: number | null
  cpk_value: number | null
  abnormal_batch_count: number
}

// 新建品种可绑定的检验品种
export interface CpvQcStandardOption {
  id: string
  code: string
}

export interface CpvQcProductCandidate {
  id: string
  name: string
  abbr: string
  category: string
  std_codes: string[]
  standards: CpvQcStandardOption[]
  batch_count: number
}

// CQA 分析
export interface CpvCqaItem {
  id: string
  name: string
  unit: string | null
  value_type: string
  is_quant: boolean
  usl: number | null
  lsl: number | null
  internal_upper: number | null
  internal_lower: number | null
  stage: string | null
  sub_label: string | null
  sort_order: number
}

export interface CpvCqaChip {
  name: string
  order: number
  item_count: number
  items: CpvCqaItem[]
}

export interface CpvCqaChipsData {
  standard_code: string
  standard_id: string | null
  standards: CpvQcStandardOption[]
  chips: CpvCqaChip[]
}

export interface CpvCqaPoint {
  batch_no: string
  production_date: string | null
  value: number | null
  actual_value: string | null
  judge: string
}

export interface CpvCqaStats {
  sample_count: number
  minimum: number | null
  maximum: number | null
  median: number | null
  mean: number | null
  std_dev: number | null
  usl: number | null
  lsl: number | null
  internal_upper: number | null
  internal_lower: number | null
  cp: number | null
  cpk: number | null
  grade: string | null
  grade_reason: string | null
  over_internal_count: number
  over_legal_count: number
  trend_direction: string
  missing_date_count: number
}

export interface CpvCqaQualRow {
  batch_no: string
  production_date: string | null
  values: Record<string, string | null>
}

/** 详情页双卡速览 */
export interface CpvOverviewCqaRow {
  name: string
  order: number
  item_count: number
  is_quant: boolean
  item_id: string | null
  item_name: string | null
  cp: number | null
  cpk: number | null
  grade: string | null
  reason: string | null
  qual_total: number
  qual_ok: number
  qual_bad: number
}

export interface CpvOverviewCppRow {
  id: string
  name: string
  unit: string | null
  lower_limit: number | null
  upper_limit: number | null
  control_lower: number | null
  control_upper: number | null
  last_value: string | null
  last_batch_no: string | null
  over_control: number
  over_internal: number
  status: string
}

export interface CpvOverview {
  cqa: {
    batch_count: number
    standard_code: string
    rows: CpvOverviewCqaRow[]
  } | null
  cpp: {
    batch_count: number
    rows: CpvOverviewCppRow[]
  } | null
}

export interface CpvCqaAiAnalysis {
  cqa_name: string
  item_name: string
  generated_at: string
  source: 'llm' | 'rule' | string
  degraded: boolean
  reason: string | null
  paragraphs: string[]
}

export interface CpvCqaAnalysis {
  cqa_name: string
  standard_code: string
  standard_id: string | null
  item: CpvCqaItem
  items: CpvCqaItem[]
  stats: CpvCqaStats | null
  series: CpvCqaPoint[]
  qual_items: CpvCqaItem[]
  qual_rows: CpvCqaQualRow[]
  batch_count: number
  truncated: boolean
  missing_date_count: number
}

// 参数
export interface CpvParameter {
  id: string
  product_id: string
  parameter_type: "CPP" | "CQA"
  name: string
  code: string | null
  unit: string | null
  lower_limit: number | null
  upper_limit: number | null
  control_lower: number | null
  control_upper: number | null
  target_value: number | null
  is_enabled: boolean
  sort_order: number
  created_at: string
  updated_at: string
}

// 批次
export interface CpvBatch {
  id: string
  product_id: string
  batch_no: string
  production_date: string
  data_type: "CPP" | "CQA"
  source: string
  import_task_id: string | null
  created_at: string
  updated_at: string
}

export interface CpvBatchWide {
  id: string
  batch_no: string
  production_date: string
  data_type: string
  source: string
  parameters: Record<string, {
    value: string | null
    is_abnormal: boolean
    lower_limit: number | null
    upper_limit: number | null
  }>
  has_abnormal: boolean
}

// 统计
export interface CpvStatistics {
  total_batches: number
  min_value: number
  max_value: number
  avg_value: number
  std_dev: number
  cpk_value: number
  abnormal_count: number
  lower_limit: number
  upper_limit: number
}

export interface CpvTrendItem {
  batch_no: string
  production_date: string
  value: number
  lower_limit: number
  upper_limit: number
  is_abnormal: boolean
}

export interface CpvTrendResponse {
  parameter_name: string
  parameter_unit: string | null
  items: CpvTrendItem[]
}

// 导入
export interface CpvImportColumn {
  column_index: number
  raw_header: string
  kind: string
  param_name: string | null
  unit: string | null
  lower_limit: number | null
  upper_limit: number | null
  action: string
  sample_values: string[]
  enabled: boolean
}

export interface CpvImportPreview {
  total_rows: number
  valid_rows: number
  error_rows: Array<{
    row_number: number
    error_message: string
    row_data: Record<string, unknown>
  }>
  matched_parameters: string[]
  unmatched_columns: string[]
  columns: CpvImportColumn[]
  batch_column: number | null
  date_column: number | null
  will_create_count: number
  will_reuse_count: number
}

export interface CpvImportTask {
  id: string
  file_name: string
  product_id: string
  data_type: string
  import_mode: string
  status: string
  total_rows: number
  success_rows: number
  failed_rows: number
  error_details: unknown
  created_at: string
  created_by: string | null
}

// 创建/更新输入
export type CreateCpvProductInput = components['schemas']['CpvProductCreate']

// 新建品种：绑定检验品种并勾选启用标准
export interface CpvStandardCqaInput {
  standard_id: string
  cqa_item_ids: string[]
}

export interface CreateCpvProductPayload {
  qc_product_id: string
  standard_ids: string[]
  name?: string
  /** 纳入 CQA 的检验项目；不传表示不改动既有标记（单标准兼容字段） */
  cqa_item_ids?: string[]
  /** 标准 + 该标准下的 CQA 项目；多标准时优先使用 */
  standard_cqa?: CpvStandardCqaInput[]
}

/** 新建品种时可选的质量检验项目 */
/** CQA 大项映射规则 */
export interface CqaGroupRule {
  id: string
  product_id: string | null
  pattern: string
  group_name: string
  priority: number
  sort_order: number
  is_enabled: boolean
}

export interface CqaGroupRulePayload {
  product_id?: string | null
  pattern: string
  group_name: string
  priority: number
  sort_order: number
  is_enabled: boolean
}

export interface QcProductItemOption {
  id: string
  item_name: string
  value_type: string
  unit: string | null
  sub_label: string | null
  sort_order: number
  is_enabled: boolean
  /** 后端按大项映射规则算好的考察项名，前端不再自行推断 */
  cqa_group?: string | null
  /** 该标准下是否已纳入 CQA，用于切换标准时回显勾选 */
  is_cqa?: boolean
}

export type UpdateCpvProductInput = components['schemas']['CpvProductUpdate']

export type CreateCpvParameterInput = components['schemas']['CpvParameterCreate']

export interface CpvProductListResponse {
  items: CpvProductWithStats[]
  total: number
  page: number
  page_size: number
}

export interface CpvBatchListResponse {
  items: CpvBatch[]
  total: number
  page: number
  page_size: number
}

export interface CpvBatchWideListResponse {
  items: CpvBatchWide[]
  total: number
  page: number
  page_size: number
}

export interface CpvImportTaskListResponse {
  items: CpvImportTask[]
  total: number
  page: number
  page_size: number
}

