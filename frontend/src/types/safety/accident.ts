/**
 * Accident：响应/请求契约全部来自 @/types/generated/schema。
 * accident_type / accident_level 收窄为本地 enum。
 */

import type { Schemas, QueryOf } from './schema'
import type { AccidentType, AccidentLevel } from './enums'

export type Accident = Schemas['AccidentResponse']

export type AccidentFormData = Omit<Schemas['AccidentCreate'], 'accident_type' | 'accident_level'> & {
  accident_type: AccidentType
  accident_level: AccidentLevel
}

export type AccidentQueryParams = QueryOf<'/api/v1/safety/accidents', 'get'>
