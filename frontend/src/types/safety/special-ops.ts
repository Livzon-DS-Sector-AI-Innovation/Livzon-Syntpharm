/**
 * 特殊作业：响应/请求契约全部来自 @/types/generated/schema。
 * 类型/等级收窄为本地 enum 以便选项渲染。
 */

import type { Schemas, QueryOf } from './schema'
import type { SpecialOperationType, OperationLevel } from './enums'

export type SpecialOperationPersonnel = Schemas['SpecialOperationPersonnelResponse']

export type SpecialOperationPersonnelFormData = Omit<
  Schemas['SpecialOperationPersonnelCreate'],
  'certificate_type'
> & {
  certificate_type: SpecialOperationType
}

export type SpecialOperationPersonnelQueryParams = QueryOf<'/api/v1/safety/special-operation-personnel', 'get'>

export type SpecialOperationPermit = Schemas['SpecialOperationPermitResponse']

export type SpecialOperationPermitFormData = Omit<
  Schemas['SpecialOperationPermitCreate'],
  'operation_type' | 'operation_level'
> & {
  operation_type: SpecialOperationType
  operation_level?: OperationLevel
}

export type SpecialOperationPermitQueryParams = QueryOf<'/api/v1/safety/special-operation-permits', 'get'>
