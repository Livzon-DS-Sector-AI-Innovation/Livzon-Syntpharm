import type { components } from '@/types/generated/schema'

// CPV 类型定义：契约类型一律从生成产物派生（禁止手写与生成物重复的 API 类型）。
// 后端未导出为 OpenAPI schema 的少数类型（大项规则、项目候选、分页外壳）保留手写。

type Schemas = components['schemas']

/**
 * 后端响应字段（OpenAPI 未标 required）在生成物里一律是可选；
 * 运行时这些字段后端都会返回，这里递归还原成「必有」语义，
 * 避免调用方到处写 ?? 兜底（与手写版保持一致的字段可访问性）。
 */
type Req<T> = T extends object ? { [K in keyof T]-?: Req<T[K]> } : T

// ── 产品 ──
export type CpvProduct = Req<Schemas['CpvProductResponse']>
export type CpvProductWithStats = Req<Schemas['CpvProductListResponse']>
export type CpvQcStandardOption = Req<Schemas['CpvQcStandardOption']>
export type CpvQcProductCandidate = Req<Schemas['CpvQcProductCandidate']>

// ── CQA 分析 ──
export type CpvCqaItem = Req<Schemas['CpvCqaItem']>
export type CpvCqaChip = Req<Schemas['CpvCqaChip']>
export type CpvCqaChipsData = Req<Schemas['CpvCqaChipsData']>
export type CpvCqaPoint = Req<Schemas['CpvCqaPoint']>
export type CpvCqaStats = Req<Schemas['CpvCqaStats']>
export type CpvCqaQualRow = Req<Schemas['CpvCqaQualRow']>

// ── 详情页双卡速览 ──
export type CpvOverviewCqaRow = Req<Schemas['CpvOverviewCqaRow']>
export type CpvOverviewCppRow = Req<Schemas['CpvOverviewCppRow']>
export type CpvOverview = Req<Schemas['CpvOverview']>

export type CpvCqaAiAnalysis = Req<Schemas['CpvCqaAiAnalysis']>
export type CpvCqaAnalysis = Req<Schemas['CpvCqaAnalysis']>

// ── 参数 / 批次 / 统计 ──
export type CpvParameter = Req<Schemas['CpvParameterResponse']>
export type CpvBatch = Req<Schemas['CpvBatchResponse']>
export type CpvBatchWide = Req<Schemas['CpvBatchWideResponse']>
export type CpvStatistics = Req<Schemas['CpvStatisticsResponse']>
export type CpvTrendItem = Req<Schemas['CpvTrendItem']>
export type CpvTrendResponse = Req<Schemas['CpvTrendResponse']>

// ── 导入 ──
export type CpvImportColumn = Req<Schemas['CpvImportColumn']>
export type CpvImportPreview = Req<Schemas['CpvImportPreviewResponse']>
export type CpvImportTask = Req<Schemas['CpvImportTaskResponse']>

// ── 创建/更新输入 ──
export type CreateCpvProductInput = Req<Schemas['CpvProductCreate']>
export type CpvStandardCqaInput = Req<Schemas['CpvStandardCqaInput']>
export type UpdateCpvProductInput = Req<Schemas['CpvProductUpdate']>
export type CreateCpvParameterInput = Req<Schemas['CpvParameterCreate']>

// 新建品种：绑定检验品种并勾选启用标准
export interface CreateCpvProductPayload {
  qc_product_id: string
  standard_ids: string[]
  name?: string
  /** 纳入 CQA 的检验项目；不传表示不改动既有标记（单标准兼容字段） */
  cqa_item_ids?: string[]
  /** 标准 + 该标准下的 CQA 项目；多标准时优先使用 */
  standard_cqa?: CpvStandardCqaInput[]
}

/** CQA 大项映射规则（后端未导出为 OpenAPI schema） */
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

/** 新建品种时可选的质量检验项目（后端未导出为 OpenAPI schema） */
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

// ── 分页外壳（后端未导出为 OpenAPI schema） ──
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
