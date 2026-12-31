// ========== FQC 成品检验类型定义（绑定 OpenAPI Generated Types） ==========

import type { components, operations } from '@/types/generated/schema'

export type FQCInspectionStatus = components['schemas']['FQCInspectionStatus']
export const FQCInspectionStatus = {
  DRAFT: 'draft',
  SUBMITTED: 'submitted',
  QC_SUPERVISOR_APPROVED: 'qc_supervisor_approved',
  QA_APPROVED: 'qa_approved',
  FINAL_APPROVED: 'final_approved',
  RELEASED: 'released',
  LOCKED: 'locked',
  CLOSED: 'closed',
  REJECTED: 'rejected',
} as const satisfies Record<string, FQCInspectionStatus>

export const FQCInspectionStatusLabels: Record<FQCInspectionStatus, string> = {
  [FQCInspectionStatus.DRAFT]: '草稿',
  [FQCInspectionStatus.SUBMITTED]: '已提交',
  [FQCInspectionStatus.QC_SUPERVISOR_APPROVED]: 'QC主管已审核',
  [FQCInspectionStatus.QA_APPROVED]: 'QA已审核',
  [FQCInspectionStatus.FINAL_APPROVED]: '质量负责人终审',
  [FQCInspectionStatus.RELEASED]: '已放行',
  [FQCInspectionStatus.LOCKED]: '锁定',
  [FQCInspectionStatus.CLOSED]: '已关闭',
  [FQCInspectionStatus.REJECTED]: '驳回',
}

export const FQCInspectionStatusColors: Record<FQCInspectionStatus, string> = {
  [FQCInspectionStatus.DRAFT]: 'default',
  [FQCInspectionStatus.SUBMITTED]: 'processing',
  [FQCInspectionStatus.QC_SUPERVISOR_APPROVED]: 'processing',
  [FQCInspectionStatus.QA_APPROVED]: 'processing',
  [FQCInspectionStatus.FINAL_APPROVED]: 'success',
  [FQCInspectionStatus.RELEASED]: 'success',
  [FQCInspectionStatus.LOCKED]: 'error',
  [FQCInspectionStatus.CLOSED]: 'default',
  [FQCInspectionStatus.REJECTED]: 'error',
}

export type FQCInspectionConclusion = components['schemas']['FQCInspectionConclusion']
export const FQCInspectionConclusion = {
  QUALIFIED: 'qualified',
  UNQUALIFIED: 'unqualified',
} as const satisfies Record<string, FQCInspectionConclusion>

export const FQCInspectionConclusionLabels: Record<FQCInspectionConclusion, string> = {
  [FQCInspectionConclusion.QUALIFIED]: '合格',
  [FQCInspectionConclusion.UNQUALIFIED]: '不合格',
}

export const FQCInspectionConclusionColors: Record<FQCInspectionConclusion, string> = {
  [FQCInspectionConclusion.QUALIFIED]: 'success',
  [FQCInspectionConclusion.UNQUALIFIED]: 'error',
}

export type FQCReleaseStatus = components['schemas']['FQCReleaseStatus']
export const FQCReleaseStatus = {
  PENDING_RELEASE: 'pending_release',
  RELEASED: 'released',
  NOT_RELEASED: 'not_released',
} as const satisfies Record<string, FQCReleaseStatus>

export const FQCReleaseStatusLabels: Record<FQCReleaseStatus, string> = {
  [FQCReleaseStatus.PENDING_RELEASE]: '待放行',
  [FQCReleaseStatus.RELEASED]: '已放行',
  [FQCReleaseStatus.NOT_RELEASED]: '未放行',
}

export type FQCItemResult = components['schemas']['FQCItemResult']
export const FQCItemResult = {
  PASS: 'pass',
  FAIL: 'fail',
  NA: 'na',
} as const satisfies Record<string, FQCItemResult>

export const FQCItemResultLabels: Record<FQCItemResult, string> = {
  [FQCItemResult.PASS]: '合格',
  [FQCItemResult.FAIL]: '不合格',
  [FQCItemResult.NA]: '不适用',
}

export type FQCInspectionCategory = components['schemas']['FQCInspectionCategory']
export const FQCInspectionCategory = {
  CONTENT: 'content',
  RELATED_SUBSTANCES: 'related_substances',
  RESIDUAL_SOLVENTS: 'residual_solvents',
  PHYSICAL_CHEMICAL: 'physical_chemical',
  MICROBIOLOGY: 'microbiology',
} as const satisfies Record<string, FQCInspectionCategory>

export const FQCInspectionCategoryLabels: Record<FQCInspectionCategory, string> = {
  [FQCInspectionCategory.CONTENT]: '含量',
  [FQCInspectionCategory.RELATED_SUBSTANCES]: '有关物质',
  [FQCInspectionCategory.RESIDUAL_SOLVENTS]: '残留溶剂',
  [FQCInspectionCategory.PHYSICAL_CHEMICAL]: '理化',
  [FQCInspectionCategory.MICROBIOLOGY]: '微生物',
}

// ========== API 契约类型别名 ==========

export type FQCInspectionItem = components['schemas']['FQCInspectionItemResponse']
export type FQCInspection = components['schemas']['FQCInspectionResponse']
export type FQCInspectionListItem = components['schemas']['FQCPaginatedListResponse']['items'][number]
export type FQCInspectionListResponse = components['schemas']['FQCPaginatedListResponse']
export type FQCInspectionCreate = components['schemas']['FQCInspectionCreate']
export type FQCInspectionItemCreate = components['schemas']['FQCInspectionItemCreate']
export type FQCInspectionUpdate = components['schemas']['FQCInspectionUpdate']
export type FQCApprovalRecord = components['schemas']['FQCApprovalRecordResponse']
export type FQCApprovalCreate = components['schemas']['FQCApprovalCreate']
type QueryParams<T> = { [K in keyof T]: Exclude<T[K], null> }

export type FQCInspectionFilter = QueryParams<
  NonNullable<operations['get_api_v1_quality_fqc_inspections_get']['parameters']['query']>
>
