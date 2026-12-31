// ========== IPQC 过程检验类型定义（绑定 OpenAPI Generated Types） ==========

import type { components, operations } from '@/types/generated/schema'

export type IPQCInspectionStatus = components['schemas']['IPQCInspectionStatus']
export const IPQCInspectionStatus = {
  DRAFT: 'draft',
  SUBMITTED: 'submitted',
  WORKSHOP_APPROVED: 'workshop_approved',
  QC_SUPERVISOR_APPROVED: 'qc_supervisor_approved',
  QA_FINAL_APPROVED: 'qa_final_approved',
  REJECTED: 'rejected',
} as const satisfies Record<string, IPQCInspectionStatus>

export const IPQCInspectionStatusLabels: Record<IPQCInspectionStatus, string> = {
  [IPQCInspectionStatus.DRAFT]: '草稿',
  [IPQCInspectionStatus.SUBMITTED]: '已提交',
  [IPQCInspectionStatus.WORKSHOP_APPROVED]: '车间工艺负责人已审核',
  [IPQCInspectionStatus.QC_SUPERVISOR_APPROVED]: 'QC主管已复核',
  [IPQCInspectionStatus.QA_FINAL_APPROVED]: 'QA终审通过',
  [IPQCInspectionStatus.REJECTED]: '驳回',
}

export const IPQCInspectionStatusColors: Record<IPQCInspectionStatus, string> = {
  [IPQCInspectionStatus.DRAFT]: 'default',
  [IPQCInspectionStatus.SUBMITTED]: 'processing',
  [IPQCInspectionStatus.WORKSHOP_APPROVED]: 'processing',
  [IPQCInspectionStatus.QC_SUPERVISOR_APPROVED]: 'processing',
  [IPQCInspectionStatus.QA_FINAL_APPROVED]: 'success',
  [IPQCInspectionStatus.REJECTED]: 'error',
}

export type IPQCInspectionConclusion = components['schemas']['IPQCInspectionConclusion']
export const IPQCInspectionConclusion = {
  QUALIFIED: 'qualified',
  UNQUALIFIED: 'unqualified',
  CONDITIONAL: 'conditional',
} as const satisfies Record<string, IPQCInspectionConclusion>

export const IPQCInspectionConclusionLabels: Record<IPQCInspectionConclusion, string> = {
  [IPQCInspectionConclusion.QUALIFIED]: '合格',
  [IPQCInspectionConclusion.UNQUALIFIED]: '不合格',
  [IPQCInspectionConclusion.CONDITIONAL]: '条件合格',
}

export const IPQCInspectionConclusionColors: Record<IPQCInspectionConclusion, string> = {
  [IPQCInspectionConclusion.QUALIFIED]: 'success',
  [IPQCInspectionConclusion.UNQUALIFIED]: 'error',
  [IPQCInspectionConclusion.CONDITIONAL]: 'warning',
}

export type IPQCItemResult = components['schemas']['IPQCItemResult']
export const IPQCItemResult = {
  PASS: 'pass',
  FAIL: 'fail',
  NA: 'na',
} as const satisfies Record<string, IPQCItemResult>

export const IPQCItemResultLabels: Record<IPQCItemResult, string> = {
  [IPQCItemResult.PASS]: '合格',
  [IPQCItemResult.FAIL]: '不合格',
  [IPQCItemResult.NA]: '不适用',
}

// ========== API 契约类型别名 ==========

export type IPQCInspectionItem = components['schemas']['IPQCInspectionItemResponse']
export type IPQCInspection = components['schemas']['IPQCInspectionResponse']
export type IPQCInspectionListItem = components['schemas']['IPQCInspectionListResponse']
export type IPQCInspectionListResponse = components['schemas']['IPQCInspectionPageResponse']
export type IPQCInspectionCreate = components['schemas']['IPQCInspectionCreate']
export type IPQCInspectionItemCreate = components['schemas']['IPQCInspectionItemCreate']
export type IPQCInspectionUpdate = components['schemas']['IPQCInspectionUpdate']
export type IPQCApprovalRecord = components['schemas']['IPQCApprovalRecordResponse']
export type IPQCApprovalCreate = components['schemas']['IPQCApprovalCreate']
type QueryParams<T> = { [K in keyof T]: Exclude<T[K], null> }

export type IPQCInspectionFilter = QueryParams<
  NonNullable<operations['get_api_v1_quality_ipqc_inspections_get']['parameters']['query']>
>
