import type { components, paths } from '@/types/generated/schema'
import type { ApiResponse } from '@/types/common'

/**
 * Domain model types (ViewModels) — not in OpenAPI spec.
 * API 输入/输出类型统一从 @/types/generated/schema 派生，不在本文件手写。
 */

// Annual Review types (from generated schema)
export type MonthlyTrend = components["schemas"]["MonthlyTrend"]
export type WorkshopRanking = components["schemas"]["WorkshopRanking"]
export type TopProduct = components["schemas"]["TopProduct"]
export type AnnualOverview = components["schemas"]["AnnualOverview"]
export type AnnualReviewData = components["schemas"]["AnnualReviewResponse"]

export type { ApiResponse }

export const WORKSHOPS = [
  '101车间',
  '102车间',
  '103车间',
  '105车间',
  '106车间',
  '201车间',
  '202车间',
  '203车间',
  '301车间',
  '302车间',
  '303车间',
  '溶剂回收车间',
] as const

export type Workshop = (typeof WORKSHOPS)[number]

/** 产量记录（响应）— 取自 OpenAPI `ProductOutputResponse` */
export type ProductOutput = components['schemas']['ProductOutputResponse']

/** 产量记录新建/更新请求体 — 取自 OpenAPI `ProductOutputCreate` */
export type ProductOutputFormData = components['schemas']['ProductOutputCreate']

/** 产量记录更新请求体 — 取自 OpenAPI `ProductOutputUpdate` */
export type ProductOutputUpdateData = components['schemas']['ProductOutputUpdate']

/** 列表查询参数 — 取自 OpenAPI GET /product-output 的 query 参数 */
export type ProductOutputQueryParams = NonNullable<
  paths['/api/v1/production/product-output']['get']['parameters']['query']
>

/** 车间汇总 — 取自 OpenAPI `WorkshopSummary` */
export type WorkshopSummary = components['schemas']['WorkshopSummary']

/** 汇总统计响应 — 取自 OpenAPI `SummaryResponse` */
export type SummaryData = components['schemas']['SummaryResponse']

/** 批次统计项 — 取自 OpenAPI `BatchCountItem` */
export type BatchCountItem = components['schemas']['BatchCountItem']
