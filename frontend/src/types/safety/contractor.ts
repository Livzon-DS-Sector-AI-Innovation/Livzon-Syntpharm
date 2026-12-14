/**
 * Contractor：响应/请求契约全部来自 @/types/generated/schema。
 * 资质枚举收窄为本地 enum；JSON 子结构保留精确类型。
 */

import type { Schemas, QueryOf } from './schema'
import type { QualificationTypeEnum, QualificationLevelEnum } from './enums'

type SpecialOpPersonnel = { name: string; cert_type: string; cert_no: string; expiry?: string }
type Violation = { date: string; description: string; severity: string; handler?: string; result?: string }
type Evaluation = { score: number; comments?: string; evaluator?: string; date?: string }

export type Contractor = Schemas['ContractorResponse']

export type ContractorFormData = Omit<
  Schemas['ContractorCreate'],
  'qualification_type' | 'qualification_level' | 'special_op_personnel'
> & {
  qualification_type: QualificationTypeEnum
  qualification_level?: QualificationLevelEnum
  special_op_personnel?: SpecialOpPersonnel[]
}

export type ContractorQueryParams = QueryOf<'/api/v1/safety/contractors', 'get'>

export type ContractorWorkRecord = Omit<Schemas['ContractorWorkRecordResponse'], 'violations' | 'evaluation'> & {
  violations?: Violation[]
  evaluation?: Evaluation
}

export type ContractorWorkRecordFormData = Omit<Schemas['ContractorWorkRecordCreate'], 'violations'> & {
  violations?: Violation[]
}
