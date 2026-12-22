import { apiFetch, apiFetchData, apiFetchRaw, getApiBaseUrl, buildQueryString } from '@/lib/api/server/base'
import type {
  AnnualReviewData,
  ProductOutputFormData,
  ProductOutputQueryParams,
} from '@/types/product-output'

export async function getProductOutputs(
  params: ProductOutputQueryParams,
  headers: Record<string, string>,
) {
  const qs = buildQueryString(params as Record<string, unknown>)
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/product-output${qs}`, { headers })
}

export async function getProductOutput(id: string, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/product-output/${id}`, { headers })
}

export async function createProductOutput(data: ProductOutputFormData, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/product-output`, {
    method: 'POST',
    body: JSON.stringify(data),
    headers,
  })
}

export async function updateProductOutput(id: string, data: Partial<ProductOutputFormData>, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/product-output/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
    headers,
  })
}

export async function deleteProductOutput(id: string, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/product-output/${id}`, {
    method: 'DELETE',
    headers,
  })
}

export async function getWorkshops(headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/product-output/workshops`, { headers })
}

export async function getSummary(
  params: {
    target_date?: string
    month?: string
    year?: number
    product_id?: string
    start_date?: string
    end_date?: string
  },
  headers: Record<string, string>,
) {
  const qs = buildQueryString(params as Record<string, unknown>)
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/product-output/summary${qs}`, { headers })
}

export async function importProductOutputs(formData: FormData, headers: Record<string, string>) {
  // 删除 Content-Type，让浏览器自动设置 multipart/form-data
  const { 'Content-Type': _, ...restHeaders } = headers
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/product-output/import`, {
    method: 'POST',
    body: formData,
    headers: restHeaders,
  })
}

export async function getBatchCount(
  params: {
    target_date?: string
    month?: string
    year?: number
    product_id?: string
    start_date?: string
    end_date?: string
  },
  headers: Record<string, string>,
) {
  const qs = buildQueryString(params as Record<string, unknown>)
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/product-output/batch-count${qs}`, { headers })
}
// ─── Sync Config ───

export async function getSyncConfig(productId: string, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/product-sync-config/${productId}`, { headers })
}

export async function createSyncConfig(data: Record<string, unknown>, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/product-sync-config`, {
    method: 'POST',
    body: JSON.stringify(data),
    headers: { ...headers, 'Content-Type': 'application/json' },
  })
}

export async function updateSyncConfig(configId: string, data: Record<string, unknown>, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/product-sync-config/${configId}`, {
    method: 'PUT',
    body: JSON.stringify(data),
    headers: { ...headers, 'Content-Type': 'application/json' },
  })
}

export async function deleteSyncConfig(configId: string, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/product-sync-config/${configId}`, {
    method: 'DELETE',
    headers,
  })
}

export async function pushToFeishu(productId: string, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/product-sync-config/${productId}/push`, {
    method: 'POST',
    headers,
  })
}

export async function pullFromFeishu(productId: string, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/product-sync-config/${productId}/pull`, {
    method: 'POST',
    headers,
  })
}

export async function bidirectionalSync(productId: string, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/product-sync-config/${productId}/sync`, {
    method: 'POST',
    headers,
  })
}

export async function importFromBitable(appToken: string, tableId: string, headers: Record<string, string>) {
  const params = new URLSearchParams({ app_token: appToken })
  if (tableId) params.set('table_id', tableId)
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/product-output/import-from-bitable?${params.toString()}`, {
    method: 'POST',
    headers,
  })
}

export async function batchDeleteProductOutputs(ids: string[], headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/product-output/batch?ids=${ids.join(',')}`, {
    method: 'DELETE',
    headers,
  })
}

export async function fetchAnnualReview(year: number, headers: Record<string, string>): Promise<AnnualReviewData> {
  return apiFetchData<AnnualReviewData>(
    `${getApiBaseUrl()}/api/v1/production/product-output/annual-review?year=${year}`,
    { headers },
  )
}

export async function fetchExportAnnualReview(year: number, headers: Record<string, string>) {
  return apiFetchRaw(`${getApiBaseUrl()}/api/v1/production/product-output/annual-review/export?year=${year}`, { headers })
}

/**
 * 后端尚未在 OpenAPI 暴露产品同步/导入预览的响应模型，这里集中收窄一次，
 * 避免每个调用点各自 `as`。后端补 schema 后改为 `components['schemas'][...]`。
 */
type SyncEnvelope<T> = { code: number; message: string; data: T }

export async function fetchPreviewImport(formData: FormData, headers: Record<string, string>) {
  // 删除 Content-Type，让浏览器自动设置 multipart/form-data
  const { 'Content-Type': _, ...restHeaders } = headers
  return apiFetch<SyncEnvelope<Record<string, unknown>>>(`${getApiBaseUrl()}/api/v1/production/product-output/import/preview`, {
    method: 'POST',
    body: formData,
    headers: restHeaders,
  })
}

export async function fetchUndoImport(batchId: string, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/product-output/import/${batchId}`, {
    method: 'DELETE',
    headers,
  })
}

export async function fetchPreviewPush(productId: string, headers: Record<string, string>) {
  return apiFetch<SyncEnvelope<{ to_create: number; to_update: number; to_skip: number }>>(`${getApiBaseUrl()}/api/v1/production/product-sync-config/${productId}/preview-push`, {
    method: 'POST',
    headers,
  })
}

export async function fetchPreviewPull(productId: string, headers: Record<string, string>) {
  return apiFetch<SyncEnvelope<{ to_create: number; to_update: number }>>(`${getApiBaseUrl()}/api/v1/production/product-sync-config/${productId}/preview-pull`, {
    method: 'POST',
    headers,
  })
}

export async function fetchUndoLastSync(productId: string, headers: Record<string, string>) {
  return apiFetch<SyncEnvelope<unknown>>(`${getApiBaseUrl()}/api/v1/production/product-sync-config/${productId}/undo-last-sync`, {
    method: 'POST',
    headers,
  })
}
