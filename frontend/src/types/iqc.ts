// ========== IQC 检验类型定义（绑定 OpenAPI Generated Types） ==========

import type { components, operations } from '@/types/generated/schema'

export type IQCSourceType = components['schemas']['app__modules__quality__qms__iqc_schemas__SourceType']
export const IQCSourceType = {
  PURCHASE_INBOUND: 'purchase_inbound',
  SUPPLIER_DELIVERY: 'supplier_delivery',
} as const satisfies Record<string, IQCSourceType>

export const IQCSourceTypeLabels: Record<IQCSourceType, string> = {
  [IQCSourceType.PURCHASE_INBOUND]: '采购到货',
  [IQCSourceType.SUPPLIER_DELIVERY]: '供应商直送',
}

export type MaterialCategory = components['schemas']['app__modules__quality__qms__iqc_schemas__MaterialCategory']
export const MaterialCategory = {
  RAW_MATERIAL: 'raw_material',
  EXCIPIENT: 'excipient',
  PACKAGING_MATERIAL: 'packaging_material',
} as const satisfies Record<string, MaterialCategory>

export const MaterialCategoryLabels: Record<MaterialCategory, string> = {
  [MaterialCategory.RAW_MATERIAL]: '原料药',
  [MaterialCategory.EXCIPIENT]: '辅料',
  [MaterialCategory.PACKAGING_MATERIAL]: '包装材料',
}

export type InspectionStatus = components['schemas']['IQCInspectionResponse']['status']
export const InspectionStatus = {
  DRAFT: 'draft',
  SUBMITTED: 'submitted',
  DEPARTMENT_APPROVED: 'department_approved',
  QA_APPROVED: 'qa_approved',
  FINAL_APPROVED: 'final_approved',
  REJECTED: 'rejected',
} as const satisfies Record<string, InspectionStatus>

export const InspectionStatusLabels: Record<InspectionStatus, string> = {
  [InspectionStatus.DRAFT]: '草稿',
  [InspectionStatus.SUBMITTED]: '已提交',
  [InspectionStatus.DEPARTMENT_APPROVED]: '部门负责人已审核',
  [InspectionStatus.QA_APPROVED]: 'QA已审核',
  [InspectionStatus.FINAL_APPROVED]: '质量负责人终审通过',
  [InspectionStatus.REJECTED]: '驳回',
}

export const InspectionStatusColors: Record<InspectionStatus, string> = {
  [InspectionStatus.DRAFT]: 'default',
  [InspectionStatus.SUBMITTED]: 'processing',
  [InspectionStatus.DEPARTMENT_APPROVED]: 'processing',
  [InspectionStatus.QA_APPROVED]: 'processing',
  [InspectionStatus.FINAL_APPROVED]: 'success',
  [InspectionStatus.REJECTED]: 'error',
}

export type InspectionConclusion = NonNullable<components['schemas']['IQCInspectionResponse']['inspection_conclusion']>
export const InspectionConclusion = {
  QUALIFIED: 'qualified',
  UNQUALIFIED: 'unqualified',
  CONDITIONAL: 'conditional',
} as const satisfies Record<string, InspectionConclusion>

export const InspectionConclusionLabels: Record<InspectionConclusion, string> = {
  [InspectionConclusion.QUALIFIED]: '合格',
  [InspectionConclusion.UNQUALIFIED]: '不合格',
  [InspectionConclusion.CONDITIONAL]: '条件合格',
}

export const InspectionConclusionColors: Record<InspectionConclusion, string> = {
  [InspectionConclusion.QUALIFIED]: 'success',
  [InspectionConclusion.UNQUALIFIED]: 'error',
  [InspectionConclusion.CONDITIONAL]: 'warning',
}

export type ItemResult = NonNullable<components['schemas']['IQCInspectionItemResponse']['result']>
export const ItemResult = {
  PASS: 'pass',
  FAIL: 'fail',
  NA: 'na',
} as const satisfies Record<string, ItemResult>

export const ItemResultLabels: Record<ItemResult, string> = {
  [ItemResult.PASS]: '合格',
  [ItemResult.FAIL]: '不合格',
  [ItemResult.NA]: '不适用',
}

// ========== API 契约类型别名 ==========

export type IQCInspectionItem = components['schemas']['IQCInspectionItemResponse']
export type IQCInspection = components['schemas']['IQCInspectionResponse']
export type IQCInspectionListItem = components['schemas']['IQCInspectionListResponse']
export type IQCInspectionListResponse = components['schemas']['IQCInspectionPageResponse']
export type IQCInspectionCreate = components['schemas']['IQCInspectionCreate']
export type IQCInspectionItemCreate = components['schemas']['IQCInspectionItemCreate']
export type IQCInspectionUpdate = components['schemas']['IQCInspectionUpdate']
export type IQCApprovalRecord = components['schemas']['IQCApprovalRecordResponse']
export type IQCApprovalCreate = components['schemas']['IQCApprovalCreate']
type QueryParams<T> = { [K in keyof T]: Exclude<T[K], null> }

export type IQCInspectionFilter = QueryParams<
  NonNullable<operations['get_api_v1_quality_iqc_inspections_get']['parameters']['query']>
>
