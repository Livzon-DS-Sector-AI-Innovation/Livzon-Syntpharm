/**
 * 质量检验台账：浏览器侧请求。
 *
 * 上传是本模块唯一走客户端直连的场景：Server Action 请求体默认上限 1MB，
 * 结果表动辄几百 KB 到数 MB，必须由浏览器直接提交并显示进度。
 */

import type {
  QcAttentionBatch,
  QcBatchPageData,
  QcImportCommitResult,
  QcImportPreview,
  QcItem,
  QcBatchImportResult,
  QcStandard,
  QcStandardBundlePreview,
  QcProductDeleteImpact,
  QcStandardDeleteImpact,
  QcProductListItem,
  QcStats,
} from '@/types/qc-report'

import { apiGet, apiUpload, getAuthToken, getClientContextHeaders, redirectToLogin } from '@/lib/api/client'

const BASE = '/api/v1/quality/qc-report'

/**
 * 只读请求统一走共享 apiGet：错误体、401 跳转、token 注入都由它处理。
 *
 * 上传不能走这里：apiGet 会强制 GET + `Content-Type: application/json`，
 * 浏览器会直接抛 `Request with GET/HEAD method cannot have body`；
 * 上传且有进度的场景走下方 `streamImport`（XHR + SSE）。
 */
async function qcRequest<T>(path: string, init?: RequestInit): Promise<T> {
  return apiGet<T>(path, init)
}

export async function fetchQcProductsClient(params?: {
  keyword?: string
  category?: string
  top_level?: string
}): Promise<QcProductListItem[]> {
  const search = new URLSearchParams()
  if (params?.keyword) search.set('keyword', params.keyword)
  if (params?.category) search.set('category', params.category)
  if (params?.top_level) search.set('top_level', params.top_level)
  const query = search.toString()
  return qcRequest<QcProductListItem[]>(`${BASE}/products${query ? `?${query}` : ''}`)
}

export async function fetchQcBatchesClient(params: {
  productId: string
  page?: number
  page_size?: number
  batch_no?: string
  level?: string
  standard_id?: string
}): Promise<QcBatchPageData> {
  const search = new URLSearchParams()
  if (params.page) search.set('page', String(params.page))
  if (params.page_size) search.set('page_size', String(params.page_size))
  if (params.batch_no) search.set('batch_no', params.batch_no)
  if (params.level) search.set('level', params.level)
  if (params.standard_id) search.set('standard_id', params.standard_id)
  return qcRequest<QcBatchPageData>(`${BASE}/products/${params.productId}/batches?${search.toString()}`)
}

export async function fetchQcStatsClient(productId: string, standardId?: string): Promise<QcStats> {
  const query = standardId ? `?standard_id=${encodeURIComponent(standardId)}` : ''
  return qcRequest<QcStats>(`${BASE}/products/${productId}/stats${query}`)
}

/**
 * 上传两份文件并读取解析进度（SSE）。
 *
 * 解析结果表要几十秒，后端改成「先回响应头 → 后台解析 → 事件推进度」，
 * 这里用 XHR 增量读取流，把上传字节进度与服务端解析阶段实时交给界面。
 */
export function fetchQcImportPreview(
  standardFile: File,
  resultFile: File,
  options?: { productId?: string; mapping?: Record<string, string> },
  onProgress?: (progress: QcImportProgress) => void,
): Promise<QcImportPreview> {
  const form = new FormData()
  form.append('standard_file', standardFile)
  form.append('result_file', resultFile)
  if (options?.productId) form.append('product_id', options.productId)
  if (options?.mapping && Object.keys(options.mapping).length > 0) {
    form.append('manual_mapping', JSON.stringify(options.mapping))
  }
  return streamImport<QcImportPreview>(`${BASE}/import/preview`, form, onProgress)
}


export interface QcImportProgress {
  stage: 'uploading' | 'parsing' | 'writing'
  /** 0–100，来自上传字节数或服务端真实处理量 */
  percent: number
  /** 服务端给的进度描述，如「已写入 8000 / 46740 条检验值」 */
  message?: string
}

/**
 * 导入 / 预览进度流的服务端事件体。
 *
 * OpenAPI 只描述 HTTP 响应，无法描述 SSE 的事件负载，因此这里必须手写；
 * 唯一与后端契约相关的 `result` 用泛型绑定到生成类型（QcImportPreview /
 * QcImportCommitResult），后端改字段时会在类型检查阶段暴露。
 */
type ImportStreamEvent<T> =
  | { stage: 'parsing' | 'writing'; percent?: number; message?: string }
  | { stage: 'done'; percent?: number; message?: string; result?: T }
  | { stage: 'error'; percent?: number; message?: string }

function buildCommitForm(payload: {
  standardFile: File
  resultFile: File
  name: string
  abbr: string
  category: string
  qualityStandard?: string
  manualMapping?: Record<string, string>
  resolutions?: Record<string, string>
}): FormData {
  const form = new FormData()
  form.append('standard_file', payload.standardFile)
  form.append('result_file', payload.resultFile)
  form.append('name', payload.name)
  form.append('abbr', payload.abbr)
  form.append('category', payload.category)
  if (payload.qualityStandard) form.append('quality_standard', payload.qualityStandard)
  if (payload.manualMapping && Object.keys(payload.manualMapping).length > 0) {
    form.append('manual_mapping', JSON.stringify(payload.manualMapping))
  }
  if (payload.resolutions && Object.keys(payload.resolutions).length > 0) {
    form.append('resolutions', JSON.stringify(payload.resolutions))
  }
  return form
}

/**
 * 上传并读取 SSE 进度流：预览与导入共用的唯一实现。
 *
 * - `upload.onprogress` 拿上传字节进度（映射到 0–5%）
 * - `onprogress` 里按 `\n\n` 切分事件，把服务端百分比透传给界面
 * - `done` 事件取 `result`；`error` 事件转成中文业务错误抛出
 *
 * 为什么必须是 XHR 而不是 fetch：需要读上传字节进度，且要在响应未结束时
 * 增量读取 `responseText`。后端在解析期间会发 `: ping` 注释帧保活，
 * 这里按 `data: ` 前缀过滤，注释帧自然被忽略。
 */
function streamImport<T>(
  path: string,
  form: FormData,
  onProgress?: (progress: QcImportProgress) => void,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const report = (progress: QcImportProgress) => onProgress?.(progress)
    const request = new XMLHttpRequest()
    request.open('POST', path)
    // 与 apiUpload 保持一致：token 注入 + 来源页面上下文头（不设 Content-Type，
    // 交给浏览器为 FormData 生成 boundary）。这两个头只用于鉴权与操作记录展示。
    const authToken = getAuthToken()
    if (authToken) request.setRequestHeader('Authorization', `Bearer ${authToken}`)
    for (const [header, value] of Object.entries(getClientContextHeaders())) {
      request.setRequestHeader(header, value)
    }
    // 结果表解析实测约 50 秒，留足余量
    request.timeout = 300000

    let cursor = 0
    let buffer = ''
    let finalResult: T | null = null
    let failure: string | null = null

    const pump = () => {
      const text = request.responseText ?? ''
      buffer += text.slice(cursor)
      cursor = text.length
      let cut = buffer.indexOf('\n\n')
      while (cut >= 0) {
        const block = buffer.slice(0, cut)
        buffer = buffer.slice(cut + 2)
        for (const line of block.split('\n')) {
          if (!line.startsWith('data: ')) continue
          let event: ImportStreamEvent<T>
          try {
            event = JSON.parse(line.slice(6)) as ImportStreamEvent<T>
          } catch {
            continue
          }
          if (event.stage === 'done') {
            finalResult = event.result ?? null
          } else if (event.stage === 'error') {
            failure = event.message ?? '处理失败'
          } else {
            report({
              stage: event.stage,
              percent: event.percent ?? 0,
              message: event.message,
            })
          }
        }
        cut = buffer.indexOf('\n\n')
      }
    }

    request.upload.onprogress = (event) => {
      if (!event.lengthComputable) return
      report({
        stage: 'uploading',
        percent: Math.min(5, Math.round((event.loaded / event.total) * 5)),
      })
    }
    request.upload.onload = () => report({ stage: 'parsing', percent: 5, message: '文件已上传，正在解析' })
    request.upload.onerror = () => reject(new Error('文件上传中断，请检查网络后重试'))

    request.onprogress = pump

    request.onload = () => {
      pump()
      if (request.status >= 200 && request.status < 300) {
        if (failure) {
          reject(new Error(failure))
          return
        }
        const result = finalResult
        if (result) {
          resolve(result)
          return
        }
        reject(new Error('服务端未返回结果，请刷新后查看'))
        return
      }
      // 会话过期：与 apiUpload 一致，先跳登录页再报错
      if (request.status === 401) {
        redirectToLogin()
        reject(new Error('登录已过期，请重新登录'))
        return
      }
      // 入参错误（文件后缀、JSON 格式）仍是普通 JSON + 4xx
      let message = `处理失败（${request.status}）`
      try {
        const body = JSON.parse(request.responseText) as { message?: string }
        if (body?.message) message = body.message
      } catch {
        // 响应体不是 JSON，保留默认文案
      }
      reject(new Error(message))
    }
    request.onerror = () => reject(new Error('网络异常，处理中断'))
    request.ontimeout = () => reject(new Error('处理超时，请稍后重试'))

    report({ stage: 'uploading', percent: 0 })
    request.send(form)
  })
}

/** 带真实进度的导入：解析与写库进度都由服务端推送。 */
export function fetchQcImportCommit(
  payload: Parameters<typeof buildCommitForm>[0],
  onProgress: (progress: QcImportProgress) => void,
): Promise<QcImportCommitResult> {
  return streamImport<QcImportCommitResult>(`${BASE}/import/commit`, buildCommitForm(payload), onProgress)
}

export function qcExportUrl(
  productId: string,
  params?: { batch_no?: string; level?: string; standard_id?: string },
): string {
  const search = new URLSearchParams()
  if (params?.batch_no) search.set('batch_no', params.batch_no)
  if (params?.level) search.set('level', params.level)
  if (params?.standard_id) search.set('standard_id', params.standard_id)
  const query = search.toString()
  return `${BASE}/products/${productId}/export${query ? `?${query}` : ''}`
}


/** 读该品种全部检验项目与三层标准；传 standardId 时按该标准取限值与 CQA 标记。 */
export async function fetchQcItems(productId: string, standardId?: string): Promise<QcItem[]> {
  const query = standardId ? `?standard_id=${encodeURIComponent(standardId)}` : ''
  return qcRequest<QcItem[]>(`${BASE}/products/${productId}/items${query}`)
}

/** 该品种下的质量标准清单。 */
/** 上传前预检：只解析比对，不落库。 */
export async function previewQcStandard(
  productId: string,
  input: { file: File; code: string },
): Promise<{
  total_items: number
  matched_count: number
  unmatched_items: string[]
  existing_standard_id: string | null
  existing_standard_code: string | null
  pairs: { standard_item: string; ledger_item: string | null; ledger_item_id: string | null }[]
  ledger_items: string[]
}> {
  const form = new FormData()
  form.append('file', input.file)
  form.append('code', input.code)
  return apiUpload(
    `${BASE}/products/${productId}/standards/preview`,
    form,
  )
}

export async function fetchQcStandards(productId: string): Promise<QcStandard[]> {
  return qcRequest<QcStandard[]>(`${BASE}/products/${productId}/standards`)
}




/** 关注批次：删除品种后局部刷新右栏用，避免整页重渲染。 */
export async function fetchQcAttentionBatchesClient(limit = 20): Promise<QcAttentionBatch[]> {
  return qcRequest<QcAttentionBatch[]>(`${BASE}/attention-batches?limit=${limit}`)
}

/** 上传标准表（docx）新建质量标准，返回命中情况。 */
export async function importQcStandard(
  productId: string,
  input: {
    file: File
    code: string
    name: string
    version?: string
    overwrite?: boolean
    manualMappings?: Record<string, string>
  },
): Promise<{ standard: QcStandard; matched_count: number; unmatched_items: string[] }> {
  const form = new FormData()
  form.append('file', input.file)
  form.append('code', input.code)
  form.append('name', input.name)
  if (input.version) form.append('version', input.version)
  if (input.overwrite) form.append('overwrite', 'true')
  if (input.manualMappings && Object.keys(input.manualMappings).length > 0) {
    form.append('manual_mappings', JSON.stringify(input.manualMappings))
  }
  // 必须走 apiUpload：qcRequest 内部是 apiGet，带 FormData 会被「只读接口」守卫拦截
  const raw = await apiUpload<{
    id: string
    product_id: string
    code: string
    name: string
    version: string | null
    is_default: boolean
    sort_order: number
    cqa_item_count: number
    matched_count: number
    unmatched_items: string[]
  }>(`${BASE}/products/${productId}/standards/import`, form)
  return {
    standard: {
      id: raw.id,
      product_id: raw.product_id,
      code: raw.code,
      name: raw.name,
      version: raw.version,
      is_default: raw.is_default,
      sort_order: raw.sort_order,
      cqa_item_count: raw.cqa_item_count,
    },
    matched_count: raw.matched_count,
    unmatched_items: raw.unmatched_items,
  }
}

/** 删除标准前的影响面：限值数、CQA 数、批次、在用品种、能否删除。 */
export async function fetchStandardDeleteImpact(standardId: string): Promise<QcStandardDeleteImpact> {
  return qcRequest<QcStandardDeleteImpact>(`${BASE}/standards/${standardId}/delete-impact`)
}

/** 上传结果表导入批次，落到指定标准下（客户端直连，避开 Server Action 1MB 限制）。 */
export async function importQcBatchesClient(
  productId: string,
  file: File,
  mode: 'append' | 'update' = 'append',
  standardId?: string | null,
): Promise<QcBatchImportResult> {
  const form = new FormData()
  form.append('file', file)
  form.append('mode', mode)
  // 批次按标准隔离：导入必须落到当前标准
  if (standardId) form.append('standard_id', standardId)
  return apiUpload<QcBatchImportResult>(`${BASE}/products/${productId}/batches/import`, form)
}

/** 新增标准前的成套比对：标准表项目 vs 结果表列（不写库）。 */
export async function previewStandardBundle(
  productId: string,
  input: {
    standardFile: File
    resultFile: File
    code: string
    /** 列字母 → 标准表项目名；同一项目可对应多列，后端自动识别方向并聚合 */
    mappings?: Record<string, string>
    ignoredColumns?: string[]
    manualLimits?: Record<string, { legal_text?: string; internal_text?: string; sigma_text?: string }>
    resolutions?: Record<string, string>
  },
): Promise<QcStandardBundlePreview> {
  const form = new FormData()
  form.append('file', input.standardFile)
  form.append('result_file', input.resultFile)
  form.append('code', input.code)
  if (input.mappings && Object.keys(input.mappings).length > 0) {
    form.append('mappings', JSON.stringify(input.mappings))
  }
  if (input.ignoredColumns && input.ignoredColumns.length > 0) {
    form.append('ignored_columns', JSON.stringify(input.ignoredColumns))
  }
  if (input.manualLimits && Object.keys(input.manualLimits).length > 0) {
    form.append('manual_limits', JSON.stringify(input.manualLimits))
  }
  if (input.resolutions && Object.keys(input.resolutions).length > 0) {
    form.append('resolutions', JSON.stringify(input.resolutions))
  }
  return apiUpload<QcStandardBundlePreview>(`${BASE}/products/${productId}/standards/import/preview`, form)
}

/** 成套新增标准：标准表 + 结果表，单事务建标准、项目、限值与批次。 */
export async function importStandardBundle(
  productId: string,
  input: {
    standardFile: File
    resultFile: File
    code: string
    name: string
    version?: string
    overwrite?: boolean
    mode?: 'append' | 'update'
    /** 列字母 → 标准表项目名；同一项目可对应多列，后端自动识别方向并聚合 */
    mappings?: Record<string, string>
    ignoredColumns?: string[]
    manualLimits?: Record<string, { legal_text?: string; internal_text?: string; sigma_text?: string }>
    resolutions?: Record<string, string>
  },
): Promise<{ standard: QcStandard; matched_count: number }> {
  const form = new FormData()
  form.append('file', input.standardFile)
  form.append('result_file', input.resultFile)
  form.append('code', input.code)
  form.append('name', input.name)
  if (input.version) form.append('version', input.version)
  if (input.overwrite) form.append('overwrite', 'true')
  form.append('mode', input.mode ?? 'append')
  if (input.mappings && Object.keys(input.mappings).length > 0) {
    form.append('mappings', JSON.stringify(input.mappings))
  }
  if (input.ignoredColumns && input.ignoredColumns.length > 0) {
    form.append('ignored_columns', JSON.stringify(input.ignoredColumns))
  }
  if (input.manualLimits && Object.keys(input.manualLimits).length > 0) {
    form.append('manual_limits', JSON.stringify(input.manualLimits))
  }
  if (input.resolutions && Object.keys(input.resolutions).length > 0) {
    form.append('resolutions', JSON.stringify(input.resolutions))
  }
  const raw = await apiUpload<{
    id: string
    product_id: string
    code: string
    name: string
    version: string | null
    is_default: boolean
    sort_order: number
    cqa_item_count: number
    matched_count: number
  }>(`${BASE}/products/${productId}/standards/import/bundle`, form)
  return {
    standard: {
      id: raw.id,
      product_id: raw.product_id,
      code: raw.code,
      name: raw.name,
      version: raw.version,
      is_default: raw.is_default,
      sort_order: raw.sort_order,
      cqa_item_count: raw.cqa_item_count,
    },
    matched_count: raw.matched_count,
  }
}

/** 删除品种前的影响面：标准、批次、CQA 项与已绑定的 CPV 品种。 */
export async function fetchProductDeleteImpact(productId: string): Promise<QcProductDeleteImpact> {
  return qcRequest<QcProductDeleteImpact>(`${BASE}/products/${productId}/delete-impact`)
}
