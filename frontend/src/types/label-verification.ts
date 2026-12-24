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
export type AutoCompareResult = components['schemas']['AutoCompareResult']
export type VideoUploadData = components['schemas']['VideoUploadData']
export type LabelVerificationJobState = components['schemas']['LabelVerificationJobState']
