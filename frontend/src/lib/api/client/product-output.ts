import { apiGet } from '@/lib/api/client'
import type { PollingJobState } from '@/hooks/usePollingJob'
import type { components } from '@/types/generated/schema'

const API_BASE = '/api/v1/production'

type S = components['schemas']

interface SyncJobStateBody<T> {
  status: 'running' | 'done' | 'failed'
  result?: T | null
  error?: string | null
}

async function fetchSyncJob<T>(url: string, jobId: string): Promise<PollingJobState<T>> {
  const state = await apiGet<SyncJobStateBody<T> | undefined>(url, { cache: 'no-store' })
  if (!state) throw new Error('查询同步任务失败：响应缺少 data')
  return {
    job_id: jobId,
    status: state.status,
    result: state.result ?? null,
    error: state.error ?? null,
  }
}

/** 轮询推送任务状态；404 表示「查不到状态」，由 usePollingJob 兜底。 */
export function fetchPushJobState(productId: string, jobId: string): Promise<PollingJobState<S['SyncResult']>> {
  return fetchSyncJob(`${API_BASE}/product-sync-config/${productId}/push-jobs/${jobId}`, jobId)
}

export function fetchPullJobState(productId: string, jobId: string): Promise<PollingJobState<S['SyncResult']>> {
  return fetchSyncJob(`${API_BASE}/product-sync-config/${productId}/pull-jobs/${jobId}`, jobId)
}

export function fetchBidirectionalSyncJobState(
  productId: string,
  jobId: string,
): Promise<PollingJobState<S['BidirectionalSyncResult']>> {
  return fetchSyncJob(`${API_BASE}/product-sync-config/${productId}/sync-jobs/${jobId}`, jobId)
}

export function fetchPreviewPushJobState(
  productId: string,
  jobId: string,
): Promise<PollingJobState<S['PreviewPushResponse']>> {
  return fetchSyncJob(`${API_BASE}/product-sync-config/${productId}/preview-push-jobs/${jobId}`, jobId)
}

export function fetchPreviewPullJobState(
  productId: string,
  jobId: string,
): Promise<PollingJobState<S['PreviewPullResponse']>> {
  return fetchSyncJob(`${API_BASE}/product-sync-config/${productId}/preview-pull-jobs/${jobId}`, jobId)
}

export function fetchImportFromBitableJobState(jobId: string): Promise<PollingJobState<S['ImportResponse']>> {
  return fetchSyncJob(`${API_BASE}/product-output/import-from-bitable/jobs/${jobId}`, jobId)
}

export function fetchProductOutputExportJobState(
  jobId: string,
): Promise<PollingJobState<Record<string, unknown>>> {
  return fetchSyncJob(`${API_BASE}/product-output/export-jobs/${jobId}`, jobId)
}
