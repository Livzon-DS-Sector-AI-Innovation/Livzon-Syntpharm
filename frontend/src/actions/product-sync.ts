'use server'

import { getAuthHeaders } from '@/lib/auth'
import { unwrapResponse } from '@/lib/api/envelope'
import {
  fetchPreviewPush as fetchPreviewPushApi,
  fetchPreviewPull as fetchPreviewPullApi,
  fetchUndoLastSync as fetchUndoLastSyncApi,
} from '@/lib/api/server/product-output'

/** 提交预览推送任务（异步），返回 job_id */
export async function fetchPreviewPush(productId: string): Promise<string> {
  const authHeaders = await getAuthHeaders()
  const response = await fetchPreviewPushApi(productId, authHeaders)
  return unwrapResponse(response).job_id
}

/** 提交预览拉取任务（异步），返回 job_id */
export async function fetchPreviewPull(productId: string): Promise<string> {
  const authHeaders = await getAuthHeaders()
  const response = await fetchPreviewPullApi(productId, authHeaders)
  return unwrapResponse(response).job_id
}

export async function fetchUndoLastSync(productId: string) {
  const authHeaders = await getAuthHeaders()
  return fetchUndoLastSyncApi(productId, authHeaders)
}
