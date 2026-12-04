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
  QcProductListItem,
  QcStats,
} from '@/types/qc-report'

import { apiGet, apiUpload } from '@/lib/api/client'

const BASE = '/api/v1/quality/qc-report'

/**
 * 只读请求统一走共享 apiGet：错误体、401 跳转、token 注入都由它处理。
 *
 * 上传不能走这里：apiGet 会强制 GET + `Content-Type: application/json`，
 * 浏览器会直接抛 `Request with GET/HEAD method cannot have body`。
 * 上传请使用 `apiUpload`（见下方 postFiles）。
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
}): Promise<QcBatchPageData> {
  const search = new URLSearchParams()
  if (params.page) search.set('page', String(params.page))
  if (params.page_size) search.set('page_size', String(params.page_size))
  if (params.batch_no) search.set('batch_no', params.batch_no)
  if (params.level) search.set('level', params.level)
  return qcRequest<QcBatchPageData>(`${BASE}/products/${params.productId}/batches?${search.toString()}`)
}

export async function fetchQcStatsClient(productId: string): Promise<QcStats> {
  return qcRequest<QcStats>(`${BASE}/products/${productId}/stats`)
}

async function postFiles(
  path: string,
  standardFile: File,
  resultFile: File,
  extra: Record<string, string>,
): Promise<QcImportPreview | QcImportCommitResult> {
  const form = new FormData()
  form.append('standard_file', standardFile)
  form.append('result_file', resultFile)
  Object.entries(extra).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') form.append(key, value)
  })
  // 必须走 apiUpload：它用真实的 POST multipart/form-data 发送，
  // 并让浏览器自动生成 boundary。曾经复用 qcRequest → apiGet，
  // 请求在发出前就因「GET 不能携带 body」被浏览器拒绝，前端统一包装成网络错误。
  return apiUpload<QcImportPreview | QcImportCommitResult>(path, form)
}

export async function previewQcImport(
  standardFile: File,
  resultFile: File,
  productId?: string,
  mapping?: Record<string, string>,
): Promise<QcImportPreview> {
  const extra: Record<string, string> = {}
  if (productId) extra.product_id = productId
  if (mapping && Object.keys(mapping).length > 0) {
    extra.manual_mapping = JSON.stringify(mapping)
  }
  return (await postFiles(`${BASE}/import/preview`, standardFile, resultFile, extra)) as QcImportPreview
}


export interface QcImportProgress {
  stage: 'uploading' | 'parsing' | 'writing'
  /** 0–100，来自上传字节数或服务端真实处理量 */
  percent: number
  /** 服务端给的进度描述，如「已写入 8000 / 46740 条检验值」 */
  message?: string
}

/**
 * 导入进度流的服务端事件体。
 *
 * OpenAPI 只描述 HTTP 响应，无法描述 SSE 的事件负载，因此这里必须手写；
 * 唯一与后端契约相关的 `result` 直接复用生成类型 QcImportCommitResult，
 * 后端改字段时会在类型检查阶段暴露。
 */
type ServerProgressEvent =
  | { stage: 'parsing' | 'writing'; percent?: number; message?: string }
  | { stage: 'done'; percent?: number; message?: string; result?: QcImportCommitResult }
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
 * 带真实进度的导入。
 *
 * 后端以 text/event-stream 边写库边推进度，这里用 XMLHttpRequest 增量读取：
 * - upload.onprogress 拿上传字节进度（映射到 0–5%）
 * - onprogress 里按 `\n\n` 切分事件，把服务端的真实百分比透传给界面
 */
export function commitQcImportWithProgress(
  payload: Parameters<typeof buildCommitForm>[0],
  onProgress: (progress: QcImportProgress) => void,
): Promise<QcImportCommitResult> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest()
    request.open('POST', `${BASE}/import/commit`)
    request.timeout = 300000

    let cursor = 0
    let buffer = ''
    let finalResult: QcImportCommitResult | null = null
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
          let event: ServerProgressEvent
          try {
            event = JSON.parse(line.slice(6)) as ServerProgressEvent
          } catch {
            continue
          }
          if (event.stage === 'done') {
            finalResult = event.result ?? null
          } else if (event.stage === 'error') {
            failure = event.message ?? '导入失败'
          } else {
            onProgress({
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
      onProgress({
        stage: 'uploading',
        percent: Math.min(5, Math.round((event.loaded / event.total) * 5)),
      })
    }
    request.upload.onload = () =>
      onProgress({ stage: 'parsing', percent: 5, message: '正在解析两份文件' })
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
        reject(new Error('导入未返回结果，请刷新后查看'))
        return
      }
      // 409 / 400 仍是普通 JSON
      let message = `导入失败（${request.status}）`
      try {
        const body = JSON.parse(request.responseText) as { message?: string }
        if (body?.message) message = body.message
      } catch {
        // 响应体不是 JSON，保留默认文案
      }
      reject(new Error(message))
    }
    request.onerror = () => reject(new Error('网络异常，导入中断'))
    request.ontimeout = () => reject(new Error('导入超时，请稍后重试'))

    onProgress({ stage: 'uploading', percent: 0 })
    request.send(buildCommitForm(payload))
  })
}

export function qcExportUrl(productId: string, params?: { batch_no?: string; level?: string }): string {
  const search = new URLSearchParams()
  if (params?.batch_no) search.set('batch_no', params.batch_no)
  if (params?.level) search.set('level', params.level)
  const query = search.toString()
  return `${BASE}/products/${productId}/export${query ? `?${query}` : ''}`
}


/** 读该品种全部检验项目与三层标准。 */
export async function fetchQcItems(productId: string): Promise<QcItem[]> {
  return qcRequest<QcItem[]>(`${BASE}/products/${productId}/items`)
}




/** 关注批次：删除品种后局部刷新右栏用，避免整页重渲染。 */
export async function fetchQcAttentionBatchesClient(limit = 20): Promise<QcAttentionBatch[]> {
  return qcRequest<QcAttentionBatch[]>(`${BASE}/attention-batches?limit=${limit}`)
}
