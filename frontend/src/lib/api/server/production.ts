import {apiFetch, getApiBaseUrl} from '@/lib/api/server/base'
import type { components, operations } from '@/types/generated/schema'
import type {
  BatchFormData,
  BatchMaterialFormData,
  ProductionPlanFormData,
  BatchQueryParams,
  PlanQueryParams,
  SalesPlanQueryParams,
} from '@/types/production'

// ============ Batch Actions ============

export async function fetchBatches(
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

export async function fetchBatch(id: string, headers: Record<string, string>) {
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

export async function fetchBatchMaterials(batchId: string, headers: Record<string, string>) {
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

export async function fetchPlans(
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

export async function fetchPlan(id: string, headers: Record<string, string>) {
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

/** 通用数据信封：字段派生自生成的 DataResponse，仅 data 按调用方泛型收窄。 */
type MasterEnvelope<T> = Omit<Schemas['DataResponse_PlanWorkshopResponse_'], 'data'> & { data?: T | null }

type SalesGapsQuery = NonNullable<
  operations['list_sales_gaps_api_v1_production_sales_gaps_get']['parameters']['query']
>
type StockSnapshotListQuery = NonNullable<
  operations['list_stock_snapshots_api_v1_production_stock_snapshots_get']['parameters']['query']
>
type AnalyticsQuery = NonNullable<
  operations['get_plan_accuracy_api_v1_production_analytics_plan_accuracy_get']['parameters']['query']
>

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

export async function fetchNextSalesPlanNo(planMonth: string, headers: Record<string, string>) {
  const searchParams = new URLSearchParams({ plan_month: planMonth })
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/sales-plans/next-no?${searchParams.toString()}`, { headers })
}

export async function fetchSalesPlans(params: SalesPlanQueryParams, headers: Record<string, string>) {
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

export async function reviseSalesPlan(id: string, headers: Record<string, string>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/sales-plans/${id}/revise`, {
    method: 'POST',
    headers,
  })
}

export async function cancelSalesDelivery(
  lineId: string,
  data: SalesSchemas['SalesDeliveryCancel'],
  headers: Record<string, string>,
) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/sales-lines/${lineId}/delivery/cancel`, {
    method: 'POST',
    body: JSON.stringify(data),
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

export async function scheduleFirstSalesDelivery(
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

export async function fetchSalesGaps(
  params: SalesGapsQuery,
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

export async function fetchStockSnapshots(
  params: StockSnapshotListQuery,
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

export async function updateStockSnapshot(
  snapshotId: string,
  data: SalesSchemas['StockSnapshotUpdate'],
  headers: Record<string, string>,
) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/stock-snapshots/${snapshotId}`, {
    method: 'PUT',
    body: JSON.stringify(data),
    headers,
  })
}

export async function previewSalesLinesImport(formData: FormData, headers: Record<string, string>) {
  const { 'Content-Type': _, ...restHeaders } = headers
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/sales-imports/sales-lines/preview`, {
    method: 'POST',
    body: formData,
    headers: restHeaders,
  })
}

export async function importSalesLines(
  planId: string,
  formData: FormData,
  headers: Record<string, string>,
) {
  const { 'Content-Type': _, ...restHeaders } = headers
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/sales-plans/${planId}/lines-import`, {
    method: 'POST',
    body: formData,
    headers: restHeaders,
  })
}

export async function fetchNextPlanNo(planMonth: string, headers: Record<string, string>) {
  const searchParams = new URLSearchParams({ plan_month: planMonth })
  return apiFetch(`${getApiBaseUrl()}${PLAN_BASE}/plans/next-no?${searchParams.toString()}`, { headers })
}

export async function fetchPreviousLockedPlan(planMonth: string, headers: Record<string, string>) {
  const searchParams = new URLSearchParams({ plan_month: planMonth })
  return apiFetch(`${getApiBaseUrl()}${PLAN_BASE}/plans/previous-locked?${searchParams.toString()}`, { headers })
}

export async function inspectPlanImport(formData: FormData, headers: Record<string, string>) {
  const { 'Content-Type': _, ...restHeaders } = headers
  return apiFetch(`${getApiBaseUrl()}${PLAN_BASE}/plans/import/inspect`, {
    method: 'POST',
    body: formData,
    headers: restHeaders,
  })
}

export async function inspectSalesPlanImport(formData: FormData, headers: Record<string, string>) {
  const { 'Content-Type': _, ...restHeaders } = headers
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/sales-plans/import/inspect`, {
    method: 'POST',
    body: formData,
    headers: restHeaders,
  })
}

export async function importSalesPlan(
  planId: string,
  formData: FormData,
  headers: Record<string, string>,
) {
  const { 'Content-Type': _, ...restHeaders } = headers
  return apiFetch(`${getApiBaseUrl()}/api/v1/production/sales-plans/${planId}/import`, {
    method: 'POST',
    body: formData,
    headers: restHeaders,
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

export async function previewPlanImport(
  planId: string,
  formData: FormData,
  headers: Record<string, string>,
) {
  const { 'Content-Type': _, ...restHeaders } = headers
  return apiFetch(`${getApiBaseUrl()}${PLAN_BASE}/plans/${planId}/import/preview`, {
    method: 'POST',
    body: formData,
    headers: restHeaders,
  })
}

export async function commitPlanImport(
  planId: string,
  formData: FormData,
  headers: Record<string, string>,
) {
  const { 'Content-Type': _, ...restHeaders } = headers
  return apiFetch(`${getApiBaseUrl()}${PLAN_BASE}/plans/${planId}/import/commit`, {
    method: 'POST',
    body: formData,
    headers: restHeaders,
  })
}

export async function fetchPlanAccuracy(
  params: AnalyticsQuery,
  headers: Record<string, string>,
) {
  const searchParams = new URLSearchParams()
  if (params.plan_month) searchParams.set('plan_month', params.plan_month)
  const queryString = searchParams.toString()
  const endpoint = `/api/v1/production/analytics/plan-accuracy${queryString ? `?${queryString}` : ''}`
  return apiFetch(`${getApiBaseUrl()}${endpoint}`, { headers })
}

export async function fetchCustomerStructure(
  params: AnalyticsQuery,
  headers: Record<string, string>,
) {
  const searchParams = new URLSearchParams()
  if (params.plan_month) searchParams.set('plan_month', params.plan_month)
  const queryString = searchParams.toString()
  const endpoint = `/api/v1/production/analytics/customer-structure${queryString ? `?${queryString}` : ''}`
  return apiFetch(`${getApiBaseUrl()}${endpoint}`, { headers })
}

export async function fetchCapacityUtilization(
  params: AnalyticsQuery,
  headers: Record<string, string>,
) {
  const searchParams = new URLSearchParams()
  if (params.plan_month) searchParams.set('plan_month', params.plan_month)
  const queryString = searchParams.toString()
  const endpoint = `/api/v1/production/analytics/capacity-utilization${queryString ? `?${queryString}` : ''}`
  return apiFetch(`${getApiBaseUrl()}${endpoint}`, { headers })
}
