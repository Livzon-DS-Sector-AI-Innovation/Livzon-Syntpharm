'use server'

import { revalidatePath } from 'next/cache'
import { getAuthHeaders } from '@/lib/auth'
import { unwrapResponse } from '@/lib/api/envelope'
import type { components } from '@/types/generated/schema'
import type {
  AnnualReviewData,
  ProductOutputFormData,
  ProductOutputQueryParams,
  ProductOutputUpdateData,
} from '@/types/product-output'
import type { ProductOutputStatsQuery } from '@/lib/api/server/product-output'
import {
  getProductOutputs as getProductOutputsApi,
  getProductOutput as getProductOutputApi,
  createProductOutput as createProductOutputApi,
  updateProductOutput as updateProductOutputApi,
  deleteProductOutput as deleteProductOutputApi,
  getWorkshops as getWorkshopsApi,
  getSummary as getSummaryApi,
  importProductOutputs as importProductOutputsApi,
  fetchPreviewImport as fetchPreviewImportApi,
  fetchUndoImport as fetchUndoImportApi,
  getBatchCount as getBatchCountApi,
  getSyncConfig as getSyncConfigApi,
  createSyncConfig as createSyncConfigApi,
  updateSyncConfig as updateSyncConfigApi,
  deleteSyncConfig as deleteSyncConfigApi,
  pushToFeishu as pushToFeishuApi,
  pullFromFeishu as pullFromFeishuApi,
  bidirectionalSync as bidirectionalSyncApi,
  importFromBitable as importFromBitableApi,
  batchDeleteProductOutputs as batchDeleteApi,
  fetchAnnualReview as fetchAnnualReviewApi,
  fetchExportAnnualReview as fetchExportAnnualReviewApi,
  submitProductOutputExport as submitProductOutputExportApi,
  downloadProductOutputExportJob as downloadProductOutputExportJobApi,
} from '@/lib/api/server/product-output'

export async function getProductOutputs(params: ProductOutputQueryParams = {}) {
  const authHeaders = await getAuthHeaders()
  return getProductOutputsApi(params, authHeaders)
}

export async function getProductOutput(id: string) {
  const authHeaders = await getAuthHeaders()
  return getProductOutputApi(id, authHeaders)
}

export async function createProductOutput(data: ProductOutputFormData) {
  const authHeaders = await getAuthHeaders()
  const response = await createProductOutputApi(data, authHeaders)
  revalidatePath('/production/product-output')
  return response
}

export async function updateProductOutput(id: string, data: ProductOutputUpdateData) {
  const authHeaders = await getAuthHeaders()
  const response = await updateProductOutputApi(id, data, authHeaders)
  revalidatePath('/production/product-output')
  return response
}

export async function deleteProductOutput(id: string) {
  const authHeaders = await getAuthHeaders()
  const response = await deleteProductOutputApi(id, authHeaders)
  revalidatePath('/production/product-output')
  return response
}

export async function getWorkshops() {
  const authHeaders = await getAuthHeaders()
  return getWorkshopsApi(authHeaders)
}

export async function getSummary(params: ProductOutputStatsQuery = {}) {
  const authHeaders = await getAuthHeaders()
  return getSummaryApi(params, authHeaders)
}

export async function importProductOutputs(formData: FormData) {
  const authHeaders = await getAuthHeaders()
  const response = await importProductOutputsApi(formData, authHeaders)
  revalidatePath('/production/product-output')
  return response
}

export async function getBatchCount(params: ProductOutputStatsQuery = {}) {
  const authHeaders = await getAuthHeaders()
  return getBatchCountApi(params, authHeaders)
}

// ─── Sync Config Actions ───

export async function getSyncConfig(productId: string) {
  const authHeaders = await getAuthHeaders()
  return getSyncConfigApi(productId, authHeaders)
}

export async function createSyncConfig(data: components['schemas']['ProductSyncConfigCreate']) {
  const authHeaders = await getAuthHeaders()
  return createSyncConfigApi(data as unknown as Record<string, unknown>, authHeaders)
}

export async function updateSyncConfig(
  configId: string,
  data: components['schemas']['ProductSyncConfigUpdate'],
) {
  const authHeaders = await getAuthHeaders()
  return updateSyncConfigApi(configId, data as unknown as Record<string, unknown>, authHeaders)
}

export async function deleteSyncConfig(configId: string) {
  const authHeaders = await getAuthHeaders()
  return deleteSyncConfigApi(configId, authHeaders)
}

/** 提交推送任务（异步），返回 job_id，轮询见 lib/api/client/product-output.ts */
export async function pushToFeishu(productId: string): Promise<string> {
  const authHeaders = await getAuthHeaders()
  const response = await pushToFeishuApi(productId, authHeaders)
  return unwrapResponse(response).job_id
}

/** 提交拉取任务（异步），返回 job_id */
export async function pullFromFeishu(productId: string): Promise<string> {
  const authHeaders = await getAuthHeaders()
  const response = await pullFromFeishuApi(productId, authHeaders)
  return unwrapResponse(response).job_id
}

/** 提交双向同步任务（异步），返回 job_id */
export async function bidirectionalSync(productId: string): Promise<string> {
  const authHeaders = await getAuthHeaders()
  const response = await bidirectionalSyncApi(productId, authHeaders)
  return unwrapResponse(response).job_id
}

/** 提交从飞书多维表格导入任务（异步），返回 job_id */
export async function importFromBitable(appToken: string, tableId: string = ''): Promise<string> {
  const authHeaders = await getAuthHeaders()
  const response = await importFromBitableApi(appToken, tableId, authHeaders)
  return unwrapResponse(response).job_id
}

export async function batchDeleteProductOutputs(ids: string[]) {
  const authHeaders = await getAuthHeaders()
  return batchDeleteApi(ids, authHeaders)
}

// ─── Export Actions ───

/** 提交产量记录导出任务（异步），返回 job_id */
export async function submitProductOutputExport(
  data: components['schemas']['ProductOutputExportRequest'],
): Promise<string> {
  const authHeaders = await getAuthHeaders()
  const response = await submitProductOutputExportApi(data, authHeaders)
  return unwrapResponse(response).job_id
}

/** 下载已完成的导出文件（后端代理对象存储产物） */
export async function downloadProductOutputExport(jobId: string) {
  const authHeaders = await getAuthHeaders()
  return downloadProductOutputExportJobApi(jobId, authHeaders)
}

// ─── Annual Review Actions ───

export async function fetchAnnualReview(year: number): Promise<AnnualReviewData> {
  const authHeaders = await getAuthHeaders()
  const result = await fetchAnnualReviewApi(year, authHeaders)
  return unwrapResponse<AnnualReviewData>(result)
}

export async function fetchExportAnnualReview(year: number): Promise<Response> {
  const authHeaders = await getAuthHeaders()
  return fetchExportAnnualReviewApi(year, authHeaders)
}

export async function fetchPreviewImport(formData: FormData) {
  const authHeaders = await getAuthHeaders()
  // 返回 apiFetch 的完整信封，调用点不再各自手写响应类型
  return fetchPreviewImportApi(formData, authHeaders)
}

export async function fetchUndoImport(batchId: string) {
  const authHeaders = await getAuthHeaders()
  const response = await fetchUndoImportApi(batchId, authHeaders)
  revalidatePath('/production/product-output')
  return response
}
