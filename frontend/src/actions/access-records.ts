'use server'

import { cookies } from 'next/headers'
import { unwrapResponse } from '@/lib/api/server/base'
import { getAccessRecordsApi } from '@/lib/api/server/audit'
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