/**
 * 登录日志类型（绑定 OpenAPI Generated Types）。
 */
import type { components, operations } from '@/types/generated/schema'

export type LoginLog = components['schemas']['LoginLogResponse']
export type LoginLogListResponse = components['schemas']['LoginLogListResponse']

/** 登录日志查询参数（直接取自生成契约）。 */
export type LoginLogQuery = NonNullable<
  operations['list_login_logs_api_v1_identity_login_logs_get']['parameters']['query']
>
