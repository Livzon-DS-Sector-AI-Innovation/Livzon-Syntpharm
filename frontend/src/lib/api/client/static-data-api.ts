// Writes do not belong in this file. `frontend/AGENTS.md`「目录结构」defines `lib/api/client/` as
// 浏览器只读 API（GET/list/search/detail）and「写操作必须用 Server Actions」requires writes to go through a
// Server Action — so this file keeps reads only. The writes of the same names live in
// `@/actions/static-data`.
//
// The contract types moved with them: `frontend/AGENTS.md`「类型系统」requires API types to come from
// `@/types/generated/schema`, and the hand-written request interfaces in
// `@/types/static-data` were only ever used by the writers removed here.
/**
 * 业务静态数据模块 — 客户端直连 API 客户端
 * 列表查询走客户端 fetchApi，避免 Server Action 在 Next.js 服务端的网络隔离问题
 * 新建/编辑/删除/上传等写操作通过 Server Action（需要 auth context）
 */

import {
  submitChromColumnBatchImport,
  submitHplcReferenceBatchImport,
} from '@/actions/static-data'
import {
  apiGet,
  fetchApi,
  getAuthToken,
  getClientContextHeaders,
  redirectToLogin,
} from '@/lib/api/client'
import { saveBlob } from '@/lib/utils/download'
import type { components, operations } from '@/types/generated/schema'
import type { PageParams } from '@/types/static-data'

const API_BASE = '/api/v1'
const PREFIX = '/quality/static-data'

type StorageConditionListQuery = NonNullable<
  operations['get_api_v1_quality_static_data_storage_condition_get']['parameters']['query']
>
type ChromColumnListQuery = NonNullable<
  operations['get_api_v1_quality_static_data_chrom_column_get']['parameters']['query']
>
type MediumListQuery = NonNullable<
  operations['get_api_v1_quality_static_data_medium_get']['parameters']['query']
>
type StandardListQuery = NonNullable<
  operations['get_api_v1_quality_static_data_standard_get']['parameters']['query']
>
type HplcReferenceListQuery = NonNullable<
  operations['get_api_v1_quality_static_data_hplc_reference_get']['parameters']['query']
>

function buildQuery(params: Record<string, unknown>): string {
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') {
      qs.set(k, String(v))
    }
  }
  return qs.toString()
}

// ========== 贮存条件 ==========
export async function listStorageCondition(params: StorageConditionListQuery) {
  return fetchApi<components['schemas']['StorageConditionListApiResponse']>(
    `${API_BASE}${PREFIX}/storage-condition?${buildQuery(params as Record<string, unknown>)}`,
  )
}

export async function getStorageCondition(id: string | number) {
  return fetchApi<components['schemas']['StorageConditionApiResponse']>(
    `${API_BASE}${PREFIX}/storage-condition/${id}`,
  )
}

// ========== 计量单位 ==========
export async function listUnit(params: PageParams) {
  return fetchApi(`${API_BASE}${PREFIX}/unit?${buildQuery(params)}`)
}

// ========== 检验项目 ==========
export async function listTestItem(params: PageParams) {
  return fetchApi(`${API_BASE}${PREFIX}/test-item?${buildQuery(params)}`)
}

// ========== 检测设备 ==========
export async function listEquipment(params: PageParams) {
  return fetchApi(`${API_BASE}${PREFIX}/equipment?${buildQuery(params)}`)
}

// ========== 色谱柱 ==========
export async function listChromColumn(params: ChromColumnListQuery) {
  return fetchApi<components['schemas']['ChromColumnListApiResponse']>(
    `${API_BASE}${PREFIX}/chrom-column?${buildQuery(params as Record<string, unknown>)}`,
  )
}

async function downloadTemplateFile(path: string, filename: string): Promise<void> {
  const authToken = getAuthToken()
  const res = await fetch(`${API_BASE}${PREFIX}${path}`, {
    credentials: 'include',
    headers: {
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      ...getClientContextHeaders(),
    },
  })
  if (res.status === 401) {
    redirectToLogin()
    throw new Error('登录状态已过期，请重新登录')
  }
  if (!res.ok) throw new Error(`下载模板失败 (HTTP ${res.status})`)
  saveBlob(await res.blob(), filename)
}

export async function downloadChromColumnTemplate() {
  return downloadTemplateFile('/chrom-column/template', '色谱柱导入模板.xlsx')
}

// Derived from the generated contract rather than hand-written (`frontend/AGENTS.md`「类型系统」).
export type ImportJobHandle = components['schemas']['BatchImportJobData']

/** The counts the import writes, bound to the generated BatchImportJobResult contract. */
export type ImportJobResult = components['schemas']['BatchImportJobResult']

/** Poll a job until it leaves `running`, then return its result. */
async function waitForImportJob(jobId: string, timeoutMs = 300_000): Promise<ImportJobResult> {
  const started = Date.now()

  for (;;) {
    const data = await apiGet<ImportJobHandle>(`${API_BASE}${PREFIX}/jobs/${jobId}`)
    if (data.status === 'done') return (data.result as ImportJobResult | null) ?? { success: 0, failed: 0 }
    if (data.status === 'failed') throw new Error(data.error || '导入失败')

    if (Date.now() - started > timeoutMs) {
      throw new Error('导入超时，请稍后在列表中确认结果')
    }
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
}

export async function batchImportChromColumn(file: File): Promise<ImportJobResult> {
  const formData = new FormData()
  formData.append('file', file)
  const handle = await submitChromColumnBatchImport(formData)
  return waitForImportJob(handle.job_id)
}

export async function getHplcReferenceUsageHistory(id: string | number, page = 1, page_size = 20) {
  const qs = new URLSearchParams()
  qs.set('page', String(page))
  qs.set('page_size', String(page_size))
  return fetchApi<components['schemas']['HplcReferenceUsageListApiResponse']>(
    `${API_BASE}${PREFIX}/hplc-reference/${id}/usage-history?${qs}`,
  )
}

export async function getHplcReferencesNeedRecal() {
  return fetchApi<components['schemas']['HplcReferenceListApiResponse']>(
    `${API_BASE}${PREFIX}/hplc-reference/need-recal`,
  )
}

// ========== 统计 ==========
// The response shapes come from the generated contract (`frontend/AGENTS.md`「类型系统」).
type StandardStats = components['schemas']['StandardStatsData']
type MediumStats = components['schemas']['MediumStatsData']

/** Counts the standards page renders. One request — see #103. */
export async function getStandardStats(): Promise<StandardStats> {
  return apiGet<StandardStats>(`${API_BASE}${PREFIX}/standard/stats`)
}

/** Counts the mediums page renders, filtered by type when one is chosen. */
export async function getMediumStats(mediumType?: string): Promise<MediumStats> {
  const qs = mediumType ? `?medium_type=${encodeURIComponent(mediumType)}` : ''
  return apiGet<MediumStats>(`${API_BASE}${PREFIX}/medium/stats${qs}`)
}

// ========== 培养基 ==========
export async function listMedium(params: MediumListQuery) {
  return fetchApi<components['schemas']['MediumListApiResponse']>(
    `${API_BASE}${PREFIX}/medium?${buildQuery(params as Record<string, unknown>)}`,
  )
}

export async function getMedium(id: string | number) {
  return fetchApi<components['schemas']['MediumApiResponse']>(
    `${API_BASE}${PREFIX}/medium/${id}`,
  )
}

// ========== 标准品 ==========
export async function listStandard(params: StandardListQuery) {
  return fetchApi<components['schemas']['StandardListApiResponse']>(
    `${API_BASE}${PREFIX}/standard?${buildQuery(params as Record<string, unknown>)}`,
  )
}

export async function getStandard(id: string | number) {
  return fetchApi<components['schemas']['StandardApiResponse']>(
    `${API_BASE}${PREFIX}/standard/${id}`,
  )
}

// ========== 试剂 ==========
export async function listReagent(params: PageParams) {
  return fetchApi(`${API_BASE}${PREFIX}/reagent?${buildQuery(params)}`)
}

// ========== 标准物质 ==========
export async function listStandardMaterial(params: PageParams) {
  return fetchApi(`${API_BASE}${PREFIX}/standard-material?${buildQuery(params)}`)
}

// ========== 物料质量标准 ==========
export async function listMaterialStandard(params: PageParams) {
  return fetchApi(`${API_BASE}${PREFIX}/material-standard?${buildQuery(params)}`)
}

// ========== 产品质量标准 ==========
export async function listProductStandard(params: PageParams) {
  return fetchApi(`${API_BASE}${PREFIX}/product-standard?${buildQuery(params)}`)
}

// ========== 液相色谱对照品 ==========
export async function listHplcReference(params: HplcReferenceListQuery) {
  return fetchApi<components['schemas']['HplcReferenceListApiResponse']>(
    `${API_BASE}${PREFIX}/hplc-reference?${buildQuery(params as Record<string, unknown>)}`,
  )
}

// ========== 液相色谱对照品 - 模板下载 ==========
export async function downloadHplcReferenceTemplate() {
  return downloadTemplateFile('/hplc-reference/template', 'hplc_reference_template.xlsx')
}

// ========== 液相色谱对照品 - 批量导入 ==========
export async function batchImportHplcReference(file: File): Promise<ImportJobResult> {
  const formData = new FormData()
  formData.append('file', file)
  const handle = await submitHplcReferenceBatchImport(formData)
  return waitForImportJob(handle.job_id)
}