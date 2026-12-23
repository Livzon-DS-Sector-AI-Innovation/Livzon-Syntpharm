import type { components, operations } from '@/types/generated/schema'
import type { ApiResponse } from '@/types/common'

// product-output module TypeScript types (bound to OpenAPI Generated Types)

export type MonthlyTrend = components['schemas']['MonthlyTrend']
export type WorkshopRanking = components['schemas']['WorkshopRanking']
export type TopProduct = components['schemas']['TopProduct']
export type AnnualOverview = components['schemas']['AnnualOverview']
export type AnnualReviewData = components['schemas']['AnnualReviewResponse']

export type { ApiResponse }

export const WORKSHOPS = [
  '101车间',
  '102车间',
  '103车间',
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

export type ProductOutput = components['schemas']['ProductOutputResponse']
export type ProductOutputFormData = components['schemas']['ProductOutputCreate']
export type ProductOutputQueryParams = NonNullable<
  operations['get_product_outputs_api_v1_production_product_output_get']['parameters']['query']
>
export type WorkshopSummary = components['schemas']['WorkshopSummary']
export type SummaryData = components['schemas']['SummaryResponse']
