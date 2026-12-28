import { apiGet, apiGetWithMeta } from '@/lib/api/client'
import type {
  EnvActivatedCarbonHistoryItem,
  EnvActivatedCarbonItem,
  EnvCarbonQueryParams,
  EnvDictionaryAliasItem,
  EnvFilterMeta,
  EnvHazardousWasteItem,
  EnvLdarQueryParams,
  EnvLdarRecordItem,
  EnvMonitoringPlanMatrixData,
  EnvMonitoringQueryParams,
  EnvMonitoringRecordItem,
  EnvNmhcSummaryData,
  EnvOverviewData,
  EnvPaginatedResult,
  EnvPaginationMeta,
  EnvPlanQueryParams,
  EnvReportBatchItem,
  EnvReportType,
  EnvWasteQueryParams,
  EnvWasteSyncStatusData,
  ModuleInfo,
} from '@/types/environment'

function buildQuery(params: Record<string, string | number | boolean | undefined | null>): string {
  const qs = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue
    qs.set(key, String(value))
  }
  const str = qs.toString()
  return str ? `?${str}` : ''
}

function toPaginated<T>(
  envelope: { data: T[]; meta?: EnvPaginationMeta | null },
  fallbackPage = 1,
  fallbackPageSize = 20,
): EnvPaginatedResult<T> {
  return {
    items: envelope.data ?? [],
    total: envelope.meta?.total ?? (envelope.data?.length ?? 0),
    page: envelope.meta?.page ?? fallbackPage,
    pageSize: envelope.meta?.page_size ?? fallbackPageSize,
  }
}

export async function fetchModuleInfo(): Promise<ModuleInfo> {
  return apiGet<ModuleInfo>('/api/v1/environment')
}

export async function fetchEnvironmentOverview(): Promise<EnvOverviewData> {
  return apiGet<EnvOverviewData>('/api/v1/environment/overview')
}

// ── 报告批次与原件 ─────────────────────────────────────────────────────────────

export async function fetchReportBatches(
  reportType?: EnvReportType,
  page = 1,
  pageSize = 20,
): Promise<EnvPaginatedResult<EnvReportBatchItem>> {
  const res = await apiGetWithMeta<EnvReportBatchItem[], EnvPaginationMeta>(
    `/api/v1/environment/reports/batches${buildQuery({ report_type: reportType, page, page_size: pageSize })}`,
  )
  return toPaginated(res, page, pageSize)
}

export async function fetchReportBatch(batchId: string): Promise<EnvReportBatchItem> {
  return apiGet<EnvReportBatchItem>(`/api/v1/environment/reports/batches/${batchId}`)
}

export function getReportDocumentFileUrl(docId: string): string {
  return `/api/v1/environment/reports/documents/${docId}/file`
}

// ── 废气 / 废水检测台账 & 非甲烷总烃 ────────────────────────────────────────────

export async function fetchMonitoringRecords(
  reportType: 'gas' | 'water',
  params: EnvMonitoringQueryParams = {},
): Promise<EnvPaginatedResult<EnvMonitoringRecordItem>> {
  const page = params.page ?? 1
  const pageSize = params.page_size ?? 20
  const res = await apiGetWithMeta<EnvMonitoringRecordItem[], EnvPaginationMeta>(
    `/api/v1/environment/${reportType}/records${buildQuery({ ...params, page, page_size: pageSize })}`,
  )
  return toPaginated(res, page, pageSize)
}

export async function fetchMonitoringFilterMeta(reportType: 'gas' | 'water'): Promise<EnvFilterMeta> {
  return apiGet<EnvFilterMeta>(`/api/v1/environment/${reportType}/filter-meta`)
}

export async function fetchNmhcSummary(year?: number, outletName?: string): Promise<EnvNmhcSummaryData> {
  return apiGet<EnvNmhcSummaryData>(
    `/api/v1/environment/gas/nmhc-summary${buildQuery({ year, outlet_name: outletName })}`,
  )
}

export function getMonitoringExportUrl(reportType: 'gas' | 'water', params: EnvMonitoringQueryParams = {}): string {
  return `/api/v1/environment/${reportType}/export${buildQuery({
    status: params.status,
    outlet_name: params.outlet_name,
    item_name: params.item_name,
    year: params.year,
    start_date: params.start_date,
    end_date: params.end_date,
    keyword: params.keyword,
  })}`
}

// ── LDAR 季度台账 ─────────────────────────────────────────────────────────────

export async function fetchLdarRecords(
  params: EnvLdarQueryParams = {},
): Promise<EnvPaginatedResult<EnvLdarRecordItem>> {
  const page = params.page ?? 1
  const pageSize = params.page_size ?? 20
  const res = await apiGetWithMeta<EnvLdarRecordItem[], EnvPaginationMeta>(
    `/api/v1/environment/ldar/records${buildQuery({ ...params, page, page_size: pageSize })}`,
  )
  return toPaginated(res, page, pageSize)
}

export function getLdarExportUrl(params: { year?: number; status?: string } = {}): string {
  return `/api/v1/environment/ldar/export${buildQuery(params)}`
}

// ── 统一别名标准字典 ───────────────────────────────────────────────────────────

export async function fetchDictionaryAliases(
  dictType?: string,
  keyword?: string,
  page = 1,
  pageSize = 200,
): Promise<EnvPaginatedResult<EnvDictionaryAliasItem>> {
  const res = await apiGetWithMeta<EnvDictionaryAliasItem[], EnvPaginationMeta>(
    `/api/v1/environment/dictionaries${buildQuery({ dict_type: dictType, keyword, page, page_size: pageSize })}`,
  )
  return toPaginated(res, page, pageSize)
}

// ── 危废入库台账 ───────────────────────────────────────────────────────────────

export async function fetchWasteRecords(
  params: EnvWasteQueryParams = {},
): Promise<EnvPaginatedResult<EnvHazardousWasteItem>> {
  const page = params.page ?? 1
  const pageSize = params.page_size ?? 20
  const res = await apiGetWithMeta<EnvHazardousWasteItem[], EnvPaginationMeta>(
    `/api/v1/environment/hazardous-waste/records${buildQuery({
      ...params,
      possible_duplicate_only: params.possible_duplicate_only ? 'true' : undefined,
      page,
      page_size: pageSize,
    })}`,
  )
  return toPaginated(res, page, pageSize)
}

export async function fetchWasteSyncStatus(): Promise<EnvWasteSyncStatusData> {
  return apiGet<EnvWasteSyncStatusData>('/api/v1/environment/hazardous-waste/sync-status')
}

export function getWasteExportUrl(params: EnvWasteQueryParams = {}): string {
  return `/api/v1/environment/hazardous-waste/export${buildQuery({
    status: params.status,
    workshop_code: params.workshop_code,
    start_date: params.start_date,
    end_date: params.end_date,
    keyword: params.keyword,
  })}`
}

// ── 活性炭换炭台账 ─────────────────────────────────────────────────────────────

export async function fetchCarbonRecords(
  params: EnvCarbonQueryParams = {},
): Promise<EnvPaginatedResult<EnvActivatedCarbonItem>> {
  const page = params.page ?? 1
  const pageSize = params.page_size ?? 20
  const res = await apiGetWithMeta<EnvActivatedCarbonItem[], EnvPaginationMeta>(
    `/api/v1/environment/activated-carbon/records${buildQuery({ ...params, page, page_size: pageSize })}`,
  )
  return toPaginated(res, page, pageSize)
}

export async function fetchCarbonHistories(recordId: string): Promise<EnvActivatedCarbonHistoryItem[]> {
  return apiGet<EnvActivatedCarbonHistoryItem[]>(`/api/v1/environment/activated-carbon/records/${recordId}/histories`)
}

export function getCarbonExportUrl(params: EnvCarbonQueryParams = {}): string {
  return `/api/v1/environment/activated-carbon/export${buildQuery({
    status: params.status,
    workshop_code: params.workshop_code,
    keyword: params.keyword,
  })}`
}

// ── 自行监测计划 ───────────────────────────────────────────────────────────────

export async function fetchMonitoringPlanMatrix(
  params: EnvPlanQueryParams = {},
): Promise<EnvMonitoringPlanMatrixData> {
  return apiGet<EnvMonitoringPlanMatrixData>(
    `/api/v1/environment/monitoring-plan/matrix${buildQuery({
      year: params.year,
      monitoring_type: params.monitoring_type,
      outlet_name: params.outlet_name,
      month: params.month,
      pending_only: params.pending_only ? 'true' : undefined,
    })}`,
  )
}

export function getMonitoringPlanTemplateUrl(): string {
  return '/api/v1/environment/monitoring-plan/template'
}

export function getMonitoringPlanPendingExportUrl(params: EnvPlanQueryParams = {}): string {
  return `/api/v1/environment/monitoring-plan/export-pending${buildQuery({
    year: params.year,
    monitoring_type: params.monitoring_type,
    outlet_name: params.outlet_name,
    month: params.month,
  })}`
}
