'use server'

import { revalidatePath } from 'next/cache'
import { getAuthHeaders } from '@/lib/auth'
import type { components } from '@/types/generated/schema'
import type {
  BatchFormData,
  BatchMaterialFormData,
  ProductionPlanFormData,
  BatchQueryParams,
  PlanQueryParams,
  SalesPlanQueryParams,
} from '@/types/production'
import {
  fetchBatches as getBatchesApi,
  fetchBatch as getBatchApi,
  createBatch as createBatchApi,
  updateBatch as updateBatchApi,
  updateBatchStatus as updateBatchStatusApi,
  deleteBatch as deleteBatchApi,
  fetchBatchMaterials as getBatchMaterialsApi,
  addBatchMaterial as addBatchMaterialApi,
  updateBatchMaterial as updateBatchMaterialApi,
  deleteBatchMaterial as deleteBatchMaterialApi,
  fetchPlans as getPlansApi,
  fetchPlan as getPlanApi,
  createPlan as createPlanApi,
  updatePlan as updatePlanApi,
  deletePlan as deletePlanApi,
  uploadLabelVerificationVideo as uploadLabelVerificationVideoApi,
  savePlanWorkshop as savePlanWorkshopServer,
  deletePlanWorkshop as deletePlanWorkshopServer,
  savePlanStep as savePlanStepServer,
  deletePlanStep as deletePlanStepServer,
  createPlanWorkshopStep as createPlanWorkshopStepServer,
  deletePlanWorkshopStepById as deletePlanWorkshopStepServer,
  savePlanStepLink as savePlanStepLinkServer,
  deletePlanStepLink as deletePlanStepLinkServer,
  saveProductCatalog as saveProductCatalogServer,
  deleteProductCatalog as deleteProductCatalogServer,
  saveCustomer as saveCustomerServer,
  deleteCustomer as deleteCustomerServer,
  saveSalesperson as saveSalespersonServer,
  deleteSalesperson as deleteSalespersonServer,
  saveStepBatchSize as saveStepBatchSizeServer,
  deleteStepBatchSize as deleteStepBatchSizeServer,
  submitPlan as submitPlanServer,
  reviewPlan as reviewPlanServer,
  approvePlan as approvePlanServer,
  createPlanLine as createPlanLineServer,
  updatePlanLine as updatePlanLineServer,
  deletePlanLine as deletePlanLineServer,
  upsertPlanCells as upsertPlanCellsServer,
  upsertPlanActuals as upsertPlanActualsServer,
  createPlanEvent as createPlanEventServer,
  updatePlanEvent as updatePlanEventServer,
  deletePlanEvent as deletePlanEventServer,
  createPlanOutsource as createPlanOutsourceServer,
  updatePlanOutsource as updatePlanOutsourceServer,
  createPlanChange as createPlanChangeServer,
  approvePlanChange as approvePlanChangeServer,
  fetchSalesPlans as getSalesPlansServer,
  fetchNextSalesPlanNo as getNextSalesPlanNoServer,
  createSalesPlan as createSalesPlanServer,
  updateSalesPlan as updateSalesPlanServer,
  deleteSalesPlan as deleteSalesPlanServer,
  submitSalesPlan as submitSalesPlanServer,
  approveSalesPlan as approveSalesPlanServer,
  reviseSalesPlan as reviseSalesPlanServer,
  cancelSalesDelivery as cancelSalesDeliveryServer,
  createSalesLine as createSalesLineServer,
  updateSalesLine as updateSalesLineServer,
  deleteSalesLine as deleteSalesLineServer,
  createSalesSummary as createSalesSummaryServer,
  updateSalesSummary as updateSalesSummaryServer,
  scheduleFirstSalesDelivery as scheduleFirstSalesDeliveryServer,
  changeSalesDelivery as changeSalesDeliveryServer,
  pushSalesGap as pushSalesGapServer,
  createStockSnapshot as createStockSnapshotServer,
  updateStockSnapshot as updateStockSnapshotServer,
  previewSalesImport as previewSalesImportServer,
  importSalesImport as importSalesImportServer,
  previewSalesLinesImport as previewSalesLinesImportServer,
  importSalesLines as importSalesLinesServer,
  undoSalesImport as undoSalesImportServer,
  inspectSalesPlanImport as inspectSalesPlanImportServer,
  importSalesPlan as importSalesPlanServer,
  previewPlanImport as previewPlanImportServer,
  commitPlanImport as commitPlanImportServer,
  fetchNextPlanNo as getNextPlanNoServer,
  fetchPreviousLockedPlan as getPreviousLockedPlanServer,
  inspectPlanImport as inspectPlanImportServer,
  type SalesImportKind,
} from '@/lib/api/server/production'

type Schemas = components['schemas']

// ============ Batch Actions ============

export async function getBatches(params: BatchQueryParams = {}) {
  const authHeaders = await getAuthHeaders()
  return getBatchesApi(params, authHeaders)
}

export async function getBatch(id: string) {
  const authHeaders = await getAuthHeaders()
  return getBatchApi(id, authHeaders)
}

export async function createBatch(data: BatchFormData) {
  const authHeaders = await getAuthHeaders()
  const response = await createBatchApi(data, authHeaders)
  revalidatePath('/production/batches')
  return response
}

export async function updateBatch(id: string, data: Partial<BatchFormData>) {
  const authHeaders = await getAuthHeaders()
  const response = await updateBatchApi(id, data, authHeaders)
  revalidatePath('/production/batches')
  return response
}

export async function updateBatchStatus(id: string, status: string) {
  const authHeaders = await getAuthHeaders()
  const response = await updateBatchStatusApi(id, status, authHeaders)
  revalidatePath('/production/batches')
  return response
}

export async function deleteBatch(id: string) {
  const authHeaders = await getAuthHeaders()
  const response = await deleteBatchApi(id, authHeaders)
  revalidatePath('/production/batches')
  return response
}

// ============ Batch Material Actions ============

export async function getBatchMaterials(batchId: string) {
  const authHeaders = await getAuthHeaders()
  return getBatchMaterialsApi(batchId, authHeaders)
}

export async function addBatchMaterial(batchId: string, data: BatchMaterialFormData) {
  const authHeaders = await getAuthHeaders()
  const response = await addBatchMaterialApi(batchId, data, authHeaders)
  revalidatePath(`/production/batches/${batchId}`)
  return response
}

export async function updateBatchMaterial(id: string, data: Partial<BatchMaterialFormData>) {
  const authHeaders = await getAuthHeaders()
  return updateBatchMaterialApi(id, data, authHeaders)
}

export async function deleteBatchMaterial(id: string) {
  const authHeaders = await getAuthHeaders()
  return deleteBatchMaterialApi(id, authHeaders)
}

// ============ Production Plan Actions ============

export async function getPlans(params: PlanQueryParams = {}) {
  const authHeaders = await getAuthHeaders()
  return getPlansApi(params, authHeaders)
}

export async function getPlan(id: string) {
  const authHeaders = await getAuthHeaders()
  return getPlanApi(id, authHeaders)
}

export async function createPlan(data: ProductionPlanFormData) {
  const authHeaders = await getAuthHeaders()
  const response = await createPlanApi(data, authHeaders)
  revalidatePath('/production/plan')
  return response
}

export async function updatePlan(id: string, data: Partial<ProductionPlanFormData>) {
  const authHeaders = await getAuthHeaders()
  const response = await updatePlanApi(id, data, authHeaders)
  revalidatePath('/production/plan')
  return response
}

export async function deletePlan(id: string) {
  const authHeaders = await getAuthHeaders()
  const response = await deletePlanApi(id, authHeaders)
  revalidatePath('/production/plan')
  return response
}

// Label Verification Video Upload
export async function uploadLabelVerificationVideo(file: File) {
  const formData = new FormData()
  formData.append('file', file)
  const response = await uploadLabelVerificationVideoApi(formData)
  revalidatePath('/production/label-verification')
  return response
}
// ============ 生产计划 / 销售计划主数据（M0）============
// 只在「模块配置 → 计划主数据」页签使用；写后刷新配置页与计划相关页面。

const MASTER_SETTINGS_PATH = '/production/settings'

export async function savePlanWorkshopMaster(id: string | null, payload: Schemas['PlanWorkshopUpsert']) {
  const response = await savePlanWorkshopServer(id, payload)
  revalidatePath(MASTER_SETTINGS_PATH)
  return response
}

export async function deletePlanWorkshopMaster(id: string) {
  const response = await deletePlanWorkshopServer(id)
  revalidatePath(MASTER_SETTINGS_PATH)
  return response
}

export async function savePlanStepMaster(id: string | null, payload: Schemas['PlanStepUpsert']) {
  const response = await savePlanStepServer(id, payload)
  revalidatePath(MASTER_SETTINGS_PATH)
  return response
}

export async function deletePlanStepMaster(id: string) {
  const response = await deletePlanStepServer(id)
  revalidatePath(MASTER_SETTINGS_PATH)
  return response
}

export async function createPlanWorkshopStepMaster(payload: Schemas['PlanWorkshopStepUpsert']) {
  const response = await createPlanWorkshopStepServer(payload)
  revalidatePath(MASTER_SETTINGS_PATH)
  return response
}

export async function deletePlanWorkshopStepMaster(id: string) {
  const response = await deletePlanWorkshopStepServer(id)
  revalidatePath(MASTER_SETTINGS_PATH)
  return response
}

export async function savePlanStepLinkMaster(id: string | null, payload: Schemas['PlanStepLinkUpsert']) {
  const response = await savePlanStepLinkServer(id, payload)
  revalidatePath(MASTER_SETTINGS_PATH)
  return response
}

export async function deletePlanStepLinkMaster(id: string) {
  const response = await deletePlanStepLinkServer(id)
  revalidatePath(MASTER_SETTINGS_PATH)
  return response
}

export async function saveProductCatalogMaster(id: string | null, payload: Schemas['ProductCatalogUpsert']) {
  const response = await saveProductCatalogServer(id, payload)
  revalidatePath(MASTER_SETTINGS_PATH)
  return response
}

export async function deleteProductCatalogMaster(id: string) {
  const response = await deleteProductCatalogServer(id)
  revalidatePath(MASTER_SETTINGS_PATH)
  return response
}

export async function saveCustomerMaster(id: string | null, payload: Schemas['CustomerCatalogUpsert']) {
  const response = await saveCustomerServer(id, payload)
  revalidatePath(MASTER_SETTINGS_PATH)
  return response
}

export async function deleteCustomerMaster(id: string) {
  const response = await deleteCustomerServer(id)
  revalidatePath(MASTER_SETTINGS_PATH)
  return response
}

export async function saveSalespersonMaster(id: string | null, payload: Schemas['SalespersonUpsert']) {
  const response = await saveSalespersonServer(id, payload)
  revalidatePath(MASTER_SETTINGS_PATH)
  return response
}

export async function deleteSalespersonMaster(id: string) {
  const response = await deleteSalespersonServer(id)
  revalidatePath(MASTER_SETTINGS_PATH)
  return response
}

export async function saveStepBatchSizeMaster(id: string | null, payload: Schemas['StepBatchSizeUpsert']) {
  const response = await saveStepBatchSizeServer(id, payload)
  revalidatePath(MASTER_SETTINGS_PATH)
  return response
}

export async function deleteStepBatchSizeMaster(id: string) {
  const response = await deleteStepBatchSizeServer(id)
  revalidatePath(MASTER_SETTINGS_PATH)
  return response
}

// ============ Production Plan Matrix Actions (M1) ============

function revalidatePlan(planId?: string) {
  revalidatePath('/production/plan')
  if (planId) revalidatePath(`/production/plan/${planId}`)
}

export async function submitProductionPlan(planId: string) {
  const authHeaders = await getAuthHeaders()
  const response = await submitPlanServer(planId, authHeaders)
  revalidatePlan(planId)
  return response
}

export async function reviewProductionPlan(planId: string) {
  const authHeaders = await getAuthHeaders()
  const response = await reviewPlanServer(planId, authHeaders)
  revalidatePlan(planId)
  return response
}

export async function approveProductionPlan(planId: string) {
  const authHeaders = await getAuthHeaders()
  const response = await approvePlanServer(planId, authHeaders)
  revalidatePlan(planId)
  return response
}

export async function createPlanLine(planId: string, data: Schemas['PlanLineCreate']) {
  const authHeaders = await getAuthHeaders()
  const response = await createPlanLineServer(planId, data, authHeaders)
  revalidatePlan(planId)
  return response
}

export async function updatePlanLine(lineId: string, data: Schemas['PlanLineUpdate']) {
  const authHeaders = await getAuthHeaders()
  const response = await updatePlanLineServer(lineId, data, authHeaders)
  revalidatePlan()
  return response
}

export async function deletePlanLine(lineId: string) {
  const authHeaders = await getAuthHeaders()
  const response = await deletePlanLineServer(lineId, authHeaders)
  revalidatePlan()
  return response
}

export async function upsertPlanCells(lineId: string, data: Schemas['PlanCellsUpsert']) {
  const authHeaders = await getAuthHeaders()
  const response = await upsertPlanCellsServer(lineId, data, authHeaders)
  revalidatePlan()
  return response
}

export async function upsertPlanActuals(lineId: string, data: Schemas['PlanActualsUpsert']) {
  const authHeaders = await getAuthHeaders()
  const response = await upsertPlanActualsServer(lineId, data, authHeaders)
  revalidatePlan()
  return response
}

export async function createPlanEvent(lineId: string, data: Schemas['PlanEventCreate']) {
  const authHeaders = await getAuthHeaders()
  const response = await createPlanEventServer(lineId, data, authHeaders)
  revalidatePlan()
  return response
}

export async function updatePlanEvent(eventId: string, data: Schemas['PlanEventUpdate']) {
  const authHeaders = await getAuthHeaders()
  const response = await updatePlanEventServer(eventId, data, authHeaders)
  revalidatePlan()
  return response
}

export async function deletePlanEvent(eventId: string) {
  const authHeaders = await getAuthHeaders()
  const response = await deletePlanEventServer(eventId, authHeaders)
  revalidatePlan()
  return response
}

export async function createPlanOutsource(lineId: string, data: Schemas['PlanOutsourceCreate']) {
  const authHeaders = await getAuthHeaders()
  const response = await createPlanOutsourceServer(lineId, data, authHeaders)
  revalidatePlan()
  return response
}

export async function updatePlanOutsource(recordId: string, data: Schemas['PlanOutsourceUpdate']) {
  const authHeaders = await getAuthHeaders()
  const response = await updatePlanOutsourceServer(recordId, data, authHeaders)
  revalidatePlan()
  return response
}

export async function createPlanChange(data: Schemas['PlanChangeCreate']) {
  const authHeaders = await getAuthHeaders()
  const response = await createPlanChangeServer(data, authHeaders)
  revalidatePlan(data.plan_id)
  return response
}

export async function approvePlanChange(changeId: string) {
  const authHeaders = await getAuthHeaders()
  const response = await approvePlanChangeServer(changeId, authHeaders)
  revalidatePlan()
  return response
}

// ============ Sales Plan Actions (M2) ============

function revalidateSalesPlan(planId?: string) {
  revalidatePath('/production/sales-plan')
  if (planId) revalidatePath(`/production/sales-plan/${planId}`)
}

export async function getSalesPlans(params: SalesPlanQueryParams = {}) {
  const authHeaders = await getAuthHeaders()
  return getSalesPlansServer(params, authHeaders)
}

export async function getNextSalesPlanNo(planMonth: string) {
  const authHeaders = await getAuthHeaders()
  return getNextSalesPlanNoServer(planMonth, authHeaders)
}

export async function createSalesPlan(data: Schemas['SalesPlanHeadCreate']) {
  const authHeaders = await getAuthHeaders()
  const response = await createSalesPlanServer(data, authHeaders)
  revalidateSalesPlan()
  return response
}

export async function updateSalesPlan(id: string, data: Schemas['SalesPlanHeadUpdate']) {
  const authHeaders = await getAuthHeaders()
  const response = await updateSalesPlanServer(id, data, authHeaders)
  revalidateSalesPlan(id)
  return response
}

export async function deleteSalesPlan(id: string) {
  const authHeaders = await getAuthHeaders()
  const response = await deleteSalesPlanServer(id, authHeaders)
  revalidateSalesPlan()
  return response
}

export async function submitSalesPlan(planId: string) {
  const authHeaders = await getAuthHeaders()
  const response = await submitSalesPlanServer(planId, authHeaders)
  revalidateSalesPlan(planId)
  return response
}

export async function approveSalesPlan(planId: string) {
  const authHeaders = await getAuthHeaders()
  const response = await approveSalesPlanServer(planId, authHeaders)
  revalidateSalesPlan(planId)
  return response
}

export async function reviseSalesPlan(planId: string) {
  const authHeaders = await getAuthHeaders()
  const response = await reviseSalesPlanServer(planId, authHeaders)
  revalidateSalesPlan(planId)
  return response
}

export async function createSalesLine(planId: string, data: Schemas['SalesLineCreate']) {
  const authHeaders = await getAuthHeaders()
  const response = await createSalesLineServer(planId, data, authHeaders)
  revalidateSalesPlan(planId)
  return response
}

export async function updateSalesLine(lineId: string, data: Schemas['SalesLineUpdate']) {
  const authHeaders = await getAuthHeaders()
  const response = await updateSalesLineServer(lineId, data, authHeaders)
  revalidateSalesPlan()
  return response
}

export async function deleteSalesLine(lineId: string) {
  const authHeaders = await getAuthHeaders()
  const response = await deleteSalesLineServer(lineId, authHeaders)
  revalidateSalesPlan()
  return response
}

export async function createSalesSummary(planId: string, data: Schemas['SalesSummaryCreate']) {
  const authHeaders = await getAuthHeaders()
  const response = await createSalesSummaryServer(planId, data, authHeaders)
  revalidateSalesPlan(planId)
  return response
}

export async function updateSalesSummary(summaryId: string, data: Schemas['SalesSummaryUpdate']) {
  const authHeaders = await getAuthHeaders()
  const response = await updateSalesSummaryServer(summaryId, data, authHeaders)
  revalidateSalesPlan()
  return response
}

export async function scheduleFirstSalesDelivery(lineId: string, data: Schemas['SalesDeliveryCreate']) {
  const authHeaders = await getAuthHeaders()
  const response = await scheduleFirstSalesDeliveryServer(lineId, data, authHeaders)
  revalidateSalesPlan()
  return response
}

export async function changeSalesDelivery(lineId: string, data: Schemas['SalesDeliveryUpdate']) {
  const authHeaders = await getAuthHeaders()
  const response = await changeSalesDeliveryServer(lineId, data, authHeaders)
  revalidateSalesPlan()
  return response
}

export async function cancelSalesDelivery(lineId: string, data: Schemas['SalesDeliveryCancel']) {
  const authHeaders = await getAuthHeaders()
  const response = await cancelSalesDeliveryServer(lineId, data, authHeaders)
  revalidateSalesPlan()
  return response
}

// ── 销售衔接与导入（M3）────────────────────────────────────────────────

export async function pushSalesGap(planId: string, gapId: string) {
  const authHeaders = await getAuthHeaders()
  const response = await pushSalesGapServer(gapId, authHeaders)
  revalidateSalesPlan(planId)
  return response
}

export async function createStockSnapshot(planId: string, data: Schemas['StockSnapshotCreate']) {
  const authHeaders = await getAuthHeaders()
  const response = await createStockSnapshotServer(data, authHeaders)
  revalidateSalesPlan(planId)
  return response
}

export async function updateStockSnapshot(planId: string, snapshotId: string, data: Schemas['StockSnapshotUpdate']) {
  const authHeaders = await getAuthHeaders()
  const response = await updateStockSnapshotServer(snapshotId, data, authHeaders)
  revalidateSalesPlan(planId)
  return response
}

export async function previewSalesImport(kind: SalesImportKind, formData: FormData) {
  const authHeaders = await getAuthHeaders()
  return previewSalesImportServer(kind, formData, authHeaders)
}

export async function importSalesImport(planId: string, kind: SalesImportKind, formData: FormData) {
  const authHeaders = await getAuthHeaders()
  const response = await importSalesImportServer(kind, formData, authHeaders)
  revalidateSalesPlan(planId)
  return response
}

export async function previewSalesLinesImport(formData: FormData) {
  const authHeaders = await getAuthHeaders()
  return previewSalesLinesImportServer(formData, authHeaders)
}

export async function importSalesLines(planId: string, formData: FormData) {
  const authHeaders = await getAuthHeaders()
  const response = await importSalesLinesServer(planId, formData, authHeaders)
  revalidateSalesPlan(planId)
  return response
}

export async function undoSalesImport(planId: string, batchId: string) {
  const authHeaders = await getAuthHeaders()
  const response = await undoSalesImportServer(batchId, authHeaders)
  revalidateSalesPlan(planId)
  return response
}

export async function inspectSalesPlanImport(formData: FormData) {
  const authHeaders = await getAuthHeaders()
  return inspectSalesPlanImportServer(formData, authHeaders)
}

export async function commitSalesPlanImport(planId: string, formData: FormData) {
  const authHeaders = await getAuthHeaders()
  const response = await importSalesPlanServer(planId, formData, authHeaders)
  if (response.code === 200) {
    revalidateSalesPlan(planId)
  }
  return response
}

export async function getNextPlanNo(planMonth: string) {
  const authHeaders = await getAuthHeaders()
  return getNextPlanNoServer(planMonth, authHeaders)
}

export async function getPreviousLockedPlan(planMonth: string) {
  const authHeaders = await getAuthHeaders()
  return getPreviousLockedPlanServer(planMonth, authHeaders)
}

export async function inspectPlanImport(formData: FormData) {
  const authHeaders = await getAuthHeaders()
  return inspectPlanImportServer(formData, authHeaders)
}

export async function previewPlanImport(planId: string, formData: FormData) {
  const authHeaders = await getAuthHeaders()
  return previewPlanImportServer(planId, formData, authHeaders)
}

export async function commitPlanImport(planId: string, formData: FormData) {
  const authHeaders = await getAuthHeaders()
  const response = await commitPlanImportServer(planId, formData, authHeaders)
  if (response.code === 200) {
    revalidatePath(`/production/plan/${planId}`)
  }
  return response
}
