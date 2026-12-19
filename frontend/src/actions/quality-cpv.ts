'use server'

import { revalidatePath } from 'next/cache'
import type {
  CqaGroupRulePayload,
  CreateCpvProductPayload,
  UpdateCpvProductInput,
  CreateCpvParameterInput,
  CpvProduct,
  CpvParameter,
  CpvImportPreview,
  CpvImportTask,
} from '@/types/quality-cpv'
import {
  createCpvProduct as createCpvProductApi,
  updateCpvProduct as updateCpvProductApi,
  attachCpvStandard as attachCpvStandardApi,
  deleteCpvProduct as deleteCpvProductApi,
  fetchCqaGroupRules as fetchCqaGroupRulesApi,
  createCqaGroupRule as createCqaGroupRuleApi,
  updateCqaGroupRule as updateCqaGroupRuleApi,
  deleteCqaGroupRule as deleteCqaGroupRuleApi,
  createCpvParameter as createCpvParameterApi,
  updateCpvParameter as updateCpvParameterApi,
  deleteCpvParameter as deleteCpvParameterApi,
  previewCpvImport as previewCpvImportApi,
  confirmCpvImport as confirmCpvImportApi,
  fetchCpvProducts as fetchCpvProductsApi,
  fetchCpvProduct as fetchCpvProductApi,
  fetchCpvOverview as fetchCpvOverviewApi,
  fetchCpvParameters as fetchCpvParametersApi,
  searchQcProductsServer as searchQcProductsApi,
  fetchQcProductItems as fetchQcProductItemsApi,
  fetchQcStandards as fetchQcStandardsApi,
  fetchCqaChips as fetchCqaChipsApi,
  fetchCqaAnalysis as fetchCqaAnalysisApi,
  fetchCqaAiAnalysisJob as fetchCqaAiAnalysisJobApi,
  generateCqaAiAnalysis as generateCqaAiAnalysisApi,
  fetchCpvWide as fetchCpvWideApi,
} from '@/lib/api/server/quality-cpv'

export async function createCpvProduct(data: CreateCpvProductPayload): Promise<CpvProduct> {
  const result = await createCpvProductApi(data)
  revalidatePath('/quality/cpv', 'layout')
  return result
}

export async function updateCpvProduct(productId: string, data: UpdateCpvProductInput): Promise<CpvProduct> {
  const result = await updateCpvProductApi(productId, data)
  revalidatePath('/quality/cpv')
  return result
}

export async function deleteCpvProduct(productId: string): Promise<void> {
  await deleteCpvProductApi(productId)
  revalidatePath('/quality/cpv')
}

export async function createCpvParameter(productId: string, data: CreateCpvParameterInput): Promise<CpvParameter> {
  const result = await createCpvParameterApi(productId, data)
  // 参数变化影响详情页与 CPP/CQA 子页，按 layout 失效整棵子树
  revalidatePath('/quality/cpv', 'layout')
  return result
}

export async function updateCpvParameter(parameterId: string, data: Partial<CreateCpvParameterInput>): Promise<CpvParameter> {
  const result = await updateCpvParameterApi(parameterId, data)
  revalidatePath('/quality/cpv', 'layout')
  return result
}

export async function deleteCpvParameter(parameterId: string): Promise<void> {
  await deleteCpvParameterApi(parameterId)
  revalidatePath('/quality/cpv', 'layout')
}

export async function previewCpvImport(
  file: File,
  productId: string,
  dataType: 'CPP' | 'CQA',
  importMode: string
): Promise<CpvImportPreview> {
  const formData = new FormData()
  formData.append('file', file)
  return previewCpvImportApi(formData, productId, dataType, importMode)
}

export async function confirmCpvImport(
  file: File,
  productId: string,
  dataType: 'CPP' | 'CQA',
  importMode: string,
  fileName: string,
  skipErrors: boolean,
  columnsJson?: string
): Promise<CpvImportTask> {
  const formData = new FormData()
  formData.append('file', file)
  const result = await confirmCpvImportApi(
    formData,
    productId,
    dataType,
    importMode,
    fileName,
    skipErrors,
    columnsJson
  )
  revalidatePath('/quality/cpv', 'layout')
  return result
}

export async function searchQcProductsServer(keyword?: string) {
  return searchQcProductsApi(keyword)
}

export async function fetchQcProductItemsServer(qcProductId: string, standardId?: string | null) {
  return fetchQcProductItemsApi(qcProductId, standardId)
}

export async function fetchCqaGroupRulesServer() {
  return fetchCqaGroupRulesApi()
}

export async function createCqaGroupRuleServer(data: CqaGroupRulePayload) {
  const result = await createCqaGroupRuleApi(data)
  revalidatePath('/quality/cpv', 'layout')
  return result
}

export async function updateCqaGroupRuleServer(id: string, data: Partial<CqaGroupRulePayload>) {
  const result = await updateCqaGroupRuleApi(id, data)
  revalidatePath('/quality/cpv', 'layout')
  return result
}

export async function deleteCqaGroupRuleServer(id: string) {
  const result = await deleteCqaGroupRuleApi(id)
  revalidatePath('/quality/cpv', 'layout')
  return result
}

export async function fetchCpvWideServer(productId: string, dataType: 'CPP' | 'CQA') {
  return fetchCpvWideApi(productId, dataType)
}

export async function fetchCqaChipsServer(productId: string, standardId?: string | null) {
  return fetchCqaChipsApi(productId, standardId)
}

export async function fetchCqaAnalysisServer(
  productId: string,
  params: Parameters<typeof fetchCqaAnalysisApi>[1]
) {
  return fetchCqaAnalysisApi(productId, params)
}

export async function generateCqaAiAnalysisServer(
  productId: string,
  params: Parameters<typeof generateCqaAiAnalysisApi>[1]
) {
  return generateCqaAiAnalysisApi(productId, params)
}

export async function fetchCqaAiAnalysisJobServer(productId: string, jobId: string) {
  return fetchCqaAiAnalysisJobApi(productId, jobId)
}

export async function fetchCpvProductsServer(params?: { page?: number; page_size?: number }) {
  return fetchCpvProductsApi(params)
}

export async function fetchCpvProductServer(productId: string) {
  return fetchCpvProductApi(productId)
}

export async function fetchCpvOverviewServer(productId: string) {
  return fetchCpvOverviewApi(productId)
}

export async function fetchCpvParametersServer(productId: string, type: 'CPP' | 'CQA') {
  return fetchCpvParametersApi(productId, type)
}
export async function attachCpvStandardServer(
  productId: string,
  data: { standard_id: string; cqa_item_ids?: string[]; qc_product_id?: string },
) {
  const result = await attachCpvStandardApi(productId, data)
  revalidatePath('/quality/cpv', 'layout')
  return result
}

export async function fetchQcStandardsServer(qcProductId: string) {
  return fetchQcStandardsApi(qcProductId)
}
