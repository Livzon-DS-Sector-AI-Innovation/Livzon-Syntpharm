/**
 * SafetyCheck：响应/请求契约全部来自 @/types/generated/schema。
 * check_type 收窄为本地 enum 以便选项渲染。
 */

import type { Schemas, QueryOf } from './schema'
import type { CheckType } from './enums'

export type SafetyCheck = Schemas['SafetyCheckResponse']

export type SafetyCheckFormData = Omit<Schemas['SafetyCheckCreate'], 'check_type'> & {
  check_type: CheckType
}

export type SafetyCheckQueryParams = QueryOf<'/api/v1/safety/checks', 'get'>
