import { apiFetch, getApiBaseUrl } from '@/lib/api/server/base'
import type { components } from '@/types/generated/schema'
import type { AccessRecordQuery } from '@/types/access-record'
import type { AuditLogQuery } from '@/types/audit'

export async function getAuditLogsApi(authToken: string, params: AuditLogQuery) {
  const searchParams = new URLSearchParams()
  if (params.page) searchParams.set('page', String(params.page))
  if (params.page_size) searchParams.set('page_size', String(params.page_size))
  if (params.user_id) searchParams.set('user_id', params.user_id)
  if (params.action) searchParams.set('action', params.action)
  if (params.resource_type) searchParams.set('resource_type', params.resource_type)
  if (params.keyword) searchParams.set('keyword', params.keyword)
  if (params.page_prefix) searchParams.set('page_prefix', params.page_prefix)

  return apiFetch<components['schemas']['AuditLogListResponse']>(
    `${getApiBaseUrl()}/api/v1/audit/logs?${searchParams.toString()}`,
    { headers: { Authorization: `Bearer ${authToken}` } },
  )
}

/** 访问记录查询参数 → query string（列表与导出共用） */
export function buildAccessRecordQueryString(params: AccessRecordQuery): string {
  const searchParams = new URLSearchParams()
  if (params.page) searchParams.set('page', String(params.page))
  if (params.page_size) searchParams.set('page_size', String(params.page_size))
  if (params.user_id) searchParams.set('user_id', params.user_id)
  if (params.event_type) searchParams.set('event_type', params.event_type)
  if (params.page_prefix) searchParams.set('page_prefix', params.page_prefix)
  if (params.keyword) searchParams.set('keyword', params.keyword)
  if (params.start_time) searchParams.set('start_time', params.start_time)
  if (params.end_time) searchParams.set('end_time', params.end_time)
  return searchParams.toString()
}

export async function getAccessRecordsApi(authToken: string, params: AccessRecordQuery) {
  return apiFetch<components['schemas']['AccessEventListResponse']>(
    `${getApiBaseUrl()}/api/v1/audit/access-events?${buildAccessRecordQueryString(params)}`,
    { headers: { Authorization: `Bearer ${authToken}` } },
  )
}

/** 上报一条访问事件（页面访问 / 外部跳转），供 Server Action 调用 */
export async function reportAccessEventApi(
  authToken: string,
  payload: components['schemas']['AccessEventCreate'],
) {
  return apiFetch<components['schemas']['AccessEventCreateResponse']>(
    `${getApiBaseUrl()}/api/v1/audit/access-events`,
    {
      method: 'POST',
      headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
      body: JSON.stringify(payload),
    },
  )
}
