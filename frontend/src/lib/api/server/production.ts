import {apiFetch, getApiBaseUrl} from '@/lib/api/server/base'
import type { components } from '@/types/generated/schema'
import type {
  BatchFormData,
  BatchMaterialFormData,
  ProductionPlanFormData,
  ProcessSpecFormData,
  ProcessStepFormData,
  ProcessParameterFormData,
  ProductionRecordFormData,
  BatchQueryParams,
  PlanQueryParams,
  ProcessSpecQueryParams,
  SalesPlanQueryParams,
} from '@/types/production'

// ============ Batch Actions ============

export async function getBatches(
  params: BatchQueryParams,
  headers: Record<string, string>,
) {
  const searchParams = new URLSearchParams()
  if (params.page) searchParams.set('page', String(params.page))
  if (params.page_size) searchParams.set('page_size', String(params.page_size))
  if (params.status) searchParams.set('status', params.status)
  if (params.product_code) searchParams.set('product_code', params.product_code)
  if (params.batch_no) searchParams.set('batch_no', params.batch_no)
  const queryString = searchParams.toString()
  const endpoint = `/api/v1/production/batches${queryString ? `?${queryString}` : ''}`
  return apiFetch(`${getApiBaseUrl()}${endpoint}`, { headers })
}

export async function getBatch(id: string, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/batches/${id}`, { headers })
}

export async function createBatch(data: BatchFormData, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/batches`, {
    method: 'POST',
    body: JSON.stringify(data),
    headers,
  })
}

export async function updateBatch(id: string, data: Partial<BatchFormData>, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/batches/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
    headers,
  })
}

export async function updateBatchStatus(id: string, status: string, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/batches/${id}/status`, {
    method: 'PUT',
    body: JSON.stringify({ status }),
    headers,
  })
}

export async function deleteBatch(id: string, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/batches/${id}`, {
    method: 'DELETE',
    headers,
  })
}

// ============ Batch Material Actions ============

export async function getBatchMaterials(batchId: string, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/batches/${batchId}/materials`, { headers })
}

export async function addBatchMaterial(batchId: string, data: BatchMaterialFormData, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/batches/${batchId}/materials`, {
    method: 'POST',
    body: JSON.stringify(data),
    headers,
  })
}

export async function updateBatchMaterial(id: string, data: Partial<BatchMaterialFormData>, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/materials/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
    headers,
  })
}

export async function deleteBatchMaterial(id: string, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/materials/${id}`, {
    method: 'DELETE',
    headers,
  })
}

// ============ Production Plan Actions ============

export async function getPlans(
  params: PlanQueryParams,
  headers: Record<string, string>,
) {
  const searchParams = new URLSearchParams()
  if (params.page) searchParams.set('page', String(params.page))
  if (params.page_size) searchParams.set('page_size', String(params.page_size))
  if (params.status) searchParams.set('status', params.status)
  if (params.plan_month) searchParams.set('plan_month', params.plan_month)
  const queryString = searchParams.toString()
  const endpoint = `/api/v1/production/plans${queryString ? `?${queryString}` : ''}`
  return apiFetch(`${getApiBaseUrl()}${endpoint}`, { headers })
}

export async function getPlan(id: string, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/plans/${id}`, { headers })
}

export async function createPlan(data: ProductionPlanFormData, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/plans`, {
    method: 'POST',
    body: JSON.stringify(data),
    headers,
  })
}

export async function updatePlan(id: string, data: Partial<ProductionPlanFormData>, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/plans/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
    headers,
  })
}

export async function deletePlan(id: string, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/plans/${id}`, {
    method: 'DELETE',
    headers,
  })
}

// ============ Process Spec Actions ============

export async function getProcessSpecs(
  params: ProcessSpecQueryParams,
  headers: Record<string, string>,
) {
  const searchParams = new URLSearchParams()
  if (params.page) searchParams.set('page', String(params.page))
  if (params.page_size) searchParams.set('page_size', String(params.page_size))
  if (params.status) searchParams.set('status', params.status)
  if (params.product_code) searchParams.set('product_code', params.product_code)
  const queryString = searchParams.toString()
  const endpoint = `/api/v1/production/process-specs${queryString ? `?${queryString}` : ''}`
  return apiFetch(`${getApiBaseUrl()}${endpoint}`, { headers })
}

export async function getProcessSpec(id: string, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/process-specs/${id}`, { headers })
}

export async function createProcessSpec(data: ProcessSpecFormData, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/process-specs`, {
    method: 'POST',
    body: JSON.stringify(data),
    headers,
  })
}

export async function updateProcessSpec(id: string, data: Partial<ProcessSpecFormData>, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/process-specs/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
    headers,
  })
}

export async function deleteProcessSpec(id: string, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/process-specs/${id}`, {
    method: 'DELETE',
    headers,
  })
}

// ============ Process Step Actions ============

export async function getProcessSteps(specId: string, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/process-specs/${specId}/steps`, { headers })
}

export async function createProcessStep(data: ProcessStepFormData & { spec_id: string }, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/steps`, {
    method: 'POST',
    body: JSON.stringify(data),
    headers,
  })
}

export async function updateProcessStep(id: string, data: Partial<ProcessStepFormData>, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/steps/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
    headers,
  })
}

export async function deleteProcessStep(id: string, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/steps/${id}`, {
    method: 'DELETE',
    headers,
  })
}

// ============ Process Parameter Actions ============

export async function getProcessParameters(stepId: string, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/steps/${stepId}/parameters`, { headers })
}

export async function createProcessParameter(data: ProcessParameterFormData & { step_id: string }, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/parameters`, {
    method: 'POST',
    body: JSON.stringify(data),
    headers,
  })
}

export async function deleteProcessParameter(id: string, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/parameters/${id}`, {
    method: 'DELETE',
    headers,
  })
}

// ============ Production Record Actions ============

export async function getProductionRecords(batchId: string, page: number, pageSize: number, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/batches/${batchId}/records?page=${page}&page_size=${pageSize}`, { headers })
}

export async function createProductionRecord(data: ProductionRecordFormData & { batch_id: string }, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/records`, {
    method: 'POST',
    body: JSON.stringify(data),
    headers,
  })
}

export async function updateProductionRecord(id: string, data: Partial<ProductionRecordFormData>, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/records/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
    headers,
  })
}

export async function deleteProductionRecord(id: string, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/records/${id}`, {
    method: 'DELETE',
    headers,
  })
}

// ============ Material Balance Actions ============

export async function getMaterialBalance(batchId: string, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/batches/${batchId}/balance`, { headers })
}

export async function calculateMaterialBalance(batchId: string, minBalanceRate: number, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/batches/${batchId}/balance/calculate?min_balance_rate=${minBalanceRate}`, {
    method: 'POST',
    headers,
  })
}

// ============ Label Verification Video Upload ============

export async function uploadLabelVerificationVideo(formData: FormData) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/quality/label-verifications/upload-video`, {
    method: 'POST',
    body: formData,
  })
}
// ============ 生产计划主数据（M0）============

type Schemas = components['schemas']

const MASTER_BASE = '/api/v1/production'

interface MasterEnvelope<T> {
  code: number
  message?: string
  data?: T | null
}

/** 主数据写操作统一入口：新增（id 为空）/ 修改 / 软删除。 */
async function writeMaster<T>(
  path: string,
  method: 'POST' | 'PUT' | 'DELETE',
  id: string | null,
  payload?: Record<string, unknown>,
): Promise<MasterEnvelope<T>> {
  const url = id ? `${MASTER_BASE}${path}/${id}` : `${MASTER_BASE}${path}`
  return apiFetch<MasterEnvelope<T>>(url, {
    method,
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  })
}

export function savePlanWorkshop(id: string | null, payload: Schemas['PlanWorkshopUpsert']) {
  return writeMaster<Schemas['PlanWorkshopResponse']>(
    '/plan-workshops',
    id ? 'PUT' : 'POST',
    id,
    payload as unknown as Record<string, unknown>,
  )
}

export function deletePlanWorkshop(id: string) {
  return writeMaster<Schemas['PlanWorkshopResponse']>('/plan-workshops', 'DELETE', id)
}

export function savePlanStep(id: string | null, payload: Schemas['PlanStepUpsert']) {
  return writeMaster<Schemas['PlanStepResponse']>(
    '/plan-steps',
    id ? 'PUT' : 'POST',
    id,
    payload as unknown as Record<string, unknown>,
  )
}

export function deletePlanStep(id: string) {
  return writeMaster<Schemas['PlanStepResponse']>('/plan-steps', 'DELETE', id)
}

export function createPlanWorkshopStep(payload: Schemas['PlanWorkshopStepUpsert']) {
  return writeMaster<Schemas['PlanWorkshopStepResponse']>(
    '/plan-workshop-steps',
    'POST',
    null,
    payload as unknown as Record<string, unknown>,
  )
}

export function deletePlanWorkshopStepById(id: string) {
  return writeMaster<Schemas['PlanWorkshopStepResponse']>('/plan-workshop-steps', 'DELETE', id)
}

export function savePlanStepLink(id: string | null, payload: Schemas['PlanStepLinkUpsert']) {
  return writeMaster<Schemas['PlanStepLinkResponse']>(
    '/plan-step-links',
    id ? 'PUT' : 'POST',
    id,
    payload as unknown as Record<string, unknown>,
  )
}

export function deletePlanStepLink(id: string) {
  return writeMaster<Schemas['PlanStepLinkResponse']>('/plan-step-links', 'DELETE', id)
}

export function saveProductCatalog(id: string | null, payload: Schemas['ProductCatalogUpsert']) {
  return writeMaster<Schemas['ProductCatalogResponse']>(
    '/product-catalog',
    id ? 'PUT' : 'POST',
    id,
    payload as unknown as Record<string, unknown>,
  )
}

export function deleteProductCatalog(id: string) {
  return writeMaster<Schemas['ProductCatalogResponse']>('/product-catalog', 'DELETE', id)
}

export function saveCustomer(id: string | null, payload: Schemas['CustomerCatalogUpsert']) {
  return writeMaster<Schemas['CustomerCatalogResponse']>(
    '/customers',
    id ? 'PUT' : 'POST',
    id,
    payload as unknown as Record<string, unknown>,
  )
}

export function deleteCustomer(id: string) {
  return writeMaster<Schemas['CustomerCatalogResponse']>('/customers', 'DELETE', id)
}

export function saveSalesperson(id: string | null, payload: Schemas['SalespersonUpsert']) {
  return writeMaster<Schemas['SalespersonResponse']>(
    '/salespeople',
    id ? 'PUT' : 'POST',
    id,
    payload as unknown as Record<string, unknown>,
  )
}

export function deleteSalesperson(id: string) {
  return writeMaster<Schemas['SalespersonResponse']>('/salespeople', 'DELETE', id)
}

export function saveStepBatchSize(id: string | null, payload: Schemas['StepBatchSizeUpsert']) {
  return writeMaster<Schemas['StepBatchSizeResponse']>(
    '/batch-sizes',
    id ? 'PUT' : 'POST',
    id,
    payload as unknown as Record<string, unknown>,
  )
}

export function deleteStepBatchSize(id: string) {
  return writeMaster<Schemas['StepBatchSizeResponse']>('/batch-sizes', 'DELETE', id)
}

// ============ Production Plan Matrix Actions (M1) ============

type PlanSchemas = components['schemas']
const PLAN_BASE = '/api/v1/production'

export async function submitPlan(planId: string, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}${PLAN_BASE}/plans/${planId}/submit`, { method: 'POST', headers })
}

export async function reviewPlan(planId: string, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}${PLAN_BASE}/plans/${planId}/review`, { method: 'POST', headers })
}

export async function approvePlan(planId: string, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}${PLAN_BASE}/plans/${planId}/approve`, { method: 'POST', headers })
}

export async function createPlanLine(
  planId: string,
  data: PlanSchemas['PlanLineCreate'],
  headers: Record<string, string>,
) {
  return apiFetch(`${getApiBaseUrl()}${PLAN_BASE}/plans/${planId}/lines`, {
    method: 'POST',
    body: JSON.stringify(data),
    headers,
  })
}

export async function updatePlanLine(
  lineId: string,
  data: PlanSchemas['PlanLineUpdate'],
  headers: Record<string, string>,
) {
  return apiFetch(`${getApiBaseUrl()}${PLAN_BASE}/lines/${lineId}`, {
    method: 'PUT',
    body: JSON.stringify(data),
    headers,
  })
}

export async function deletePlanLine(lineId: string, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}${PLAN_BASE}/lines/${lineId}`, { method: 'DELETE', headers })
}

export async function upsertPlanCells(
  lineId: string,
  data: PlanSchemas['PlanCellsUpsert'],
  headers: Record<string, string>,
) {
  return apiFetch(`${getApiBaseUrl()}${PLAN_BASE}/lines/${lineId}/cells`, {
    method: 'PUT',
    body: JSON.stringify(data),
    headers,
  })
}

export async function upsertPlanActuals(
  lineId: string,
  data: PlanSchemas['PlanActualsUpsert'],
  headers: Record<string, string>,
) {
  return apiFetch(`${getApiBaseUrl()}${PLAN_BASE}/lines/${lineId}/actuals`, {
    method: 'POST',
    body: JSON.stringify(data),
    headers,
  })
}

export async function createPlanEvent(
  lineId: string,
  data: PlanSchemas['PlanEventCreate'],
  headers: Record<string, string>,
) {
  return apiFetch(`${getApiBaseUrl()}${PLAN_BASE}/lines/${lineId}/events`, {
    method: 'POST',
    body: JSON.stringify(data),
    headers,
  })
}

export async function updatePlanEvent(
  eventId: string,
  data: PlanSchemas['PlanEventUpdate'],
  headers: Record<string, string>,
) {
  return apiFetch(`${getApiBaseUrl()}${PLAN_BASE}/plan-events/${eventId}`, {
    method: 'PUT',
    body: JSON.stringify(data),
    headers,
  })
}

export async function deletePlanEvent(eventId: string, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}${PLAN_BASE}/plan-events/${eventId}`, { method: 'DELETE', headers })
}

export async function createPlanOutsource(
  lineId: string,
  data: PlanSchemas['PlanOutsourceCreate'],
  headers: Record<string, string>,
) {
  return apiFetch(`${getApiBaseUrl()}${PLAN_BASE}/lines/${lineId}/outsource`, {
    method: 'POST',
    body: JSON.stringify(data),
    headers,
  })
}

export async function updatePlanOutsource(
  recordId: string,
  data: PlanSchemas['PlanOutsourceUpdate'],
  headers: Record<string, string>,
) {
  return apiFetch(`${getApiBaseUrl()}${PLAN_BASE}/plan-outsource/${recordId}`, {
    method: 'PUT',
    body: JSON.stringify(data),
    headers,
  })
}

export async function createPlanChange(data: PlanSchemas['PlanChangeCreate'], headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}${PLAN_BASE}/plan-changes`, {
    method: 'POST',
    body: JSON.stringify(data),
    headers,
  })
}

export async function approvePlanChange(changeId: string, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}${PLAN_BASE}/plan-changes/${changeId}/approve`, {
    method: 'POST',
    headers,
  })
}

// ============ Sales Plan Actions (M2) ============

type SalesSchemas = components['schemas']

export async function getSalesPlans(params: SalesPlanQueryParams, headers: Record<string, string>) {
  const searchParams = new URLSearchParams()
  if (params.page) searchParams.set('page', String(params.page))
  if (params.page_size) searchParams.set('page_size', String(params.page_size))
  if (params.status) searchParams.set('status', params.status)
  if (params.plan_month) searchParams.set('plan_month', params.plan_month)
  if (params.keyword) searchParams.set('keyword', params.keyword)
  const queryString = searchParams.toString()
  const endpoint = `/api/v1/production/sales-plans${queryString ? `?${queryString}` : ''}`
  return apiFetch(`${getApiBaseUrl()}${endpoint}`, { headers })
}

export async function createSalesPlan(data: SalesSchemas['SalesPlanHeadCreate'], headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/sales-plans`, {
    method: 'POST',
    body: JSON.stringify(data),
    headers,
  })
}

export async function updateSalesPlan(
  id: string,
  data: SalesSchemas['SalesPlanHeadUpdate'],
  headers: Record<string, string>,
) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/sales-plans/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
    headers,
  })
}

export async function deleteSalesPlan(id: string, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/sales-plans/${id}`, { method: 'DELETE', headers })
}

export async function submitSalesPlan(id: string, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/sales-plans/${id}/submit`, {
    method: 'POST',
    headers,
  })
}

export async function approveSalesPlan(id: string, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/sales-plans/${id}/approve`, {
    method: 'POST',
    headers,
  })
}

export async function createSalesLine(
  planId: string,
  data: SalesSchemas['SalesLineCreate'],
  headers: Record<string, string>,
) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/sales-plans/${planId}/lines`, {
    method: 'POST',
    body: JSON.stringify(data),
    headers,
  })
}

export async function updateSalesLine(
  lineId: string,
  data: SalesSchemas['SalesLineUpdate'],
  headers: Record<string, string>,
) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/sales-lines/${lineId}`, {
    method: 'PUT',
    body: JSON.stringify(data),
    headers,
  })
}

export async function deleteSalesLine(lineId: string, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/sales-lines/${lineId}`, { method: 'DELETE', headers })
}

export async function createSalesSummary(
  planId: string,
  data: SalesSchemas['SalesSummaryCreate'],
  headers: Record<string, string>,
) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/sales-plans/${planId}/summaries`, {
    method: 'POST',
    body: JSON.stringify(data),
    headers,
  })
}

export async function updateSalesSummary(
  summaryId: string,
  data: SalesSchemas['SalesSummaryUpdate'],
  headers: Record<string, string>,
) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/sales-summaries/${summaryId}`, {
    method: 'PUT',
    body: JSON.stringify(data),
    headers,
  })
}

export async function firstScheduleSalesDelivery(
  lineId: string,
  data: SalesSchemas['SalesDeliveryCreate'],
  headers: Record<string, string>,
) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/sales-lines/${lineId}/delivery`, {
    method: 'POST',
    body: JSON.stringify(data),
    headers,
  })
}

export async function changeSalesDelivery(
  lineId: string,
  data: SalesSchemas['SalesDeliveryUpdate'],
  headers: Record<string, string>,
) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/sales-lines/${lineId}/delivery`, {
    method: 'PUT',
    body: JSON.stringify(data),
    headers,
  })
}

// ============ Sales Linkage & Imports (M3) ============

export type SalesImportKind = 'shipments' | 'invoices' | 'stock-snapshots'

export async function getSalesGaps(
  params: { plan_id?: string; plan_month?: string; status?: string },
  headers: Record<string, string>,
) {
  const searchParams = new URLSearchParams()
  if (params.plan_id) searchParams.set('plan_id', params.plan_id)
  if (params.plan_month) searchParams.set('plan_month', params.plan_month)
  if (params.status) searchParams.set('status', params.status)
  const queryString = searchParams.toString()
  const endpoint = `/api/v1/production/sales-gaps${queryString ? `?${queryString}` : ''}`
  return apiFetch(`${getApiBaseUrl()}${endpoint}`, { headers })
}

export async function pushSalesGap(gapId: string, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/sales-gaps/${gapId}/push`, {
    method: 'POST',
    headers,
  })
}

export async function listStockSnapshots(
  params: { plan_month?: string; product_id?: string; page?: number; page_size?: number },
  headers: Record<string, string>,
) {
  const searchParams = new URLSearchParams()
  if (params.plan_month) searchParams.set('plan_month', params.plan_month)
  if (params.product_id) searchParams.set('product_id', params.product_id)
  if (params.page) searchParams.set('page', String(params.page))
  if (params.page_size) searchParams.set('page_size', String(params.page_size))
  const queryString = searchParams.toString()
  const endpoint = `/api/v1/production/stock-snapshots${queryString ? `?${queryString}` : ''}`
  return apiFetch(`${getApiBaseUrl()}${endpoint}`, { headers })
}

export async function createStockSnapshot(
  data: SalesSchemas['StockSnapshotCreate'],
  headers: Record<string, string>,
) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/stock-snapshots`, {
    method: 'POST',
    body: JSON.stringify(data),
    headers,
  })
}

export async function previewSalesImport(
  kind: SalesImportKind,
  formData: FormData,
  headers: Record<string, string>,
) {
  const { 'Content-Type': _, ...restHeaders } = headers
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/sales-imports/${kind}/preview`, {
    method: 'POST',
    body: formData,
    headers: restHeaders,
  })
}

export async function importSalesImport(
  kind: SalesImportKind,
  formData: FormData,
  headers: Record<string, string>,
) {
  const { 'Content-Type': _, ...restHeaders } = headers
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/sales-imports/${kind}/import`, {
    method: 'POST',
    body: formData,
    headers: restHeaders,
  })
}

export async function undoSalesImport(batchId: string, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/sales-imports/${batchId}`, {
    method: 'DELETE',
    headers,
  })
}

export async function getPlanAccuracy(
  params: { plan_month?: string },
  headers: Record<string, string>,
) {
  const searchParams = new URLSearchParams()
  if (params.plan_month) searchParams.set('plan_month', params.plan_month)
  const queryString = searchParams.toString()
  const endpoint = `/api/v1/production/analytics/plan-accuracy${queryString ? `?${queryString}` : ''}`
  return apiFetch(`${getApiBaseUrl()}${endpoint}`, { headers })
}

export async function getCustomerStructure(
  params: { plan_month?: string },
  headers: Record<string, string>,
) {
  const searchParams = new URLSearchParams()
  if (params.plan_month) searchParams.set('plan_month', params.plan_month)
  const queryString = searchParams.toString()
  const endpoint = `/api/v1/production/analytics/customer-structure${queryString ? `?${queryString}` : ''}`
  return apiFetch(`${getApiBaseUrl()}${endpoint}`, { headers })
}

export async function getCapacityUtilization(
  params: { plan_month?: string },
  headers: Record<string, string>,
) {
  const searchParams = new URLSearchParams()
  if (params.plan_month) searchParams.set('plan_month', params.plan_month)
  const queryString = searchParams.toString()
  const endpoint = `/api/v1/production/analytics/capacity-utilization${queryString ? `?${queryString}` : ''}`
  return apiFetch(`${getApiBaseUrl()}${endpoint}`, { headers })
}
