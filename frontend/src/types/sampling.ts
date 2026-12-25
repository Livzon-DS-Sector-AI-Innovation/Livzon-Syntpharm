// ========== 取样管理类型定义（绑定 OpenAPI Generated Types） ==========

import type { components, operations } from '@/types/generated/schema'

export type SamplingSource = components['schemas']['SamplingSource']
export const SamplingSource = {
  PURCHASED_MATERIAL: 'purchased_material',
  WORKSHOP_INTERMEDIATE: 'workshop_intermediate',
  FINISHED_PRODUCT: 'finished_product',
} as const satisfies Record<string, SamplingSource>

export const SamplingSourceLabels: Record<SamplingSource, string> = {
  [SamplingSource.PURCHASED_MATERIAL]: '外购原料',
  [SamplingSource.WORKSHOP_INTERMEDIATE]: '车间中间体',
  [SamplingSource.FINISHED_PRODUCT]: '成品',
}

export type SourceType = components['schemas']['app__modules__quality__qms__sampling_schemas__SourceType']
export const SourceType = {
  PURCHASE_INBOUND: 'purchase_inbound',
  BATCH_NO: 'batch_no',
} as const satisfies Record<string, SourceType>

export const SourceTypeLabels: Record<SourceType, string> = {
  [SourceType.PURCHASE_INBOUND]: '来料入库单',
  [SourceType.BATCH_NO]: '生产批号',
}

export type SamplingStatus = components['schemas']['SamplingStatus']
export const SamplingStatus = {
  DRAFT: 'draft',
  PENDING_WAREHOUSE: 'pending_warehouse',
  PENDING_QA: 'pending_qa',
  APPROVED: 'approved',
  EFFECTIVE: 'effective',
  REJECTED: 'rejected',
} as const satisfies Record<string, SamplingStatus>

export const SamplingStatusLabels: Record<SamplingStatus, string> = {
  [SamplingStatus.DRAFT]: '草稿',
  [SamplingStatus.PENDING_WAREHOUSE]: '待仓储/生产审核',
  [SamplingStatus.PENDING_QA]: '待QA审核',
  [SamplingStatus.APPROVED]: '已批准',
  [SamplingStatus.EFFECTIVE]: '已生效',
  [SamplingStatus.REJECTED]: '驳回',
}

export const SamplingStatusColors: Record<SamplingStatus, string> = {
  [SamplingStatus.DRAFT]: 'default',
  [SamplingStatus.PENDING_WAREHOUSE]: 'processing',
  [SamplingStatus.PENDING_QA]: 'processing',
  [SamplingStatus.APPROVED]: 'success',
  [SamplingStatus.EFFECTIVE]: 'success',
  [SamplingStatus.REJECTED]: 'error',
}

export type SamplingResult = components['schemas']['SamplingResult']
export const SamplingResult = {
  NORMAL: 'normal',
  ABNORMAL: 'abnormal',
} as const satisfies Record<string, SamplingResult>

export const SamplingResultLabels: Record<SamplingResult, string> = {
  [SamplingResult.NORMAL]: '正常取样',
  [SamplingResult.ABNORMAL]: '取样异常',
}

export type SampleStatus = NonNullable<components['schemas']['SamplingOrderItemResponse']['sample_status']>
export const SampleStatus = {
  PENDING: 'pending',
  RETAINED: 'retained',
  USED: 'used',
  EXPIRED: 'expired',
} as const satisfies Record<string, SampleStatus>

export const SampleStatusLabels: Record<SampleStatus, string> = {
  [SampleStatus.PENDING]: '待留样',
  [SampleStatus.RETAINED]: '已留样',
  [SampleStatus.USED]: '已使用',
  [SampleStatus.EXPIRED]: '已到期',
}

export type RetentionStatus = components['schemas']['RetentionStatus']
export const RetentionStatus = {
  RETAINED: 'retained',
  EXPIRED: 'expired',
  DISPOSED: 'disposed',
} as const satisfies Record<string, RetentionStatus>

export const RetentionStatusLabels: Record<RetentionStatus, string> = {
  [RetentionStatus.RETAINED]: '已留样',
  [RetentionStatus.EXPIRED]: '已到期',
  [RetentionStatus.DISPOSED]: '已处置',
}

export const RetentionStatusColors: Record<RetentionStatus, string> = {
  [RetentionStatus.RETAINED]: 'processing',
  [RetentionStatus.EXPIRED]: 'warning',
  [RetentionStatus.DISPOSED]: 'default',
}

export const ExceptionReasonOptions = [
  { value: 'package_damaged', label: '包装破损' },
  { value: 'moisture_damage', label: '受潮' },
  { value: 'appearance_unqualified', label: '外观不合格' },
  { value: 'other', label: '其他异常' },
]

// ========== API 契约类型别名 ==========

export type SamplingOrderItem = components['schemas']['SamplingOrderItemResponse']
export type SamplingOrder = components['schemas']['SamplingOrderResponse']
export type SamplingOrderListItem = components['schemas']['SamplingOrderListResponse']
export type SamplingOrderListResponse = components['schemas']['SamplingOrderPageResponse']
export type SamplingOrderCreate = components['schemas']['SamplingOrderCreate']
export type SamplingOrderItemCreate = components['schemas']['SamplingOrderItemCreate']
export type SamplingOrderUpdate = components['schemas']['SamplingOrderUpdate']
export type SamplingApprovalRecord = components['schemas']['SamplingApprovalRecordResponse']
export type SamplingApprovalCreate = components['schemas']['SamplingApprovalCreate']
export type SampleRetentionLedger = components['schemas']['SampleRetentionLedgerResponse']
export type RetentionLedgerListResponse = components['schemas']['SampleRetentionLedgerPageResponse']
type QueryParams<T> = { [K in keyof T]: Exclude<T[K], null> }

export type SamplingOrderFilter = QueryParams<
  NonNullable<operations['get_api_v1_quality_sampling_orders_get']['parameters']['query']>
>
export type RetentionLedgerFilter = QueryParams<
  NonNullable<operations['get_api_v1_quality_sampling_retention_ledger_get']['parameters']['query']>
>
