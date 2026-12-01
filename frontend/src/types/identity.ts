/**
 * 登录日志类型。
 *
 * 后端已声明 `response_model=LoginLogListApiResponse`，契约直接从 OpenAPI 生成物派生，
 * 不再手写（手写版曾因后端加字段而漏同步）。
 */
import type { components } from '@/types/generated/schema'

export type LoginLog = components['schemas']['LoginLogResponse']
export type LoginLogListResponse = components['schemas']['LoginLogListResponse']

/** 登录日志查询参数（actions 与 lib/api/server 共用一份，避免两层各写一遍）。 */
export interface LoginLogQuery {
  page?: number
  page_size?: number
  status?: string
  keyword?: string
}