import { apiFetchData, apiFetchPaginated, getApiBaseUrl } from '@/lib/api/server/base'
import type {
  CqaGroupRule,
  CqaGroupRulePayload,
  CreateCpvParameterInput,
  CreateCpvProductPayload,
  CpvBatch,
  CpvBatchListResponse,
  CpvBatchWide,
  CpvCqaAiAnalysis,
  CpvCqaAnalysis,
  CpvCqaChipsData,
  CpvImportPreview,
  CpvImportTask,
  CpvOverview,
  CpvParameter,
  CpvProduct,
  CpvProductListResponse,
  CpvProductWithStats,
  CpvQcProductCandidate,
  QcProductItemOption,
  UpdateCpvProductInput,
} from '@/types/quality-cpv'

export async function createCpvProduct(data: CreateCpvProductPayload): Promise<CpvProduct> {
  return apiFetchData<CpvProduct>(`${getApiBaseUrl()}/api/v1/quality/cpv/products`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateCpvProduct(productId: string, data: UpdateCpvProductInput): Promise<CpvProduct> {
  return apiFetchData<CpvProduct>(`${getApiBaseUrl()}/api/v1/quality/cpv/products/${productId}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function fetchCpvOverview(productId: string): Promise<CpvOverview> {
  return apiFetchData<CpvOverview>(`${getApiBaseUrl()}/api/v1/quality/cpv/products/${productId}/overview`)
}

export async function fetchCqaGroupRules(): Promise<CqaGroupRule[]> {
  return apiFetchData<CqaGroupRule[]>(`${getApiBaseUrl()}/api/v1/quality/qc-report/cqa-group-rules`)
}

export async function createCqaGroupRule(data: CqaGroupRulePayload): Promise<CqaGroupRule> {
  return apiFetchData<CqaGroupRule>(`${getApiBaseUrl()}/api/v1/quality/qc-report/cqa-group-rules`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateCqaGroupRule(id: string, data: Partial<CqaGroupRulePayload>): Promise<CqaGroupRule> {
  return apiFetchData<CqaGroupRule>(`${getApiBaseUrl()}/api/v1/quality/qc-report/cqa-group-rules/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteCqaGroupRule(id: string): Promise<CqaGroupRule> {
  return apiFetchData<CqaGroupRule>(`${getApiBaseUrl()}/api/v1/quality/qc-report/cqa-group-rules/${id}`, {
    method: 'DELETE',
  })
}

export async function deleteCpvProduct(productId: string): Promise<void> {
  await apiFetchData<null>(`${getApiBaseUrl()}/api/v1/quality/cpv/products/${productId}`, {
    method: 'DELETE',
  })
}

export async function createCpvParameter(
  productId: string,
  data: CreateCpvParameterInput,
): Promise<CpvParameter> {
  return apiFetchData<CpvParameter>(`${getApiBaseUrl()}/api/v1/quality/cpv/products/${productId}/parameters`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateCpvParameter(
  parameterId: string,
  data: Partial<CreateCpvParameterInput>,
): Promise<CpvParameter> {
  return apiFetchData<CpvParameter>(`${getApiBaseUrl()}/api/v1/quality/cpv/parameters/${parameterId}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteCpvParameter(parameterId: string): Promise<void> {
  await apiFetchData<null>(`${getApiBaseUrl()}/api/v1/quality/cpv/parameters/${parameterId}`, {
    method: 'DELETE',
  })
}

export async function previewCpvImport(
  formData: FormData,
  productId: string,
  dataType: 'CPP' | 'CQA',
  importMode: string,
): Promise<CpvImportPreview> {
  const query = new URLSearchParams({ product_id: productId, data_type: dataType, import_mode: importMode })
  return apiFetchData<CpvImportPreview>(
    `${getApiBaseUrl()}/api/v1/quality/cpv/import/preview?${query.toString()}`,
    {
      method: 'POST',
      body: formData,
    },
  )
}

export async function confirmCpvImport(
  formData: FormData,
  productId: string,
  dataType: 'CPP' | 'CQA',
  importMode: string,
  fileName: string,
  skipErrors: boolean,
  columnsJson?: string,
): Promise<CpvImportTask> {
  // 后端这些字段声明为 Form(...)，必须与文件一起放在 multipart body 中，不能拼 query
  formData.append('product_id', productId)
  formData.append('data_type', dataType)
  formData.append('import_mode', importMode)
  formData.append('file_name', fileName)
  formData.append('skip_errors', String(skipErrors))
  if (columnsJson) {
    formData.append('columns_json', columnsJson)
  }

  return apiFetchData<CpvImportTask>(`${getApiBaseUrl()}/api/v1/quality/cpv/import/confirm`, {
    method: 'POST',
    body: formData,
  })
}

export async function fetchCpvProducts(params?: {
  page?: number
  page_size?: number
}): Promise<CpvProductListResponse> {
  const searchParams = new URLSearchParams()
  if (params?.page) searchParams.set('page', params.page.toString())
  if (params?.page_size) searchParams.set('page_size', params.page_size.toString())
  const query = searchParams.toString()
  const url = `${getApiBaseUrl()}/api/v1/quality/cpv/products${query ? `?${query}` : ''}`

  return apiFetchPaginated<CpvProductWithStats>(url)
}

export async function fetchCpvProduct(productId: string): Promise<CpvProduct> {
  return apiFetchData<CpvProduct>(`${getApiBaseUrl()}/api/v1/quality/cpv/products/${productId}`)
}

export async function fetchCpvParameters(productId: string, type: 'CPP' | 'CQA'): Promise<CpvParameter[]> {
  return apiFetchData<CpvParameter[]>(
    `${getApiBaseUrl()}/api/v1/quality/cpv/products/${productId}/parameters?type=${type}`,
  )
}

export async function fetchCpvBatches(
  productId: string,
  params?: { data_type?: 'CPP' | 'CQA'; page?: number; page_size?: number },
): Promise<CpvBatchListResponse> {
  const searchParams = new URLSearchParams()
  if (params?.data_type) searchParams.set('data_type', params.data_type)
  if (params?.page) searchParams.set('page', String(params.page))
  if (params?.page_size) searchParams.set('page_size', String(params.page_size))
  const query = searchParams.toString()

  return apiFetchPaginated<CpvBatch>(
    `${getApiBaseUrl()}/api/v1/quality/cpv/products/${productId}/batches${query ? `?${query}` : ''}`,
  )
}

export async function fetchCpvWide(
  productId: string,
  dataType: 'CPP' | 'CQA',
  pageSize = 2000,
): Promise<{ items: CpvBatchWide[]; total: number }> {
  const query = `?page=1&page_size=${pageSize}`
  return apiFetchPaginated<CpvBatchWide>(
    `${getApiBaseUrl()}/api/v1/quality/cpv/products/${productId}/${dataType.toLowerCase()}${query}`,
  )
}

export async function searchQcProductsServer(keyword?: string): Promise<CpvQcProductCandidate[]> {
  const query = keyword ? `?keyword=${encodeURIComponent(keyword)}` : ''
  return apiFetchData<CpvQcProductCandidate[]>(
    `${getApiBaseUrl()}/api/v1/quality/cpv/qc-products${query}`,
  )
}

export async function fetchQcProductItems(
  qcProductId: string,
  standardId?: string | null,
): Promise<QcProductItemOption[]> {
  // 质量检验模块挂在 /quality/qc-report 前缀下（见 backend/app/api/router.py）
  // 传 standardId 时按该标准取限值与 CQA 标记，实现标准级隔离
  const query = standardId ? `?standard_id=${encodeURIComponent(standardId)}` : ''
  return apiFetchData<QcProductItemOption[]>(
    `${getApiBaseUrl()}/api/v1/quality/qc-report/products/${qcProductId}/items${query}`,
  )
}

export async function fetchCqaChips(
  productId: string,
  standardId?: string | null,
): Promise<CpvCqaChipsData> {
  const query = standardId ? `?standard_id=${standardId}` : ''
  return apiFetchData<CpvCqaChipsData>(
    `${getApiBaseUrl()}/api/v1/quality/cpv/products/${productId}/cqa/chips${query}`,
  )
}

export async function fetchCqaAnalysis(
  productId: string,
  params: {
    cqa_name: string
    standard_id?: string | null
    item_id?: string | null
    batch_from?: string
    batch_to?: string
    date_from?: string
    date_to?: string
  },
): Promise<CpvCqaAnalysis> {
  const searchParams = new URLSearchParams({ cqa_name: params.cqa_name })
  if (params.standard_id) searchParams.set('standard_id', params.standard_id)
  if (params.item_id) searchParams.set('item_id', params.item_id)
  if (params.batch_from) searchParams.set('batch_from', params.batch_from)
  if (params.batch_to) searchParams.set('batch_to', params.batch_to)
  if (params.date_from) searchParams.set('date_from', params.date_from)
  if (params.date_to) searchParams.set('date_to', params.date_to)

  return apiFetchData<CpvCqaAnalysis>(
    `${getApiBaseUrl()}/api/v1/quality/cpv/products/${productId}/cqa/analysis?${searchParams.toString()}`,
  )
}

export interface CqaAiJobState {
  status: 'running' | 'done' | 'failed'
  result: CpvCqaAiAnalysis | null
  error: string | null
}

/**
 * 提交 CQA AI 分析任务，立刻返回 job_id（大模型调用最长 60 秒，不能占住 HTTP 请求）。
 * 结果通过 fetchCqaAiAnalysisJob 轮询获取。
 */
export async function generateCqaAiAnalysis(
  productId: string,
  params: {
    cqa_name: string
    standard_id?: string | null
    item_id?: string | null
    batch_from?: string
    batch_to?: string
    date_from?: string
    date_to?: string
  },
): Promise<{ job_id: string }> {
  const searchParams = new URLSearchParams({ cqa_name: params.cqa_name })
  if (params.standard_id) searchParams.set('standard_id', params.standard_id)
  if (params.item_id) searchParams.set('item_id', params.item_id)
  if (params.batch_from) searchParams.set('batch_from', params.batch_from)
  if (params.batch_to) searchParams.set('batch_to', params.batch_to)
  if (params.date_from) searchParams.set('date_from', params.date_from)
  if (params.date_to) searchParams.set('date_to', params.date_to)

  return apiFetchData<{ job_id: string }>(
    `${getApiBaseUrl()}/api/v1/quality/cpv/products/${productId}/cqa/ai-analysis?${searchParams.toString()}`,
    { method: 'POST' },
  )
}

/** 查询 CQA AI 分析任务状态（供前端轮询）。 */
export async function fetchCqaAiAnalysisJob(
  productId: string,
  jobId: string,
): Promise<CqaAiJobState> {
  return apiFetchData<CqaAiJobState>(
    `${getApiBaseUrl()}/api/v1/quality/cpv/products/${productId}/cqa/ai-analysis/jobs/${jobId}`,
  )
}

/** 给已有 CPV 品种追加一个质量标准，可一并配置该标准的 CQA 项目。 */
export async function attachCpvStandard(
  productId: string,
  data: { standard_id: string; cqa_item_ids?: string[] },
): Promise<CpvProduct> {
  return apiFetchData<CpvProduct>(
    `${getApiBaseUrl()}/api/v1/quality/cpv/products/${productId}/standards`,
    { method: 'POST', body: JSON.stringify(data) },
  )
}

/** 取质量检验品种下的标准列表（供「关联标准」选择）。 */
export async function fetchQcStandards(
  qcProductId: string,
): Promise<{ id: string; code: string; name: string; is_default: boolean }[]> {
  return apiFetchData<{ id: string; code: string; name: string; is_default: boolean }[]>(
    `${getApiBaseUrl()}/api/v1/quality/qc-report/products/${qcProductId}/standards`,
  )
}
