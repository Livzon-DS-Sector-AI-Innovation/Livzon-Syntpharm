/**
 * 质量检验台账：服务端只读取数。
 *
 * 注意：读操作必须走这里，不能包进 `actions/`（'use server'），
 * 否则 cookies() 取不到 auth_token，后端 401、整页 500。
 */

import { apiFetch, buildQueryString, unwrapResponse } from '@/lib/api/server/base'
import type { components } from '@/types/generated/schema'
import type {
  QcAttentionBatch,
  QcBatchCreateInput,
  QcBatchImportResult,
  QcBatchPageData,
  QcBatchRow,
  QcItem,
  QcItemAlias,
  QcItemAliasCreateInput,
  QcStandard,
  QcStandardCreateInput,
  QcStandardUpdateInput,
  QcItemUpdatePayload,
  QcProduct,
  QcProductCreateInput,
  QcProductListItem,
  QcRejudgeResult,
  QcStats,
} from '@/types/qc-report'

type Schemas = components['schemas']

const BASE = '/api/v1/quality/qc-report'

export async function fetchQcProducts(params?: {
  keyword?: string
  category?: string
  top_level?: string
}): Promise<QcProductListItem[]> {
  const qs = buildQueryString({
    keyword: params?.keyword,
    category: params?.category,
    top_level: params?.top_level,
  })
  const raw = await apiFetch<Schemas['QcProductListApiResponse']>(`${BASE}/products${qs}`)
  return (unwrapResponse(raw) ?? []) as QcProductListItem[]
}

export async function fetchQcProduct(productId: string): Promise<QcProduct> {
  const raw = await apiFetch<Schemas['QcProductApiResponse']>(`${BASE}/products/${productId}`)
  return unwrapResponse(raw) as QcProduct
}

/**
 * 取品种；不存在时返回 null 而不是抛错。
 * 品种被删掉后再访问它的报表页是很常见的（书签、历史记录），
 * 这种情况应该走 404，不该在控制台打一屏堆栈。
 */
export async function fetchQcProductOrNull(productId: string): Promise<QcProduct | null> {
  try {
    return await fetchQcProduct(productId)
  } catch (error) {
    if (error instanceof Error && /不存在|未找到|404|not found/i.test(error.message)) {
      return null
    }
    throw error
  }
}

export async function fetchQcItems(productId: string, standardId?: string | null): Promise<QcItem[]> {
  // 传 standardId 时按该标准取限值与 CQA 标记（标准级隔离）
  const query = standardId ? `?standard_id=${encodeURIComponent(standardId)}` : ''
  const raw = await apiFetch<Schemas['QcItemListApiResponse']>(
    `${BASE}/products/${productId}/items${query}`,
  )
  return (unwrapResponse(raw) ?? []) as QcItem[]
}

export async function fetchQcItemAliases(productId: string): Promise<QcItemAlias[]> {
  const raw = await apiFetch<Schemas['QcItemAliasListApiResponse']>(
    `${BASE}/products/${productId}/item-aliases`,
  )
  return (unwrapResponse(raw) ?? []) as QcItemAlias[]
}

export async function createQcItemAlias(
  productId: string,
  input: QcItemAliasCreateInput,
): Promise<QcItemAlias> {
  const raw = await apiFetch<Schemas['QcItemAliasApiResponse']>(
    `${BASE}/products/${productId}/item-aliases`,
    { method: 'POST', body: JSON.stringify(input) },
  )
  return unwrapResponse(raw) as QcItemAlias
}

export async function deleteQcItemAlias(aliasId: string): Promise<void> {
  await apiFetch<Schemas['QcItemAliasApiResponse']>(`${BASE}/item-aliases/${aliasId}`, {
    method: 'DELETE',
  })
}

export async function fetchQcStandards(productId: string): Promise<QcStandard[]> {
  const raw = await apiFetch<Schemas['QcStandardListApiResponse']>(`${BASE}/products/${productId}/standards`)
  return (unwrapResponse(raw) ?? []) as QcStandard[]
}

export async function createQcStandard(
  productId: string,
  data: QcStandardCreateInput,
): Promise<QcStandard> {
  const raw = await apiFetch<Schemas['QcStandardApiResponse']>(`${BASE}/products/${productId}/standards`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
  return unwrapResponse(raw) as QcStandard
}

export async function updateQcStandard(
  standardId: string,
  data: QcStandardUpdateInput,
): Promise<QcStandard> {
  const raw = await apiFetch<Schemas['QcStandardApiResponse']>(`${BASE}/standards/${standardId}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
  return unwrapResponse(raw) as QcStandard
}

export async function updateQcStandardCqaItems(
  standardId: string,
  itemIds: string[],
): Promise<QcStandard> {
  const raw = await apiFetch<Schemas['QcStandardApiResponse']>(
    `${BASE}/standards/${standardId}/cqa-items`,
    { method: 'PUT', body: JSON.stringify({ item_ids: itemIds }) },
  )
  return unwrapResponse(raw) as QcStandard
}

export async function deleteQcStandard(standardId: string): Promise<QcStandard> {
  const raw = await apiFetch<Schemas['QcStandardApiResponse']>(`${BASE}/standards/${standardId}`, {
    method: 'DELETE',
  })
  return unwrapResponse(raw) as QcStandard
}

export async function fetchQcBatches(params: {
  productId: string
  page?: number
  page_size?: number
  batch_no?: string
  level?: string
  /** 传了就用该标准限值实时重判（不落库），用于切换标准看合规差异 */
  standard_id?: string
}): Promise<QcBatchPageData> {
  const qs = buildQueryString({
    page: params.page,
    page_size: params.page_size,
    batch_no: params.batch_no,
    level: params.level,
    standard_id: params.standard_id,
  })
  const raw = await apiFetch<Schemas['QcBatchPageApiResponse']>(
    `${BASE}/products/${params.productId}/batches${qs}`,
  )
  return unwrapResponse(raw) as QcBatchPageData
}

export async function fetchQcStats(productId: string, standardId?: string | null): Promise<QcStats> {
  // 批次按标准隔离：统计也要按标准取，否则切标准后 KPI 不变
  const query = standardId ? `?standard_id=${encodeURIComponent(standardId)}` : ''
  const raw = await apiFetch<Schemas['QcStatsApiResponse']>(`${BASE}/products/${productId}/stats${query}`)
  return unwrapResponse(raw) as QcStats
}

export async function fetchQcAttentionBatches(limit = 20): Promise<QcAttentionBatch[]> {
  const raw = await apiFetch<Schemas['QcAttentionBatchListApiResponse']>(
    `${BASE}/attention-batches?limit=${limit}`,
  )
  return (unwrapResponse(raw) ?? []) as QcAttentionBatch[]
}


// ── 写操作（由 actions/qc-report.ts 调用；读写都不允许放在客户端） ──

export async function createQcProduct(data: QcProductCreateInput): Promise<QcProduct> {
  const raw = await apiFetch<Schemas['QcProductApiResponse']>(`${BASE}/products`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
  return unwrapResponse(raw)
}

export async function updateQcItem(itemId: string, data: QcItemUpdatePayload): Promise<QcItem> {
  const raw = await apiFetch<Schemas['QcItemApiResponse']>(`${BASE}/items/${itemId}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
  return unwrapResponse(raw) as QcItem
}

export async function createQcBatch(
  productId: string,
  data: QcBatchCreateInput,
): Promise<QcBatchRow> {
  const raw = await apiFetch<Schemas['QcBatchApiResponse']>(
    `${BASE}/products/${productId}/batches`,
    { method: 'POST', body: JSON.stringify(data) },
  )
  return unwrapResponse(raw) as QcBatchRow
}

export async function rejudgeQcProduct(
  productId: string,
  standardId?: string | null,
): Promise<QcRejudgeResult> {
  // 只重判当前标准的批次：批次已按标准隔离，全量重判会让别的标准用错限值
  const query = standardId ? `?standard_id=${encodeURIComponent(standardId)}` : ''
  const raw = await apiFetch<Schemas['QcRejudgeApiResponse']>(
    `${BASE}/products/${productId}/rejudge${query}`,
    { method: 'POST' },
  )
  return unwrapResponse(raw) as QcRejudgeResult
}

export async function deleteQcProduct(productId: string): Promise<void> {
  await apiFetch(`${BASE}/products/${productId}`, { method: 'DELETE' })
}

/** 批次表批量导入（xlsx 上传），返回导入统计。 */
export async function importQcBatches(
  productId: string,
  file: File,
  mode: 'append' | 'update' = 'append',
  standardId?: string | null,
): Promise<QcBatchImportResult> {
  const form = new FormData()
  form.append('file', file)
  form.append('mode', mode)
  // 批次按标准隔离：导入必须落到当前页签的标准下
  if (standardId) form.append('standard_id', standardId)
  const raw = await apiFetch<Schemas['QcBatchImportApiResponse']>(
    `${BASE}/products/${productId}/batches/import`,
    { method: 'POST', body: form },
  )
  return unwrapResponse(raw) as QcBatchImportResult
}
