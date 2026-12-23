'use server'

import type {
  ApiResponse,
  PageParams,
  WarningsResponse,
  UploadResponse,
} from '@/types/static-data'
import {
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

// ========== 贮存条件字典 ==========

export async function listStorageCondition(params: PageParams & { cond_code?: string; cond_name?: string; status?: number }) {
  return listStorageConditionServer(params as Record<string, unknown>)
}
export async function getStorageConditionOptions() {
  return getStorageConditionOptionsServer()
}
export async function getStorageCondition(id: string | number) {
  return getStorageConditionServer(id)
}
export async function createStorageCondition(data: Record<string, unknown>) {
  return createStorageConditionServer(data)
}
export async function updateStorageCondition(id: string | number, data: Record<string, unknown>) {
  return updateStorageConditionServer(id, data)
}
export async function deleteStorageCondition(id: string | number) {
  return deleteStorageConditionServer(id)
}
export async function toggleStorageConditionStatus(id: string | number) {
  return toggleStorageConditionStatusServer(id)
}

// ========== 计量单位字典 ==========

export async function listUnit(params: PageParams & { unit_code?: string; unit_name?: string; unit_type?: string; status?: number }) {
  return listUnitServer(params as Record<string, unknown>)
}
export async function getUnitOptions() {
  return getUnitOptionsServer()
}
export async function getUnit(id: string | number) {
  return getUnitServer(id)
}
export async function createUnit(data: Record<string, unknown>) {
  return createUnitServer(data)
}
export async function updateUnit(id: string | number, data: Record<string, unknown>) {
  return updateUnitServer(id, data)
}
export async function deleteUnit(id: string | number) {
  return deleteUnitServer(id)
}

// ========== 检验项目字典 ==========

export async function listTestItem(params: PageParams & { item_code?: string; item_name?: string; item_category?: string; status?: number }) {
  return listTestItemServer(params as Record<string, unknown>)
}
export async function getTestItemOptions() {
  return getTestItemOptionsServer()
}
export async function getTestItem(id: string | number) {
  return getTestItemServer(id)
}
export async function createTestItem(data: Record<string, unknown>) {
  return createTestItemServer(data)
}
export async function updateTestItem(id: string | number, data: Record<string, unknown>) {
  return updateTestItemServer(id, data)
}
export async function deleteTestItem(id: string | number) {
  return deleteTestItemServer(id)
}

// ========== 检测设备台账 ==========

export async function listEquipment(params: PageParams & { eq_code?: string; eq_name?: string; eq_category?: string; eq_status?: number; verify_status?: string }) {
  return listEquipmentServer(params as Record<string, unknown>)
}
export async function getEquipment(id: string | number) {
  return getEquipmentServer(id)
}
export async function createEquipment(data: Record<string, unknown>) {
  return createEquipmentServer(data)
}
export async function updateEquipment(id: string | number, data: Record<string, unknown>) {
  return updateEquipmentServer(id, data)
}
export async function deleteEquipment(id: string | number) {
  return deleteEquipmentServer(id)
}

// ========== 色谱柱管理 ==========

export async function listChromColumn(params: PageParams & { col_code?: string; col_type?: string; col_status?: number }) {
  return listChromColumnServer(params as Record<string, unknown>)
}
export async function getChromColumn(id: string | number) {
  return getChromColumnServer(id)
}
export async function createChromColumn(data: Record<string, unknown>) {
  return createChromColumnServer(data)
}
export async function updateChromColumn(id: string | number, data: Record<string, unknown>) {
  return updateChromColumnServer(id, data)
}
export async function deleteChromColumn(id: string | number) {
  return deleteChromColumnServer(id)
}
export async function incrementChromColumnUsage(id: string | number) {
  return incrementChromColumnUsageServer(id)
}

// ========== 培养基管理 ==========

export async function listMedium(params: PageParams & { medium_code?: string; medium_name?: string; medium_type?: string; status?: number }) {
  return listMediumServer(params as Record<string, unknown>)
}
export async function getMedium(id: string | number) {
  return getMediumServer(id)
}
export async function createMedium(data: Record<string, unknown>) {
  return createMediumServer(data)
}
export async function updateMedium(id: string | number, data: Record<string, unknown>) {
  return updateMediumServer(id, data)
}
export async function deleteMedium(id: string | number) {
  return deleteMediumServer(id)
}

// ========== 试剂管理 ==========

export async function listReagent(params: PageParams & { reagent_code?: string; reagent_name?: string; danger_type?: string; status?: number }) {
  return listReagentServer(params as Record<string, unknown>)
}
export async function getReagent(id: string | number) {
  return getReagentServer(id)
}
export async function createReagent(data: Record<string, unknown>) {
  return createReagentServer(data)
}
export async function updateReagent(id: string | number, data: Record<string, unknown>) {
  return updateReagentServer(id, data)
}
export async function deleteReagent(id: string | number) {
  return deleteReagentServer(id)
}

// ========== 标准物质管理 ==========

export async function listStandardMaterial(params: PageParams & { std_code?: string; std_name?: string; std_type?: string; status?: number }) {
  return listStandardMaterialServer(params as Record<string, unknown>)
}
export async function getStandardMaterial(id: string | number) {
  return getStandardMaterialServer(id)
}
export async function createStandardMaterial(data: Record<string, unknown>) {
  return createStandardMaterialServer(data)
}
export async function updateStandardMaterial(id: string | number, data: Record<string, unknown>) {
  return updateStandardMaterialServer(id, data)
}
export async function deleteStandardMaterial(id: string | number) {
  return deleteStandardMaterialServer(id)
}

// Adjustments — writes that the browser client used to perform directly.
export async function adjustMediumStock(id: string | number, quantity: number) {
  return adjustMediumStockServer(id, quantity)
}
export async function adjustStandardQuantity(id: string | number, quantity: number) {
  return adjustStandardQuantityServer(id, quantity)
}
export async function adjustHplcReferenceQuantity(id: string | number, quantity_change: number) {
  return adjustHplcReferenceQuantityServer(id, quantity_change)
}
export async function consumeHplcReference(id: string | number, data: Record<string, unknown>) {
  return consumeHplcReferenceServer(id, data)
}

// ========== 质量标准（standard）==========
// Distinct from `standard-material` / `material-standard` below. The browser client
// (`lib/api/client/static-data-api.ts`) had these writes and called them directly from
// client components; `AGENTS.md:443` requires writes to go through an action, and
// `:413` reserves `lib/api/client/` for reads.
export async function createStandard(data: Record<string, unknown>) {
  return createStandardServer(data)
}
export async function updateStandard(id: string | number, data: Record<string, unknown>) {
  return updateStandardServer(id, data)
}
export async function deleteStandard(id: string | number) {
  return deleteStandardServer(id)
}

// ========== 物料质量标准 ==========

export async function listMaterialStandard(params: PageParams & { material_code?: string; material_name?: string; material_type?: string; status?: number }) {
  return listMaterialStandardServer(params as Record<string, unknown>)
}
export async function getMaterialStandard(id: string | number) {
  return getMaterialStandardServer(id)
}
export async function createMaterialStandard(data: Record<string, unknown>) {
  return createMaterialStandardServer(data)
}
export async function updateMaterialStandard(id: string | number, data: Record<string, unknown>) {
  return updateMaterialStandardServer(id, data)
}
export async function deleteMaterialStandard(id: string | number) {
  return deleteMaterialStandardServer(id)
}

// ========== 产品质量标准 ==========

export async function listProductStandard(params: PageParams & { product_code?: string; product_name?: string; status?: number }) {
  return listProductStandardServer(params as Record<string, unknown>)
}
export async function getProductStandard(id: string | number) {
  return getProductStandardServer(id)
}
export async function createProductStandard(data: Record<string, unknown>) {
  return createProductStandardServer(data)
}
export async function updateProductStandard(id: string | number, data: Record<string, unknown>) {
  return updateProductStandardServer(id, data)
}
export async function deleteProductStandard(id: string | number) {
  return deleteProductStandardServer(id)
}

// ========== 液相色谱对照品 ==========

export async function getHplcReference(id: string | number) {
  return getHplcReferenceServer(id)
}
export async function createHplcReference(data: Record<string, unknown>) {
  return createHplcReferenceServer(data)
}
export async function updateHplcReference(id: string | number, data: Record<string, unknown>) {
  return updateHplcReferenceServer(id, data)
}
export async function deleteHplcReference(id: string | number) {
  return deleteHplcReferenceServer(id)
}

// ========== 预警 ==========

export async function getWarnings(days = 30): Promise<ApiResponse<WarningsResponse>> {
  return getWarningsServer(days)
}

// ========== 文件上传下载 ==========

export async function uploadFile(file: File): Promise<ApiResponse<UploadResponse>> {
  const formData = new FormData()
  formData.append('file', file)
  return (await uploadFileServer(formData)) as ApiResponse<UploadResponse>
}

export async function getDownloadUrl(filename: string): Promise<string> {
  return getDownloadUrlServer(filename)
}

// ========== Excel 导入导出 ==========

export async function downloadExcelTemplate(moduleType: string): Promise<Blob> {
  return downloadExcelTemplateServer(moduleType)
}

export async function importExcel(moduleType: string, file: File): Promise<ApiResponse<{ success: number; failed: number; errors: string[] }>> {
  const formData = new FormData()
  formData.append('file', file)
  return (await importExcelServer(moduleType, formData)) as ApiResponse<{ success: number; failed: number; errors: string[] }>
}

export async function exportExcel(params: {
  module_type: string
  keyword?: string
  status?: number
  start_date?: string
  end_date?: string
}): Promise<Blob> {
  return exportExcelServer(params as Record<string, unknown>)
}