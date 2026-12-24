import { apiFetch, apiFetchRaw, getApiBaseUrl } from '@/lib/api/server/base'
import type { components } from '@/types/generated/schema'

const PREFIX = '/quality/static-data'

async function uploadFetch<T = unknown>(url: string, formData: FormData): Promise<T> {
  return apiFetch<T>(url, {
    method: 'POST',
    body: formData,
  })
}

async function blobFetch(url: string): Promise<Blob> {
  const response = await apiFetchRaw(url)
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.blob()
}

export async function batchImportChromColumn(
  formData: FormData,
): Promise<components['schemas']['BatchImportJobApiResponse']> {
  return uploadFetch<components['schemas']['BatchImportJobApiResponse']>(
    `${getApiBaseUrl()}/api/v1${PREFIX}/chrom-column/batch-import`,
    formData,
  )
}

export async function batchImportHplcReference(
  formData: FormData,
): Promise<components['schemas']['BatchImportJobApiResponse']> {
  return uploadFetch<components['schemas']['BatchImportJobApiResponse']>(
    `${getApiBaseUrl()}/api/v1${PREFIX}/hplc-reference/batch-import`,
    formData,
  )
}

// ===== 字典接口 =====

export async function getDictEquipmentCategory() {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/dict/equipment-category`)
}

export async function getDictEquipmentStatus() {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/dict/equipment-status`)
}

export async function getDictVerifyStatus() {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/dict/verify-status`)
}

export async function getDictChromColumnStatus() {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/dict/chrom-column-status`)
}

export async function getDictMediumType() {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/dict/medium-type`)
}

export async function getDictReagentPurity() {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/dict/reagent-purity`)
}

export async function getDictDangerType() {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/dict/danger-type`)
}

export async function getDictStdType() {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/dict/std-type`)
}

export async function getDictMaterialType() {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/dict/material-type`)
}

export async function getDictStandardSource() {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/dict/standard-source`)
}

export async function getDictLimitType() {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/dict/limit-type`)
}

export async function getDictTestItemCategory() {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/dict/test-item-category`)
}

export async function getDictUnitType() {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/dict/unit-type`)
}

export async function getDictLab() {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/dict/lab`)
}

// ===== 贮存条件字典 =====

export async function listStorageCondition(params: Record<string, unknown> = {}) {
  const qs = new URLSearchParams()
  if (params.page) qs.set('page', String(params.page))
  if (params.page_size) qs.set('page_size', String(params.page_size))
  if (params.cond_code) qs.set('cond_code', String(params.cond_code))
  if (params.cond_name) qs.set('cond_name', String(params.cond_name))
  if (params.status !== undefined) qs.set('status', String(params.status))
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/storage-condition?${qs}`)
}

export async function getStorageConditionOptions() {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/storage-condition/options`)
}

export async function getStorageCondition(id: string | number) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/storage-condition/${id}`)
}

export async function createStorageCondition(data: unknown) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/storage-condition`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateStorageCondition(id: string | number, data: unknown) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/storage-condition/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteStorageCondition(id: string | number) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/storage-condition/${id}`, {
    method: 'DELETE',
  })
}

// Adjustments are writes too, and were also living in `lib/api/client/`. They are not
// named `create/update/delete`, which is why the first pass missed them.
export async function adjustMediumStock(id: string | number, quantity: number) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/medium/${id}/adjust-stock`, {
    method: 'POST',
    body: JSON.stringify({ quantity }),
  })
}

export async function adjustStandardQuantity(id: string | number, quantity: number) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/standard/${id}/adjust-quantity`, {
    method: 'POST',
    body: JSON.stringify({ quantity }),
  })
}

export async function adjustHplcReferenceQuantity(id: string | number, quantity_change: number) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/hplc-reference/${id}/adjust-quantity`, {
    method: 'POST',
    body: JSON.stringify({ quantity_change }),
  })
}

export async function consumeHplcReference(id: string | number, data: Record<string, unknown>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/hplc-reference/${id}/use`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function toggleStorageConditionStatus(id: string | number) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/storage-condition/${id}/toggle-status`, {
    method: 'POST',
  })
}

// ===== 计量单位字典 =====

export async function listUnit(params: Record<string, unknown> = {}) {
  const qs = new URLSearchParams()
  if (params.page) qs.set('page', String(params.page))
  if (params.page_size) qs.set('page_size', String(params.page_size))
  if (params.unit_code) qs.set('unit_code', String(params.unit_code))
  if (params.unit_name) qs.set('unit_name', String(params.unit_name))
  if (params.unit_type) qs.set('unit_type', String(params.unit_type))
  if (params.status !== undefined) qs.set('status', String(params.status))
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/unit?${qs}`)
}

export async function getUnitOptions() {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/unit/options`)
}

export async function getUnit(id: string | number) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/unit/${id}`)
}

export async function createUnit(data: unknown) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/unit`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateUnit(id: string | number, data: unknown) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/unit/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteUnit(id: string | number) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/unit/${id}`, {
    method: 'DELETE',
  })
}

// ===== 检验项目字典 =====

export async function listTestItem(params: Record<string, unknown> = {}) {
  const qs = new URLSearchParams()
  if (params.page) qs.set('page', String(params.page))
  if (params.page_size) qs.set('page_size', String(params.page_size))
  if (params.item_code) qs.set('item_code', String(params.item_code))
  if (params.item_name) qs.set('item_name', String(params.item_name))
  if (params.item_category) qs.set('item_category', String(params.item_category))
  if (params.status !== undefined) qs.set('status', String(params.status))
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/test-item?${qs}`)
}

export async function getTestItemOptions() {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/test-item/options`)
}

export async function getTestItem(id: string | number) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/test-item/${id}`)
}

export async function createTestItem(data: unknown) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/test-item`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateTestItem(id: string | number, data: unknown) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/test-item/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteTestItem(id: string | number) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/test-item/${id}`, {
    method: 'DELETE',
  })
}

// ===== 检测设备台账 =====

export async function listEquipment(params: Record<string, unknown> = {}) {
  const qs = new URLSearchParams()
  if (params.page) qs.set('page', String(params.page))
  if (params.page_size) qs.set('page_size', String(params.page_size))
  if (params.eq_code) qs.set('eq_code', String(params.eq_code))
  if (params.eq_name) qs.set('eq_name', String(params.eq_name))
  if (params.eq_category) qs.set('eq_category', String(params.eq_category))
  if (params.eq_status !== undefined) qs.set('eq_status', String(params.eq_status))
  if (params.verify_status) qs.set('verify_status', String(params.verify_status))
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/equipment?${qs}`)
}

export async function getEquipment(id: string | number) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/equipment/${id}`)
}

export async function createEquipment(data: unknown) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/equipment`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateEquipment(id: string | number, data: unknown) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/equipment/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteEquipment(id: string | number) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/equipment/${id}`, {
    method: 'DELETE',
  })
}

// ===== 色谱柱管理 =====

export async function listChromColumn(params: Record<string, unknown> = {}) {
  const qs = new URLSearchParams()
  if (params.page) qs.set('page', String(params.page))
  if (params.page_size) qs.set('page_size', String(params.page_size))
  if (params.col_code) qs.set('col_code', String(params.col_code))
  if (params.col_type) qs.set('col_type', String(params.col_type))
  if (params.col_status !== undefined) qs.set('col_status', String(params.col_status))
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/chrom-column?${qs}`)
}

export async function getChromColumn(id: string | number) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/chrom-column/${id}`)
}

export async function createChromColumn(data: unknown) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/chrom-column`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateChromColumn(id: string | number, data: unknown) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/chrom-column/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteChromColumn(id: string | number) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/chrom-column/${id}`, {
    method: 'DELETE',
  })
}

export async function incrementChromColumnUsage(id: string | number) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/chrom-column/${id}/increment-usage`, {
    method: 'POST',
  })
}

// ===== 培养基管理 =====

export async function listMedium(params: Record<string, unknown> = {}) {
  const qs = new URLSearchParams()
  if (params.page) qs.set('page', String(params.page))
  if (params.page_size) qs.set('page_size', String(params.page_size))
  if (params.medium_code) qs.set('medium_code', String(params.medium_code))
  if (params.medium_name) qs.set('medium_name', String(params.medium_name))
  if (params.medium_type) qs.set('medium_type', String(params.medium_type))
  if (params.status !== undefined) qs.set('status', String(params.status))
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/medium?${qs}`)
}

export async function getMedium(id: string | number) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/medium/${id}`)
}

export async function createMedium(data: unknown) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/medium`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateMedium(id: string | number, data: unknown) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/medium/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteMedium(id: string | number) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/medium/${id}`, {
    method: 'DELETE',
  })
}

// ===== 试剂管理 =====

export async function listReagent(params: Record<string, unknown> = {}) {
  const qs = new URLSearchParams()
  if (params.page) qs.set('page', String(params.page))
  if (params.page_size) qs.set('page_size', String(params.page_size))
  if (params.reagent_code) qs.set('reagent_code', String(params.reagent_code))
  if (params.reagent_name) qs.set('reagent_name', String(params.reagent_name))
  if (params.danger_type) qs.set('danger_type', String(params.danger_type))
  if (params.status !== undefined) qs.set('status', String(params.status))
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/reagent?${qs}`)
}

export async function getReagent(id: string | number) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/reagent/${id}`)
}

export async function createReagent(data: unknown) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/reagent`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateReagent(id: string | number, data: unknown) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/reagent/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteReagent(id: string | number) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/reagent/${id}`, {
    method: 'DELETE',
  })
}

// ===== 标准物质管理 =====

export async function listStandardMaterial(params: Record<string, unknown> = {}) {
  const qs = new URLSearchParams()
  if (params.page) qs.set('page', String(params.page))
  if (params.page_size) qs.set('page_size', String(params.page_size))
  if (params.std_code) qs.set('std_code', String(params.std_code))
  if (params.std_name) qs.set('std_name', String(params.std_name))
  if (params.std_type) qs.set('std_type', String(params.std_type))
  if (params.status !== undefined) qs.set('status', String(params.status))
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/standard-material?${qs}`)
}

export async function getStandardMaterial(id: string | number) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/standard-material/${id}`)
}

export async function createStandardMaterial(data: unknown) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/standard-material`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateStandardMaterial(id: string | number, data: unknown) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/standard-material/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

// The plain `standard` resource — distinct from `standard-material` and
// `material-standard` above. The client had these writes in
// `lib/api/client/static-data-api.ts`; they belong here (`AGENTS.md:413` reserves
// `lib/api/client/` for reads).
export async function createStandard(data: unknown) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/standard`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateStandard(id: string | number, data: unknown) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/standard/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteStandard(id: string | number) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/standard/${id}`, {
    method: 'DELETE',
  })
}

export async function deleteStandardMaterial(id: string | number) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/standard-material/${id}`, {
    method: 'DELETE',
  })
}

// ===== 物料质量标准 =====

export async function listMaterialStandard(params: Record<string, unknown> = {}) {
  const qs = new URLSearchParams()
  if (params.page) qs.set('page', String(params.page))
  if (params.page_size) qs.set('page_size', String(params.page_size))
  if (params.material_code) qs.set('material_code', String(params.material_code))
  if (params.material_name) qs.set('material_name', String(params.material_name))
  if (params.material_type) qs.set('material_type', String(params.material_type))
  if (params.status !== undefined) qs.set('status', String(params.status))
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/material-standard?${qs}`)
}

export async function getMaterialStandard(id: string | number) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/material-standard/${id}`)
}

export async function createMaterialStandard(data: unknown) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/material-standard`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateMaterialStandard(id: string | number, data: unknown) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/material-standard/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteMaterialStandard(id: string | number) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/material-standard/${id}`, {
    method: 'DELETE',
  })
}

// ===== 产品质量标准 =====

export async function listProductStandard(params: Record<string, unknown> = {}) {
  const qs = new URLSearchParams()
  if (params.page) qs.set('page', String(params.page))
  if (params.page_size) qs.set('page_size', String(params.page_size))
  if (params.product_code) qs.set('product_code', String(params.product_code))
  if (params.product_name) qs.set('product_name', String(params.product_name))
  if (params.status !== undefined) qs.set('status', String(params.status))
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/product-standard?${qs}`)
}

export async function getProductStandard(id: string | number) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/product-standard/${id}`)
}

export async function createProductStandard(data: unknown) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/product-standard`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateProductStandard(id: string | number, data: unknown) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/product-standard/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteProductStandard(id: string | number) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/product-standard/${id}`, {
    method: 'DELETE',
  })
}

// ===== 液相色谱对照品 =====

export async function getHplcReference(id: string | number) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/hplc-reference/${id}`)
}

export async function createHplcReference(data: unknown) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/hplc-reference`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateHplcReference(id: string | number, data: unknown) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/hplc-reference/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteHplcReference(id: string | number) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/hplc-reference/${id}`, {
    method: 'DELETE',
  })
}

// ===== 预警 =====

export async function getWarnings(days: number = 30) {
  return apiFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/warnings?days=${days}`)
}

// ===== 文件上传下载 =====

export async function uploadFile(formData: FormData) {
  return uploadFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/upload`, formData)
}

export async function getDownloadUrl(filename: string) {
  return `/api/v1${PREFIX}/download/${encodeURIComponent(filename)}`
}

// ===== Excel 导入导出 =====

export async function downloadExcelTemplate(moduleType: string) {
  return blobFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/excel/template/${encodeURIComponent(moduleType)}`)
}

export async function importExcel(moduleType: string, formData: FormData) {
  return uploadFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/excel/import/${encodeURIComponent(moduleType)}`, formData)
}

export async function exportExcel(params: Record<string, unknown> = {}) {
  const moduleType = typeof params.module_type === 'string' && params.module_type ? params.module_type : ''
  if (!moduleType) {
    throw new Error('缺少 module_type 参数')
  }
  const qs = new URLSearchParams()
  if (params.keyword) qs.set('keyword', String(params.keyword))
  if (params.status !== undefined) qs.set('status', String(params.status))
  if (params.start_date) qs.set('start_date', String(params.start_date))
  if (params.end_date) qs.set('end_date', String(params.end_date))
  return blobFetch(`${getApiBaseUrl()}/api/v1${PREFIX}/excel/export/${encodeURIComponent(moduleType)}?${qs}`)
}