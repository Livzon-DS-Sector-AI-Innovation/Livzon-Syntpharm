import type { components, operations } from '@/types/generated/schema'
import type { ModuleInfo } from '@/types'
import { apiGet, apiGetWithMeta } from '@/lib/api/client'

type Schemas = components['schemas']

type PlanWorkshopListQuery = NonNullable<
  operations['list_plan_workshops_api_v1_production_plan_workshops_get']['parameters']['query']
>
type PlanStepListQuery = NonNullable<
  operations['list_plan_steps_api_v1_production_plan_steps_get']['parameters']['query']
>
type PlanWorkshopStepListQuery = NonNullable<
  operations['list_plan_workshop_steps_api_v1_production_plan_workshop_steps_get']['parameters']['query']
>
type PlanStepLinkListQuery = NonNullable<
  operations['list_plan_step_links_api_v1_production_plan_step_links_get']['parameters']['query']
>
type ProductCatalogListQuery = NonNullable<
  operations['list_product_catalog_api_v1_production_product_catalog_get']['parameters']['query']
>
type CustomerListQuery = NonNullable<
  operations['list_customers_api_v1_production_customers_get']['parameters']['query']
>
type SalespersonListQuery = NonNullable<
  operations['list_salespeople_api_v1_production_salespeople_get']['parameters']['query']
>
type StepBatchSizeListQuery = NonNullable<
  operations['list_batch_sizes_api_v1_production_batch_sizes_get']['parameters']['query']
>

/** 生产计划主数据（M0）接口前缀 */
const MASTER_BASE = '/api/v1/production'

export async function fetchModuleInfo(): Promise<ModuleInfo> {
  return apiGet(`/api/v1/production`)
}

// ── 生产计划 / 销售计划主数据（M0，模块配置页「计划主数据」页签）──────────

function buildQuery(params?: Record<string, unknown>): string {
  if (!params) return ''
  const search = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      search.set(key, String(value))
    }
  })
  const suffix = search.toString()
  return suffix ? `?${suffix}` : ''
}

async function fetchMasterList<T>(
  path: string,
  params?: Record<string, unknown>,
): Promise<{ items: T[]; total: number }> {
  const { data, meta } = await apiGetWithMeta<T[]>(`${MASTER_BASE}${path}${buildQuery(params)}`)
  return { items: data ?? [], total: Number(meta?.total ?? 0) }
}

export function fetchPlanWorkshops(params?: PlanWorkshopListQuery) {
  return fetchMasterList<Schemas['PlanWorkshopResponse']>('/plan-workshops', { ...params, page_size: 200 })
}

export function fetchPlanSteps(params?: PlanStepListQuery) {
  return fetchMasterList<Schemas['PlanStepResponse']>('/plan-steps', { ...params, page_size: 200 })
}

export function fetchPlanWorkshopSteps(params?: PlanWorkshopStepListQuery) {
  return fetchMasterList<Schemas['PlanWorkshopStepResponse']>('/plan-workshop-steps', {
    ...params,
    page_size: 200,
  })
}

export function fetchPlanStepLinks(params?: PlanStepLinkListQuery) {
  return fetchMasterList<Schemas['PlanStepLinkResponse']>('/plan-step-links', { ...params, page_size: 200 })
}

export function fetchProductCatalog(params?: ProductCatalogListQuery) {
  return fetchMasterList<Schemas['ProductCatalogResponse']>('/product-catalog', { ...params, page_size: 200 })
}

export function fetchCustomers(params?: CustomerListQuery) {
  return fetchMasterList<Schemas['CustomerCatalogResponse']>('/customers', { ...params, page_size: 200 })
}

export function fetchSalespeople(params?: SalespersonListQuery) {
  return fetchMasterList<Schemas['SalespersonResponse']>('/salespeople', { ...params, page_size: 200 })
}

export function fetchStepBatchSizes(params?: StepBatchSizeListQuery) {
  return fetchMasterList<Schemas['StepBatchSizeResponse']>('/batch-sizes', { ...params, page_size: 200 })
}

// ── 生产计划矩阵（M1，浏览器只读）──────────────────────────────────────

const PLAN_BASE = '/api/v1/production'

export function fetchPlanHead(planId: string) {
  return apiGet<Schemas['PlanHeadResponse']>(`${PLAN_BASE}/plans/${planId}`)
}

export function fetchPlanMatrix(planId: string, view = 'natural_month') {
  return apiGet<Schemas['PlanMatrixResponse']>(`${PLAN_BASE}/plans/${planId}/matrix${buildQuery({ view })}`)
}

export function fetchPlanValidation(planId: string) {
  return apiGet<Schemas['PlanValidationResponse']>(`${PLAN_BASE}/plans/${planId}/validation`)
}

export function fetchPlanStepSummary(planId: string, view = 'natural_month') {
  return apiGet<Schemas['StepSummaryResponse']>(`${PLAN_BASE}/plans/${planId}/step-summary${buildQuery({ view })}`)
}

export function fetchPlanAchievement(planId: string, view = 'natural_month') {
  return apiGet<Schemas['PlanAchievementResponse']>(`${PLAN_BASE}/plans/${planId}/achievement${buildQuery({ view })}`)
}

export function fetchPlanLines(planId: string) {
  return apiGet<Schemas['PlanLineResponse'][]>(`${PLAN_BASE}/plans/${planId}/lines`)
}

export function fetchPlanEvents(lineId: string) {
  return apiGet<Schemas['PlanEventResponse'][]>(`${PLAN_BASE}/lines/${lineId}/events`)
}

export function fetchPlanOutsource(lineId: string) {
  return apiGet<Schemas['PlanOutsourceResponse'][]>(`${PLAN_BASE}/lines/${lineId}/outsource`)
}

export function fetchPlanChanges(planId: string) {
  return apiGet<Schemas['PlanChangeResponse'][]>(`${PLAN_BASE}/plan-changes${buildQuery({ plan_id: planId })}`)
}

// ── 销售计划（M2，浏览器只读）──────────────────────────────────────────

const SALES_BASE = '/api/v1/production'

export function fetchSalesPlanHead(planId: string) {
  return apiGet<Schemas['SalesPlanHeadResponse']>(`${SALES_BASE}/sales-plans/${planId}`)
}

export function fetchSalesVersions(planId: string) {
  return apiGet<Schemas['SalesPlanHeadResponse'][]>(`${SALES_BASE}/sales-plans/${planId}/versions`)
}

export function fetchStockSnapshots(planMonth?: string) {
  return apiGet<Schemas['StockSnapshotResponse'][]>(
    `${SALES_BASE}/stock-snapshots${buildQuery({ plan_month: planMonth, page_size: 200 })}`,
  )
}

export function fetchSalesLines(planId: string) {
  return apiGet<Schemas['SalesLineResponse'][]>(`${SALES_BASE}/sales-plans/${planId}/lines`)
}

export function fetchSalesSummaries(planId: string) {
  return apiGet<Schemas['SalesSummaryResponse']>(`${SALES_BASE}/sales-plans/${planId}/summaries`)
}

export function fetchSalesValidation(planId: string) {
  return apiGet<Schemas['SalesValidationResponse']>(`${SALES_BASE}/sales-plans/${planId}/validation`)
}

export function fetchSalesDeliveryChanges(lineId: string) {
  return apiGet<Schemas['SalesDeliveryChangeResponse'][]>(
    `${SALES_BASE}/sales-lines/${lineId}/delivery-changes`,
  )
}

export function fetchPendingSalesDeliveries(planId?: string) {
  return apiGet<Schemas['PendingDeliveryItem'][]>(
    `${SALES_BASE}/sales-deliveries/pending${buildQuery({ plan_id: planId })}`,
  )
}

export function fetchOverdueSalesDeliveries(planId?: string) {
  return apiGet<Schemas['OverdueDeliveryItem'][]>(
    `${SALES_BASE}/sales-deliveries/overdue${buildQuery({ plan_id: planId })}`,
  )
}

// ── 销售衔接（M3，浏览器只读）─────────────────────────────────────────

export function fetchSalesGaps(planId: string) {
  return apiGet<Schemas['SalesGapItemResponse'][]>(
    `${SALES_BASE}/sales-gaps${buildQuery({ plan_id: planId })}`,
  )
}

export function fetchSalesAnalytics(planMonth: string) {
  const query = buildQuery({ plan_month: planMonth })
  return Promise.all([
    apiGet<Schemas['PlanAccuracyResponse']>(`${SALES_BASE}/analytics/plan-accuracy${query}`),
    apiGet<Schemas['CustomerStructureResponse']>(`${SALES_BASE}/analytics/customer-structure${query}`),
    apiGet<Schemas['CapacityUtilizationResponse']>(`${SALES_BASE}/analytics/capacity-utilization${query}`),
    apiGet<Schemas['DeliveryAchievementResponse']>(`${SALES_BASE}/analytics/delivery-achievement${query}`),
  ]).then(([accuracy, structure, utilization, delivery]) => ({ accuracy, structure, utilization, delivery }))
}
