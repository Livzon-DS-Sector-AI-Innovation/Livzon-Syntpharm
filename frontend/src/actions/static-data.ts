'use server'

import { revalidatePath } from 'next/cache'
import type { components, operations } from '@/types/generated/schema'
import { unwrapResponse } from '@/lib/api/envelope'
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
  getUnitOptions as getUnitOptionsServer,
  listStorageCondition as listStorageConditionServer,
  getStorageConditionOptions as getStorageConditionOptionsServer,
  getStorageCondition as getStorageConditionServer,
  createStorageCondition as createStorageConditionServer,
  updateStorageCondition as updateStorageConditionServer,
  deleteStorageCondition as deleteStorageConditionServer,
  toggleStorageConditionStatus as toggleStorageConditionStatusServer,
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
  createStandard as createStandardServer,
  updateStandard as updateStandardServer,
  deleteStandard as deleteStandardServer,
  getHplcReference as getHplcReferenceServer,
  createHplcReference as createHplcReferenceServer,
  updateHplcReference as updateHplcReferenceServer,
  deleteHplcReference as deleteHplcReferenceServer,
} from '@/lib/api/server/static-data'

type StorageConditionListQuery = NonNullable<
  operations['get_api_v1_quality_static_data_storage_condition_get']['parameters']['query']
>
type ChromColumnListQuery = NonNullable<
  operations['get_api_v1_quality_static_data_chrom_column_get']['parameters']['query']
>
type MediumListQuery = NonNullable<
  operations['get_api_v1_quality_static_data_medium_get']['parameters']['query']
>
type HplcReferenceUseBody =
  components['schemas']['Body_post_api_v1_quality_static_data_hplc_reference__id__use_post']

function revalidateStaticData() {
  revalidatePath('/quality/static-data')
}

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
export async function getUnitOptions() {
  return getUnitOptionsServer()
}

// ========== 贮存条件字典 ==========

export async function listStorageCondition(params: StorageConditionListQuery) {
  return listStorageConditionServer(params)
}
export async function getStorageConditionOptions() {
  return getStorageConditionOptionsServer()
}
export async function getStorageCondition(id: string | number) {
  return getStorageConditionServer(id)
}
export async function createStorageCondition(data: components['schemas']['StorageConditionCreate']) {
  const res = await createStorageConditionServer(data)
  revalidateStaticData()
  return res
}
export async function updateStorageCondition(
  id: string | number,
  data: components['schemas']['StorageConditionUpdate'],
) {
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

// ========== 色谱柱 ==========

export async function listChromColumn(params: ChromColumnListQuery) {
  return listChromColumnServer(params)
}
export async function getChromColumn(id: string | number) {
  return getChromColumnServer(id)
}
export async function createChromColumn(data: components['schemas']['ChromColumnCreate']) {
  const res = await createChromColumnServer(data)
  revalidateStaticData()
  return res
}
export async function updateChromColumn(
  id: string | number,
  data: components['schemas']['ChromColumnUpdate'],
) {
  const res = await updateChromColumnServer(id, data)
  revalidateStaticData()
  return res
}
export async function deleteChromColumn(id: string | number) {
  const res = await deleteChromColumnServer(id)
  revalidateStaticData()
  return res
}
export async function incrementChromColumnUsage(id: string | number, increment = 1) {
  const res = await incrementChromColumnUsageServer(id, increment)
  revalidateStaticData()
  return res
}

// ========== 培养基 ==========

export async function listMedium(params: MediumListQuery) {
  return listMediumServer(params)
}
export async function getMedium(id: string | number) {
  return getMediumServer(id)
}
export async function createMedium(data: components['schemas']['MediumCreate']) {
  const res = await createMediumServer(data)
  revalidateStaticData()
  return res
}
export async function updateMedium(id: string | number, data: components['schemas']['MediumUpdate']) {
  const res = await updateMediumServer(id, data)
  revalidateStaticData()
  return res
}
export async function deleteMedium(id: string | number) {
  const res = await deleteMediumServer(id)
  revalidateStaticData()
  return res
}
export async function adjustMediumStock(id: string | number, quantity: number) {
  const res = await adjustMediumStockServer(id, quantity)
  revalidateStaticData()
  return res
}

// ========== 标准品 ==========

export async function createStandard(data: components['schemas']['StandardCreate']) {
  const res = await createStandardServer(data)
  revalidateStaticData()
  return res
}
export async function updateStandard(
  id: string | number,
  data: components['schemas']['StandardUpdate'],
) {
  const res = await updateStandardServer(id, data)
  revalidateStaticData()
  return res
}
export async function deleteStandard(id: string | number) {
  const res = await deleteStandardServer(id)
  revalidateStaticData()
  return res
}
export async function adjustStandardQuantity(id: string | number, quantity: number) {
  const res = await adjustStandardQuantityServer(id, quantity)
  revalidateStaticData()
  return res
}

// ========== 液相色谱对照品 ==========

export async function getHplcReference(id: string | number) {
  return getHplcReferenceServer(id)
}
export async function createHplcReference(data: components['schemas']['HplcReferenceCreate']) {
  const res = await createHplcReferenceServer(data)
  revalidateStaticData()
  return res
}
export async function updateHplcReference(
  id: string | number,
  data: components['schemas']['HplcReferenceUpdate'],
) {
  const res = await updateHplcReferenceServer(id, data)
  revalidateStaticData()
  return res
}
export async function deleteHplcReference(id: string | number) {
  const res = await deleteHplcReferenceServer(id)
  revalidateStaticData()
  return res
}
export async function adjustHplcReferenceQuantity(id: string | number, quantity_change: number) {
  const res = await adjustHplcReferenceQuantityServer(id, quantity_change)
  revalidateStaticData()
  return res
}
export async function consumeHplcReference(id: string | number, data: HplcReferenceUseBody) {
  const res = await consumeHplcReferenceServer(id, data)
  revalidateStaticData()
  return res
}

// ========== 批量导入（Server Action 提交异步任务，由客户端轮询进度） ==========

export async function submitChromColumnBatchImport(
  formData: FormData,
): Promise<components['schemas']['BatchImportJobData']> {
  const payload = unwrapResponse(await batchImportChromColumnServer(formData))
  revalidateStaticData()
  if (!payload?.job_id) throw new Error('导入任务提交失败：未返回 job_id')
  return payload
}

export async function submitHplcReferenceBatchImport(
  formData: FormData,
): Promise<components['schemas']['BatchImportJobData']> {
  const payload = unwrapResponse(await batchImportHplcReferenceServer(formData))
  revalidateStaticData()
  if (!payload?.job_id) throw new Error('导入任务提交失败：未返回 job_id')
  return payload
}
