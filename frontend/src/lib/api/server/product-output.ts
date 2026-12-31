import { apiFetch, apiFetchRaw, getApiBaseUrl, buildQueryString } from '@/lib/api/server/base'
import type { components } from '@/types/generated/schema'
import type {
  ProductOutputFormData,
  ProductOutputQueryParams,
  ProductOutputUpdateData,
} from '@/types/product-output'

const PATHS = {
  outputs: '/api/v1/production/product-output',
  syncConfig: '/api/v1/production/product-sync-config',
}

/** 汇总 / 批次统计接口的查询参数（前端页面实际使用的字段） */
export interface ProductOutputStatsQuery {
  target_date?: string
  month?: string
  year?: number
  product_id?: string
  start_date?: string
  end_date?: string
}

type S = components['schemas']

// ─── Product Output ───

export async function getProductOutputs(params: ProductOutputQueryParams, headers: Record<string, string>) {
  const qs = buildQueryString(params as Record<string, unknown>)
  return apiFetch<S['ProductOutputListApiResponse']>(
    `${getApiBaseUrl()}${PATHS.outputs}${qs}`,
    { headers },
  )
}

export async function getProductOutput(id: string, headers: Record<string, string>) {
  return apiFetch<S['ProductOutputApiResponse']>(`${getApiBaseUrl()}${PATHS.outputs}/${id}`, { headers })
}

export async function createProductOutput(data: ProductOutputFormData, headers: Record<string, string>) {
  return apiFetch<S['ProductOutputApiResponse']>(`${getApiBaseUrl()}${PATHS.outputs}`, {
    method: 'POST',
    body: JSON.stringify(data),
    headers,
  })
}

export async function updateProductOutput(
  id: string,
  data: ProductOutputUpdateData,
  headers: Record<string, string>,
) {
  return apiFetch<S['ProductOutputApiResponse']>(`${getApiBaseUrl()}${PATHS.outputs}/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
    headers,
  })
}

export async function deleteProductOutput(id: string, headers: Record<string, string>) {
  return apiFetch<S['app__shared__schemas__MessageApiResponse']>(`${getApiBaseUrl()}${PATHS.outputs}/${id}`, {
    method: 'DELETE',
    headers,
  })
}

export async function getWorkshops(headers: Record<string, string>) {
  return apiFetch<S['DataResponse_list_str__']>(`${getApiBaseUrl()}${PATHS.outputs}/workshops`, { headers })
}

export async function getSummary(params: ProductOutputStatsQuery, headers: Record<string, string>) {
  const qs = buildQueryString(params as Record<string, unknown>)
  return apiFetch<S['SummaryApiResponse']>(`${getApiBaseUrl()}${PATHS.outputs}/summary${qs}`, { headers })
}

export async function getBatchCount(params: ProductOutputStatsQuery, headers: Record<string, string>) {
  const qs = buildQueryString(params as Record<string, unknown>)
  return apiFetch<S['DataResponse_BatchCountResponse_']>(
    `${getApiBaseUrl()}${PATHS.outputs}/batch-count${qs}`,
    { headers },
  )
}

export async function importProductOutputs(formData: FormData, headers: Record<string, string>) {
  // 删除 Content-Type，让浏览器自动设置 multipart/form-data
  const { 'Content-Type': _, ...restHeaders } = headers
  return apiFetch<S['DataResponse_ImportResponse_']>(`${getApiBaseUrl()}${PATHS.outputs}/import`, {
    method: 'POST',
    body: formData,
    headers: restHeaders,
  })
}

export async function fetchPreviewImport(formData: FormData, headers: Record<string, string>) {
  const { 'Content-Type': _, ...restHeaders } = headers
  return apiFetch<S['DataResponse_PreviewImportResponse_']>(
    `${getApiBaseUrl()}${PATHS.outputs}/import/preview`,
    {
      method: 'POST',
      body: formData,
      headers: restHeaders,
    },
  )
}

export async function fetchUndoImport(batchId: string, headers: Record<string, string>) {
  return apiFetch<S['DataResponse_UndoImportResponse_']>(
    `${getApiBaseUrl()}${PATHS.outputs}/import/${batchId}`,
    {
      method: 'DELETE',
      headers,
    },
  )
}

export async function batchDeleteProductOutputs(ids: string[], headers: Record<string, string>) {
  return apiFetch<S['DataResponse_BatchDeleteResponse_']>(
    `${getApiBaseUrl()}${PATHS.outputs}/batch?ids=${encodeURIComponent(ids.join(','))}`,
    {
      method: 'DELETE',
      headers,
    },
  )
}

export async function fetchAnnualReview(year: number, headers: Record<string, string>) {
  return apiFetch<S['AnnualReviewApiResponse']>(
    `${getApiBaseUrl()}${PATHS.outputs}/annual-review?year=${year}`,
    { headers },
  )
}

export async function submitAnnualReviewExport(year: number, headers: Record<string, string>) {
  return apiFetch<S['AsyncJobAcceptedResponse']>(
    `${getApiBaseUrl()}${PATHS.outputs}/annual-review/export?year=${year}`,
    { method: 'POST', headers },
  )
}

// ─── Async Jobs：产物导出 / 飞书导入 ───

/** 提交产量记录导出任务（异步），返回 AsyncJobAcceptedResponse 信封。 */
export async function submitProductOutputExport(
  data: components['schemas']['ProductOutputExportRequest'],
  headers: Record<string, string>,
) {
  return apiFetch<S['AsyncJobAcceptedResponse']>(`${getApiBaseUrl()}${PATHS.outputs}/export`, {
    method: 'POST',
    body: JSON.stringify(data),
    headers: { ...headers, 'Content-Type': 'application/json' },
  })
}


/** 下载已完成的导出文件（后端代理对象存储产物）。 */
export async function downloadProductOutputExportJob(
  jobId: string,
  headers: Record<string, string>,
): Promise<{ blob: Blob; filename: string }> {
  const response = await apiFetchRaw(
    `${getApiBaseUrl()}${PATHS.outputs}/export-jobs/${jobId}/download`,
    { headers },
  )

  const disposition = response.headers.get('Content-Disposition') ?? ''
  const encodedMatch = disposition.match(/filename\*=UTF-8''([^;]+)/i)
  const filename = encodedMatch?.[1]
    ? decodeURIComponent(encodedMatch[1])
    : `产量记录_${new Date().toISOString().slice(0, 10)}.xlsx`

  return { blob: await response.blob(), filename }
}

export async function importFromBitable(appToken: string, tableId: string, headers: Record<string, string>) {
  const params = new URLSearchParams({ app_token: appToken })
  if (tableId) params.set('table_id', tableId)
  return apiFetch<S['AsyncJobAcceptedResponse']>(
    `${getApiBaseUrl()}${PATHS.outputs}/import-from-bitable?${params.toString()}`,
    { method: 'POST', headers },
  )
}


// ─── Sync Config ───

export async function getSyncConfig(productId: string, headers: Record<string, string>) {
  return apiFetch<S['DataResponse_ProductSyncConfigResponse_']>(
    `${getApiBaseUrl()}${PATHS.syncConfig}/${productId}`,
    { headers },
  )
}

export async function createSyncConfig(
  data: S['ProductSyncConfigCreate'],
  headers: Record<string, string>,
) {
  return apiFetch<S['DataResponse_ProductSyncConfigResponse_']>(
    `${getApiBaseUrl()}${PATHS.syncConfig}`,
    {
      method: 'POST',
      body: JSON.stringify(data),
      headers: { ...headers, 'Content-Type': 'application/json' },
    },
  )
}

export async function updateSyncConfig(
  configId: string,
  data: S['ProductSyncConfigUpdate'],
  headers: Record<string, string>,
) {
  return apiFetch<S['DataResponse_ProductSyncConfigResponse_']>(
    `${getApiBaseUrl()}${PATHS.syncConfig}/${configId}`,
    {
      method: 'PUT',
      body: JSON.stringify(data),
      headers: { ...headers, 'Content-Type': 'application/json' },
    },
  )
}

export async function deleteSyncConfig(configId: string, headers: Record<string, string>) {
  return apiFetch<S['app__shared__schemas__MessageApiResponse']>(`${getApiBaseUrl()}${PATHS.syncConfig}/${configId}`, {
    method: 'DELETE',
    headers,
  })
}

// ─── Sync Jobs（提交任务，返回 AsyncJobAcceptedResponse） ───

export async function pushToFeishu(productId: string, headers: Record<string, string>) {
  return apiFetch<S['AsyncJobAcceptedResponse']>(
    `${getApiBaseUrl()}${PATHS.syncConfig}/${productId}/push`,
    { method: 'POST', headers },
  )
}

export async function pullFromFeishu(productId: string, headers: Record<string, string>) {
  return apiFetch<S['AsyncJobAcceptedResponse']>(
    `${getApiBaseUrl()}${PATHS.syncConfig}/${productId}/pull`,
    { method: 'POST', headers },
  )
}

export async function bidirectionalSync(productId: string, headers: Record<string, string>) {
  return apiFetch<S['AsyncJobAcceptedResponse']>(
    `${getApiBaseUrl()}${PATHS.syncConfig}/${productId}/sync`,
    { method: 'POST', headers },
  )
}

export async function fetchPreviewPush(productId: string, headers: Record<string, string>) {
  return apiFetch<S['AsyncJobAcceptedResponse']>(
    `${getApiBaseUrl()}${PATHS.syncConfig}/${productId}/preview-push`,
    { method: 'POST', headers },
  )
}

export async function fetchPreviewPull(productId: string, headers: Record<string, string>) {
  return apiFetch<S['AsyncJobAcceptedResponse']>(
    `${getApiBaseUrl()}${PATHS.syncConfig}/${productId}/preview-pull`,
    { method: 'POST', headers },
  )
}

export async function fetchUndoLastSync(productId: string, headers: Record<string, string>) {
  return apiFetch<S['DataResponse_UndoSyncResponse_']>(
    `${getApiBaseUrl()}${PATHS.syncConfig}/${productId}/undo-last-sync`,
    { method: 'POST', headers },
  )
}
