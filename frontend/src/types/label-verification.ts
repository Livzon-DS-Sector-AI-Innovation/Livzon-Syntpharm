import type { components, operations } from '@/types/generated/schema'

export type LabelVerification = components['schemas']['LabelVerificationResponse']
export type LabelVerificationCreateInput = components['schemas']['LabelVerificationCreate']
export type LabelVerificationUpdateInput = components['schemas']['LabelVerificationUpdate']

export type LabelVerificationListResponse =
  components['schemas']['DataResponse_list_LabelVerificationResponse__']
export type LabelVerificationResponse =
  components['schemas']['DataResponse_LabelVerificationResponse_']

export type LabelVerificationStatistics = components['schemas']['LabelVerificationStatistics']
export type LabelVerificationStatisticsResponse =
  components['schemas']['DataResponse_LabelVerificationStatistics_']

export type LabelVerificationListParams = NonNullable<
  operations['get_api_v1_quality_label_verifications_get']['parameters']['query']
>

export type AutoCompareRequest = components['schemas']['AutoCompareRequest']

export interface AutoCompareResult {
  checks: {
    check_batch_number: boolean
    check_production_date: boolean
    check_expiry_date: boolean
    check_standard_barrels: boolean
    check_remainder_barrel: boolean
    check_total_weight: boolean
    check_all_barrels_identified: boolean
    check_exception_handled: boolean
  }
  result_status: string
  result_summary: string
  confidence: number
  frames_count: number
  retry_count: number
  reasons?: Record<string, string>
  ai_data: {
    batch_number?: string
    production_date?: string
    expiry_date?: string
    total_barrels?: number
    standard_barrels?: number
    total_weight?: number
  }
  notes?: string
  summary?: string
  details?: string
}
