// ========== 稳定性试验管理类型定义 ==========

import type { components, operations } from '@/types/generated/schema'

// ========== Enums（绑定后端生成枚举） ==========

export type StabilityStudyType = components['schemas']['StabilityStudyType']

export const StabilityStudyType = {
  LONG_TERM: 'long_term',
  ACCELERATED: 'accelerated',
  INTERMEDIATE: 'intermediate',
} as const satisfies Record<string, StabilityStudyType>

export const StabilityStudyTypeLabels: Record<StabilityStudyType, string> = {
  [StabilityStudyType.LONG_TERM]: '长期试验',
  [StabilityStudyType.ACCELERATED]: '加速试验',
  [StabilityStudyType.INTERMEDIATE]: '中间条件试验',
}

export type StabilityStudyStatus = components['schemas']['StabilityStudyStatus']

export const StabilityStudyStatus = {
  DRAFT: 'draft',
  SUBMITTED: 'submitted',
  DEVELOPER_APPROVED: 'developer_approved',
  QC_SUPERVISOR_APPROVED: 'qc_supervisor_approved',
  QA_APPROVED: 'qa_approved',
  FINAL_APPROVED: 'final_approved',
  ACTIVE: 'active',
  COMPLETED: 'completed',
  CLOSED: 'closed',
  REJECTED: 'rejected',
} as const satisfies Record<string, StabilityStudyStatus>

export const StabilityStudyStatusLabels: Record<StabilityStudyStatus, string> = {
  [StabilityStudyStatus.DRAFT]: '草稿',
  [StabilityStudyStatus.SUBMITTED]: '待开发者审核',
  [StabilityStudyStatus.DEVELOPER_APPROVED]: '待QC主管审核',
  [StabilityStudyStatus.QC_SUPERVISOR_APPROVED]: '待QA审核',
  [StabilityStudyStatus.QA_APPROVED]: '待QA负责人审核',
  [StabilityStudyStatus.FINAL_APPROVED]: 'QA负责人审核通过',
  [StabilityStudyStatus.ACTIVE]: '进行中',
  [StabilityStudyStatus.COMPLETED]: '已完成',
  [StabilityStudyStatus.CLOSED]: '已关闭',
  [StabilityStudyStatus.REJECTED]: '驳回',
}

export const StabilityStudyStatusColors: Record<StabilityStudyStatus, string> = {
  [StabilityStudyStatus.DRAFT]: 'default',
  [StabilityStudyStatus.SUBMITTED]: 'processing',
  [StabilityStudyStatus.DEVELOPER_APPROVED]: 'processing',
  [StabilityStudyStatus.QC_SUPERVISOR_APPROVED]: 'processing',
  [StabilityStudyStatus.QA_APPROVED]: 'processing',
  [StabilityStudyStatus.FINAL_APPROVED]: 'success',
  [StabilityStudyStatus.ACTIVE]: 'success',
  [StabilityStudyStatus.COMPLETED]: 'success',
  [StabilityStudyStatus.CLOSED]: 'default',
  [StabilityStudyStatus.REJECTED]: 'error',
}

export type SampleNodeStatus = components['schemas']['SampleNodeStatus']

export const SampleNodeStatus = {
  PENDING: 'pending',
  SAMPLING_DONE: 'sampling_done',
  INSPECTION_DONE: 'inspection_done',
  OVERDUE: 'overdue',
} as const satisfies Record<string, SampleNodeStatus>

export const SampleNodeStatusLabels: Record<SampleNodeStatus, string> = {
  [SampleNodeStatus.PENDING]: '待取样',
  [SampleNodeStatus.SAMPLING_DONE]: '已取样',
  [SampleNodeStatus.INSPECTION_DONE]: '检验完成',
  [SampleNodeStatus.OVERDUE]: '已逾期',
}

export const SampleNodeStatusColors: Record<SampleNodeStatus, string> = {
  [SampleNodeStatus.PENDING]: 'default',
  [SampleNodeStatus.SAMPLING_DONE]: 'success',
  [SampleNodeStatus.INSPECTION_DONE]: 'success',
  [SampleNodeStatus.OVERDUE]: 'error',
}

export type StabilityInspectionStatus = components['schemas']['StabilityInspectionStatus']

export const StabilityInspectionStatus = {
  DRAFT: 'draft',
  SUBMITTED: 'submitted',
  APPROVED: 'approved',
  REJECTED: 'rejected',
} as const satisfies Record<string, StabilityInspectionStatus>

export const StabilityInspectionStatusLabels: Record<StabilityInspectionStatus, string> = {
  [StabilityInspectionStatus.DRAFT]: '草稿',
  [StabilityInspectionStatus.SUBMITTED]: '已提交',
  [StabilityInspectionStatus.APPROVED]: '已审核',
  [StabilityInspectionStatus.REJECTED]: '驳回',
}

export const StabilityInspectionStatusColors: Record<StabilityInspectionStatus, string> = {
  [StabilityInspectionStatus.DRAFT]: 'default',
  [StabilityInspectionStatus.SUBMITTED]: 'processing',
  [StabilityInspectionStatus.APPROVED]: 'success',
  [StabilityInspectionStatus.REJECTED]: 'error',
}

export type StabilityInspectionConclusion = components['schemas']['StabilityInspectionConclusion']

export const StabilityInspectionConclusion = {
  QUALIFIED: 'qualified',
  UNQUALIFIED: 'unqualified',
} as const satisfies Record<string, StabilityInspectionConclusion>

export const StabilityInspectionConclusionLabels: Record<StabilityInspectionConclusion, string> = {
  [StabilityInspectionConclusion.QUALIFIED]: '合格',
  [StabilityInspectionConclusion.UNQUALIFIED]: '不合格',
}

export type StabilityItemResult = components['schemas']['StabilityItemResult']

export const StabilityItemResult = {
  PASS: 'pass',
  FAIL: 'fail',
  NA: 'na',
} as const satisfies Record<string, StabilityItemResult>

export const StabilityItemResultLabels: Record<StabilityItemResult, string> = {
  [StabilityItemResult.PASS]: '合格',
  [StabilityItemResult.FAIL]: '不合格',
  [StabilityItemResult.NA]: '不适用',
}

// ========== API 契约类型别名（绑定 OpenAPI Generated Types） ==========

export type StabilitySampleNode = components['schemas']['StabilitySampleNodeResponse']
export type StabilitySampleNodeUpdate = components['schemas']['StabilitySampleNodeUpdate']

export type StabilityInspection = components['schemas']['StabilityInspectionResponse']
export type StabilityInspectionListResponse = components['schemas']['StabilityInspectionPageResponse']
export type StabilityInspectionCreate = components['schemas']['StabilityInspectionCreate']
export type StabilityInspectionUpdate = components['schemas']['StabilityInspectionUpdate']

export type StabilityStudy = components['schemas']['StabilityStudyResponse']
export type StabilityStudyListItem = components['schemas']['StabilityStudyListResponse']
export type StabilityStudyListResponse = components['schemas']['StabilityStudyPageResponse']
export type StabilityStudyCreate = components['schemas']['StabilityStudyCreate']
export type StabilityStudyUpdate = components['schemas']['StabilityStudyUpdate']

export type StabilityApprovalCreate = components['schemas']['StabilityApprovalCreate']

export type StabilityStudyFilter = NonNullable<
  operations['get_api_v1_quality_stability_studies_get']['parameters']['query']
>
export type StabilityInspectionFilter = NonNullable<
  operations['get_api_v1_quality_stability_inspections_get']['parameters']['query']
>

export type TrendData = components['schemas']['StabilityTrendResponse']
