import type { components } from '@/types/generated/schema'
import type { ModuleInfo } from '@/types'
import { apiGet, apiGetWithMeta } from '@/lib/api/client'

type Schemas = components['schemas']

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

export function fetchPlanWorkshops(params?: { keyword?: string; block?: string }) {
  return fetchMasterList<Schemas['PlanWorkshopResponse']>('/plan-workshops', { ...params, page_size: 200 })
}

export function fetchPlanSteps(params?: { keyword?: string; product_id?: string }) {
  return fetchMasterList<Schemas['PlanStepResponse']>('/plan-steps', { ...params, page_size: 200 })
}

export function fetchPlanWorkshopSteps(params?: { workshop_id?: string }) {
  return fetchMasterList<Schemas['PlanWorkshopStepResponse']>('/plan-workshop-steps', {
    ...params,
    page_size: 200,
  })
}

export function fetchPlanStepLinks(params?: { upstream_step_id?: string }) {
  return fetchMasterList<Schemas['PlanStepLinkResponse']>('/plan-step-links', { ...params, page_size: 200 })
}

export function fetchProductCatalog(params?: { keyword?: string; standard?: string }) {
  return fetchMasterList<Schemas['ProductCatalogResponse']>('/product-catalog', { ...params, page_size: 200 })
}

export function fetchCustomers(params?: { keyword?: string; customer_type?: string }) {
  return fetchMasterList<Schemas['CustomerCatalogResponse']>('/customers', { ...params, page_size: 200 })
}

export function fetchSalespeople(params?: { keyword?: string }) {
  return fetchMasterList<Schemas['SalespersonResponse']>('/salespeople', { ...params, page_size: 200 })
}

export function fetchStepBatchSizes(params?: { workshop_id?: string; step_id?: string }) {
  return fetchMasterList<Schemas['StepBatchSizeResponse']>('/batch-sizes', { ...params, page_size: 200 })
}
