'use server'

import { revalidatePath } from 'next/cache'
import type { components, operations } from '@/types/generated/schema'
import { unwrapResponse } from '@/lib/api/envelope'
import type {
  ApiResponse,
  PageParams,
  WarningsResponse,
  UploadResponse,
} from '@/types/static-data'
import {
  batchImportChromColumn as batchImportChromColumnServer,
  batchImportHplcReference as batchImportHplcReferenceServer,
  getDictEquipmentCategory as getDictEquipmentCategoryServer,
  getDictEquipmentStatus as getDictEquipmentStatusServer,
  getDictVerifyStatus as getDictVerifyStatusServer,
  getDictChromColumnStatus as getDictChromColumnStatusServer,
  getDictMediumType as getDictMediumTypeServer,
  getDictReagentPurity as getDictReagentPurityServer,
  getDictDangerType as getDictDangerTypeServer,
  getDictStdType as getDictStdTypeServer,
  getDictMaterialType as getDictMaterialTypeServer,
  getDictStandardSource as getDictStandardSourceServer,
  getDictLimitType as getDictLimitTypeServer,
  getDictTestItemCategory as getDictTestItemCategoryServer,
  getDictUnitType as getDictUnitTypeServer,
  getDictLab as getDictLabServer,
  listStorageCondition as listStorageConditionServer,
  getStorageConditionOptions as getStorageConditionOptionsServer,
  getStorageCondition as getStorageConditionServer,
  createStorageCondition as createStorageConditionServer,
  updateStorageCondition as updateStorageConditionServer,
  deleteStorageCondition as deleteStorageConditionServer,
  toggleStorageConditionStatus as toggleStorageConditionStatusServer,
  listUnit as listUnitServer,
  getUnitOptions as getUnitOptionsServer,
  getUnit as getUnitServer,
  createUnit as createUnitServer,
  updateUnit as updateUnitServer,
  deleteUnit as deleteUnitServer,
  listTestItem as listTestItemServer,
  getTestItemOptions as getTestItemOptionsServer,
  getTestItem as getTestItemServer,
  createTestItem as createTestItemServer,
  updateTestItem as updateTestItemServer,
  deleteTestItem as deleteTestItemServer,
  listEquipment as listEquipmentServer,
  getEquipment as getEquipmentServer,
  createEquipment as createEquipmentServer,
  updateEquipment as updateEquipmentServer,
  deleteEquipment as deleteEquipmentServer,
  listChromColumn as listChromColumnServer,
  getChromColumn as getChromColumnServer,
  createChromColumn as createChromColumnServer,
  updateChromColumn as updateChromColumnServer,
  deleteChromColumn as deleteChromColumnServer,
  incrementChromColumnUsage as incrementChromColumnUsageServer,
  listMedium as listMediumServer,
  getMedium as getMediumServer,
  createMedium as createMediumServer,
  updateMedium as updateMediumServer,
  deleteMedium as deleteMediumServer,
  adjustMediumStock as adjustMediumStockServer,
  adjustStandardQuantity as adjustStandardQuantityServer,
  adjustHplcReferenceQuantity as adjustHplcReferenceQuantityServer,
  consumeHplcReference as consumeHplcReferenceServer,
  listReagent as listReagentServer,
  getReagent as getReagentServer,
  createReagent as createReagentServer,
  updateReagent as updateReagentServer,
  deleteReagent as deleteReagentServer,
  createStandard as createStandardServer,
  updateStandard as updateStandardServer,
  deleteStandard as deleteStandardServer,
  listStandardMaterial as listStandardMaterialServer,
  getStandardMaterial as getStandardMaterialServer,
  createStandardMaterial as createStandardMaterialServer,
  updateStandardMaterial as updateStandardMaterialServer,
  deleteStandardMaterial as deleteStandardMaterialServer,
  listMaterialStandard as listMaterialStandardServer,
  getMaterialStandard as getMaterialStandardServer,
  createMaterialStandard as createMaterialStandardServer,
  updateMaterialStandard as updateMaterialStandardServer,
  deleteMaterialStandard as deleteMaterialStandardServer,
  listProductStandard as listProductStandardServer,
  getProductStandard as getProductStandardServer,
  createProductStandard as createProductStandardServer,
  updateProductStandard as updateProductStandardServer,
  deleteProductStandard as deleteProductStandardServer,
  getHplcReference as getHplcReferenceServer,
  createHplcReference as createHplcReferenceServer,
  updateHplcReference as updateHplcReferenceServer,
  deleteHplcReference as deleteHplcReferenceServer,
  getWarnings as getWarningsServer,
  uploadFile as uploadFileServer,
  getDownloadUrl as getDownloadUrlServer,
  downloadExcelTemplate as downloadExcelTemplateServer,
  importExcel as importExcelServer,
  exportExcel as exportExcelServer,
} from '@/lib/api/server/static-data'

// ========== 字典接口 ==========

export async function getDictEquipmentCategory() {
  return getDictEquipmentCategoryServer()
}
export async function getDictEquipmentStatus() {
  return getDictEquipmentStatusServer()
}
export async function getDictVerifyStatus() {
  return getDictVerifyStatusServer()
}
export async function getDictChromColumnStatus() {
  return getDictChromColumnStatusServer()
}
export async function getDictMediumType() {
  return getDictMediumTypeServer()
}
export async function getDictReagentPurity() {
  return getDictReagentPurityServer()
}
export async function getDictDangerType() {
  return getDictDangerTypeServer()
}
export async function getDictStdType() {
  return getDictStdTypeServer()
}
export async function getDictMaterialType() {
  return getDictMaterialTypeServer()
}
export async function getDictStandardSource() {
  return getDictStandardSourceServer()
}
export async function getDictLimitType() {
  return getDictLimitTypeServer()
}
export async function getDictTestItemCategory() {
  return getDictTestItemCategoryServer()
}
export async function getDictUnitType() {
  return getDictUnitTypeServer()
}
export async function getDictLab() {
  return getDictLabServer()
}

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

type StaticDataPayload<T> = T | Record<string, unknown>

function revalidateStaticData() {
  revalidatePath('/quality/static-data')
}

// ========== 贮存条件字典 ==========

export async function listStorageCondition(params: StorageConditionListQuery) {
  return listStorageConditionServer(params as Record<string, unknown>)
}
export async function getStorageConditionOptions() {
  return getStorageConditionOptionsServer()
}
export async function getStorageCondition(id: string | number) {
  return getStorageConditionServer(id)
}
export async function createStorageCondition(data: StaticDataPayload<components['schemas']['StorageConditionCreate']>) {
  const res = await createStorageConditionServer(data)
  revalidateStaticData()
  return res
}
export async function updateStorageCondition(id: string | number, data: StaticDataPayload<components['schemas']['StorageConditionUpdate']>) {
  const res = await updateStorageConditionServer(id, data)
  revalidateStaticData()
  return res
}
export async function deleteStorageCondition(id: string | number) {
  const res = await deleteStorageConditionServer(id)
  revalidateStaticData()
  return res
}
export async function toggleStorageConditionStatus(id: string | number) {
  const res = await toggleStorageConditionStatusServer(id)
  revalidateStaticData()
  return res
}

// ========== 计量单位字典 ==========

export async function listUnit(params: PageParams) {
  return listUnitServer(params as Record<string, unknown>)
}
export async function getUnitOptions() {
  return getUnitOptionsServer()
}
export async function getUnit(id: string | number) {
  return getUnitServer(id)
}
export async function createUnit(data: Record<string, unknown>) {
  const res = await createUnitServer(data)
  revalidateStaticData()
  return res
}
export async function updateUnit(id: string | number, data: Record<string, unknown>) {
  const res = await updateUnitServer(id, data)
  revalidateStaticData()
  return res
}
export async function deleteUnit(id: string | number) {
  const res = await deleteUnitServer(id)
  revalidateStaticData()
  return res
}

// ========== 检验项目字典 ==========

export async function listTestItem(params: PageParams) {
  return listTestItemServer(params as Record<string, unknown>)
}
export async function getTestItemOptions() {
  return getTestItemOptionsServer()
}
export async function getTestItem(id: string | number) {
  return getTestItemServer(id)
}
export async function createTestItem(data: Record<string, unknown>) {
  const res = await createTestItemServer(data)
  revalidateStaticData()
  return res
}
export async function updateTestItem(id: string | number, data: Record<string, unknown>) {
  const res = await updateTestItemServer(id, data)
  revalidateStaticData()
  return res
}
export async function deleteTestItem(id: string | number) {
  const res = await deleteTestItemServer(id)
  revalidateStaticData()
  return res
}

// ========== 检测设备台账 ==========

export async function listEquipment(params: PageParams) {
  return listEquipmentServer(params as Record<string, unknown>)
}
export async function getEquipment(id: string | number) {
  return getEquipmentServer(id)
}
export async function createEquipment(data: Record<string, unknown>) {
  const res = await createEquipmentServer(data)
  revalidateStaticData()
  return res
}
export async function updateEquipment(id: string | number, data: Record<string, unknown>) {
  const res = await updateEquipmentServer(id, data)
  revalidateStaticData()
  return res
}
export async function deleteEquipment(id: string | number) {
  const res = await deleteEquipmentServer(id)
  revalidateStaticData()
  return res
}

// ========== 色谱柱管理 ==========

export async function listChromColumn(params: ChromColumnListQuery) {
  return listChromColumnServer(params as Record<string, unknown>)
}
export async function getChromColumn(id: string | number) {
  return getChromColumnServer(id)
}
export async function createChromColumn(data: StaticDataPayload<components['schemas']['ChromColumnCreate']>) {
  const res = await createChromColumnServer(data)
  revalidateStaticData()
  return res
}
export async function updateChromColumn(id: string | number, data: StaticDataPayload<components['schemas']['ChromColumnUpdate']>) {
  const res = await updateChromColumnServer(id, data)
  revalidateStaticData()
  return res
}
export async function deleteChromColumn(id: string | number) {
  const res = await deleteChromColumnServer(id)
  revalidateStaticData()
  return res
}
export async function incrementChromColumnUsage(id: string | number) {
  const res = await incrementChromColumnUsageServer(id)
  revalidateStaticData()
  return res
}

// ========== 培养基管理 ==========

export async function listMedium(params: MediumListQuery) {
  return listMediumServer(params as Record<string, unknown>)
}
export async function getMedium(id: string | number) {
  return getMediumServer(id)
}
export async function createMedium(data: StaticDataPayload<components['schemas']['MediumCreate']>) {
  const res = await createMediumServer(data)
  revalidateStaticData()
  return res
}
export async function updateMedium(id: string | number, data: StaticDataPayload<components['schemas']['MediumUpdate']>) {
  const res = await updateMediumServer(id, data)
  revalidateStaticData()
  return res
}
export async function deleteMedium(id: string | number) {
  const res = await deleteMediumServer(id)
  revalidateStaticData()
  return res
}

// ========== 试剂管理 ==========

export async function listReagent(params: PageParams) {
  return listReagentServer(params as Record<string, unknown>)
}
export async function getReagent(id: string | number) {
  return getReagentServer(id)
}
export async function createReagent(data: Record<string, unknown>) {
  const res = await createReagentServer(data)
  revalidateStaticData()
  return res
}
export async function updateReagent(id: string | number, data: Record<string, unknown>) {
  const res = await updateReagentServer(id, data)
  revalidateStaticData()
  return res
}
export async function deleteReagent(id: string | number) {
  const res = await deleteReagentServer(id)
  revalidateStaticData()
  return res
}

// ========== 标准物质管理 ==========

export async function listStandardMaterial(params: PageParams) {
  return listStandardMaterialServer(params as Record<string, unknown>)
}
export async function getStandardMaterial(id: string | number) {
  return getStandardMaterialServer(id)
}
export async function createStandardMaterial(data: Record<string, unknown>) {
  const res = await createStandardMaterialServer(data)
  revalidateStaticData()
  return res
}
export async function updateStandardMaterial(id: string | number, data: Record<string, unknown>) {
  const res = await updateStandardMaterialServer(id, data)
  revalidateStaticData()
  return res
}
export async function deleteStandardMaterial(id: string | number) {
  const res = await deleteStandardMaterialServer(id)
  revalidateStaticData()
  return res
}

// Adjustments — writes that the browser client used to perform directly.
export async function adjustMediumStock(id: string | number, quantity: number) {
  const res = await adjustMediumStockServer(id, quantity)
  revalidateStaticData()
  return res
}
export async function adjustStandardQuantity(id: string | number, quantity: number) {
  const res = await adjustStandardQuantityServer(id, quantity)
  revalidateStaticData()
  return res
}
export async function adjustHplcReferenceQuantity(id: string | number, quantity_change: number) {
  const res = await adjustHplcReferenceQuantityServer(id, quantity_change)
  revalidateStaticData()
  return res
}
export async function consumeHplcReference(id: string | number, data: Record<string, unknown>) {
  const res = await consumeHplcReferenceServer(id, data)
  revalidateStaticData()
  return res
}

// ========== 质量标准（standard）==========
// Writes must go through Server Actions per frontend/AGENTS.md「写操作必须用 Server Actions」.
export async function createStandard(data: StaticDataPayload<components['schemas']['StandardCreate']>) {
  const res = await createStandardServer(data)
  revalidateStaticData()
  return res
}
export async function updateStandard(id: string | number, data: StaticDataPayload<components['schemas']['StandardUpdate']>) {
  const res = await updateStandardServer(id, data)
  revalidateStaticData()
  return res
}
export async function deleteStandard(id: string | number) {
  const res = await deleteStandardServer(id)
  revalidateStaticData()
  return res
}

// ========== 物料质量标准 ==========

export async function listMaterialStandard(params: PageParams) {
  return listMaterialStandardServer(params as Record<string, unknown>)
}
export async function getMaterialStandard(id: string | number) {
  return getMaterialStandardServer(id)
}
export async function createMaterialStandard(data: Record<string, unknown>) {
  const res = await createMaterialStandardServer(data)
  revalidateStaticData()
  return res
}
export async function updateMaterialStandard(id: string | number, data: Record<string, unknown>) {
  const res = await updateMaterialStandardServer(id, data)
  revalidateStaticData()
  return res
}
export async function deleteMaterialStandard(id: string | number) {
  const res = await deleteMaterialStandardServer(id)
  revalidateStaticData()
  return res
}

// ========== 产品质量标准 ==========

export async function listProductStandard(params: PageParams) {
  return listProductStandardServer(params as Record<string, unknown>)
}
export async function getProductStandard(id: string | number) {
  return getProductStandardServer(id)
}
export async function createProductStandard(data: Record<string, unknown>) {
  const res = await createProductStandardServer(data)
  revalidateStaticData()
  return res
}
export async function updateProductStandard(id: string | number, data: Record<string, unknown>) {
  const res = await updateProductStandardServer(id, data)
  revalidateStaticData()
  return res
}
export async function deleteProductStandard(id: string | number) {
  const res = await deleteProductStandardServer(id)
  revalidateStaticData()
  return res
}

// ========== 液相色谱对照品 ==========

export async function getHplcReference(id: string | number) {
  return getHplcReferenceServer(id)
}
export async function createHplcReference(data: StaticDataPayload<components['schemas']['HplcReferenceCreate']>) {
  const res = await createHplcReferenceServer(data)
  revalidateStaticData()
  return res
}
export async function updateHplcReference(id: string | number, data: StaticDataPayload<components['schemas']['HplcReferenceUpdate']>) {
  const res = await updateHplcReferenceServer(id, data)
  revalidateStaticData()
  return res
}
export async function deleteHplcReference(id: string | number) {
  const res = await deleteHplcReferenceServer(id)
  revalidateStaticData()
  return res
}

export async function submitChromColumnBatchImport(
  formData: FormData,
): Promise<components['schemas']['BatchImportJobData']> {
  const body = await batchImportChromColumnServer(formData)
  revalidateStaticData()
  return unwrapResponse<components['schemas']['BatchImportJobData']>(body)
}

export async function submitHplcReferenceBatchImport(
  formData: FormData,
): Promise<components['schemas']['BatchImportJobData']> {
  const body = await batchImportHplcReferenceServer(formData)
  revalidateStaticData()
  return unwrapResponse<components['schemas']['BatchImportJobData']>(body)
}

// ========== 预警 ==========

export async function getWarnings(days = 30): Promise<ApiResponse<WarningsResponse>> {
  return getWarningsServer(days)
}

// ========== 文件上传下载 ==========

export async function uploadFile(file: File): Promise<ApiResponse<UploadResponse>> {
  const formData = new FormData()
  formData.append('file', file)
  const res = (await uploadFileServer(formData)) as ApiResponse<UploadResponse>
  revalidateStaticData()
  return res
}

export async function getDownloadUrl(filename: string): Promise<string> {
  return getDownloadUrlServer(filename)
}

// ========== Excel 导入导出 ==========

export async function downloadExcelTemplate(moduleType: string): Promise<Blob> {
  return downloadExcelTemplateServer(moduleType)
}

export async function importExcel(
  moduleType: string,
  file: File,
): Promise<ApiResponse<components['schemas']['ImportResponse']>> {
  const formData = new FormData()
  formData.append('file', file)
  const res = (await importExcelServer(moduleType, formData)) as ApiResponse<components['schemas']['ImportResponse']>
  revalidateStaticData()
  return res
}

export async function exportExcel(params: PageParams & { module_type: string }): Promise<Blob> {
  return exportExcelServer(params as Record<string, unknown>)
}