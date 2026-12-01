'use server'

import { cookies } from 'next/headers'
import { unwrapResponse } from '@/lib/api/server/base'
import { getAccessRecordsApi, reportAccessEventApi } from '@/lib/api/server/audit'
import type { components } from '@/types/generated/schema'
import type { AccessRecordListResponse, AccessRecordQuery } from '@/types/access-record'

export async function getAccessRecords(params: AccessRecordQuery): Promise<AccessRecordListResponse> {
  const cookieStore = await cookies()
  const token = cookieStore.get('auth_token')

  const data = unwrapResponse(await getAccessRecordsApi(token?.value || '', params))

  return (
    data ?? {
      items: [],
      total: 0,
      page: params.page ?? 1,
      page_size: params.page_size ?? 20,
    }
  )
}

/**
 * 上报一条访问事件（页面访问 / 外部跳转）。
 *
 * 静默语义：未登录、接口失败、后端限流去重都返回 false，不抛错——
 * 埋点失败绝不影响页面业务。返回是否真正落库。
 */
export async function reportAccessEvent(payload: components['schemas']['AccessEventCreate']): Promise<boolean> {
  const cookieStore = await cookies()
  const token = cookieStore.get('auth_token')
  if (!token?.value) return false

  try {
    const data = unwrapResponse(await reportAccessEventApi(token.value, payload))
    return data?.recorded ?? false
  } catch {
    return false
  }
}
