/**
 * 作业规程：响应/请求契约全部来自 @/types/generated/schema。
 */

import type { Schemas, QueryOf } from './schema'

export enum RevisionType {
  MANUAL = 'manual',
  AI = 'ai',
}

export const REVISION_TYPE_OPTIONS = [
  { value: RevisionType.MANUAL, label: '人工修订' },
  { value: RevisionType.AI, label: 'AI修订' },
]

export enum RevisionScope {
  PROCESS = 'process',
  SAFETY_REQUIREMENT = 'safety_requirement',
}

export const REVISION_SCOPE_OPTIONS = [
  { value: RevisionScope.PROCESS, label: '工艺' },
  { value: RevisionScope.SAFETY_REQUIREMENT, label: '安全要求' },
]

export enum ReviewOpinion {
  PENDING = 'pending',
  APPROVED = 'approved',
}

export const REVIEW_OPINION_OPTIONS = [
  { value: ReviewOpinion.PENDING, label: '待审核', color: 'default' },
  { value: ReviewOpinion.APPROVED, label: '已审核', color: 'success' },
]

export type OperationRegulation = Schemas['OperationRegulationResponse']

export type OperationRegulationFormData = Schemas['OperationRegulationCreate']

export type OperationRegulationQueryParams = QueryOf<'/api/v1/safety/regulations', 'get'>
