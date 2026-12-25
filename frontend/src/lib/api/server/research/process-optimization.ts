import { apiFetchPaginated, getApiBaseUrl } from '@/lib/api/server/base'
import type { components, operations } from '@/types/generated/schema'

type ProcessOptimization = components['schemas']['OptimizationResponse']
type OptimizationFilters = NonNullable<
  operations['get_optimizations_api_v1_research_optimizations_get']['parameters']['query']
>

export async function fetchOptimizations(filters: OptimizationFilters = {}) {
  const params = new URLSearchParams()
  if (filters.project_id) params.set('project_id', filters.project_id)
  if (filters.status) params.set('status', filters.status)
  if (filters.page) params.set('page', String(filters.page))
  if (filters.page_size) params.set('page_size', String(filters.page_size))
  const qs = params.toString()
  return apiFetchPaginated<ProcessOptimization>(
    `${getApiBaseUrl()}/api/v1/research/optimizations${qs ? `?${qs}` : ''}`,
  )
}