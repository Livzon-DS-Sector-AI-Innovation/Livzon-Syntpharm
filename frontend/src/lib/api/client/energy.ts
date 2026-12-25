import type { components, operations } from '@/types/generated/schema'
import type {
  EnergyOverviewData,
  CollectLogDetail,
  EnergyPlatform,
  AlertRule,
  AlertRecord,
  EnergyMonthlyRecord,
  EnergyWorkshop,
  MonthlySummary,
  SyncJobStatus,
  PaginatedResponse,
} from '@/types/energy'
import { apiGet, apiFetchPaginated } from '@/lib/api/client'

type EnergyOverviewQuery = operations['get_energy_overview_api_v1_energy_overview_get']['parameters']['query']
type AlertRuleListQuery = operations['list_alert_rules_api_v1_energy_alerts_rules_get']['parameters']['query']
type AlertRecordListQuery = operations['list_alert_records_api_v1_energy_alerts_records_get']['parameters']['query']
type MonthlyRecordListQuery = operations['list_monthly_records_api_v1_energy_monthly_get']['parameters']['query']
type WorkshopListQuery = operations['list_workshops_api_v1_energy_workshops_get']['parameters']['query']
type MonthlySummaryQuery = operations['get_monthly_summary_api_v1_energy_monthly_summary_get']['parameters']['query']

const API_BASE = '/api/v1'

// ═══════════════════════════════════════════════════════════
//  能源总览
// ═══════════════════════════════════════════════════════════

function buildQueryString(params?: Record<string, unknown>): string {
  if (!params) return ''
  const searchParams = new URLSearchParams()
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null) searchParams.set(k, String(v))
  })
  const qs = searchParams.toString()
  return qs ? `?${qs}` : ''
}

export async function fetchEnergyOverviewClient(
  params: EnergyOverviewQuery,
): Promise<EnergyOverviewData> {
  const query = buildQueryString(params as Record<string, unknown>)
  return apiGet<EnergyOverviewData>(`${API_BASE}/energy/overview${query}`)
}

export async function fetchCollectLogDetailClient(logId: string): Promise<CollectLogDetail> {
  return apiGet<CollectLogDetail>(`${API_BASE}/energy/collect/logs/${logId}/detail`)
}

export async function fetchPlatformsClient(): Promise<EnergyPlatform[]> {
  return apiGet<EnergyPlatform[]>(`${API_BASE}/energy/platforms`)
}

// ═══════════════════════════════════════════════════════════
//  预警规则
// ═══════════════════════════════════════════════════════════

export async function fetchAlertRules(params?: AlertRuleListQuery): Promise<PaginatedResponse<AlertRule>> {
  const query = buildQueryString(params as Record<string, unknown>)
  return apiFetchPaginated<AlertRule>(`${API_BASE}/energy/alerts/rules${query}`)
}

// ═══════════════════════════════════════════════════════════
//  预警记录
// ═══════════════════════════════════════════════════════════

export async function fetchAlertRecords(params?: AlertRecordListQuery): Promise<PaginatedResponse<AlertRecord>> {
  const query = buildQueryString(params as Record<string, unknown>)
  return apiFetchPaginated<AlertRecord>(`${API_BASE}/energy/alerts/records${query}`)
}

// ═══════════════════════════════════════════════════════════
//  月度记录
// ═══════════════════════════════════════════════════════════

export async function fetchMonthlyRecordsClient(params?: MonthlyRecordListQuery): Promise<PaginatedResponse<EnergyMonthlyRecord>> {
  const query = buildQueryString(params as Record<string, unknown>)
  return apiFetchPaginated<EnergyMonthlyRecord>(`${API_BASE}/energy/monthly${query}`)
}

export async function fetchWorkshopsClient(params?: WorkshopListQuery): Promise<EnergyWorkshop[]> {
  const query = buildQueryString(params as Record<string, unknown>)
  return apiGet<EnergyWorkshop[]>(`${API_BASE}/energy/workshops${query}`)
}

export async function fetchWorkshopsPageClient(params?: WorkshopListQuery): Promise<PaginatedResponse<EnergyWorkshop>> {
  const query = buildQueryString(params as Record<string, unknown>)
  return apiFetchPaginated<EnergyWorkshop>(`${API_BASE}/energy/workshops${query}`)
}

export async function fetchMonthlySummaryClient(params?: MonthlySummaryQuery): Promise<MonthlySummary> {
  const query = buildQueryString(params as Record<string, unknown>)
  return apiGet<MonthlySummary>(`${API_BASE}/energy/monthly/summary${query}`)
}

// ═══════════════════════════════════════════════════════════
//  异步导入任务状态
// ═══════════════════════════════════════════════════════════

/**
 * 查异步导入任务状态。`/sync/bitable*` 只回受理句柄，计数必须靠这里轮询（`D-48`）。
 * 任务状态存在后端进程内（`D-11`），重启即丢，因此 404 是「状态不可查」而不是「任务失败」。
 */
export async function fetchSyncJobClient(jobId: string): Promise<SyncJobStatus> {
  return apiGet<SyncJobStatus>(`${API_BASE}/energy/jobs/${jobId}`)
}

/** 轮询飞书表格月度能耗导入后台任务状态。 */
export async function fetchMonthlyFeishuImportJobClient(
  jobId: string,
): Promise<components['schemas']['FeishuImportJobState']> {
  return apiGet<components['schemas']['FeishuImportJobState']>(
    `${API_BASE}/energy/monthly/import-jobs/${jobId}`,
    { cache: 'no-store' },
  )
}

// ═══════════════════════════════════════════════════════════
//  单耗目标管理
// ═══════════════════════════════════════════════════════════

export type UnitConsumptionTarget = components['schemas']['UnitConsumptionTargetResponse']

export async function getTarget(
  workshopId: string,
  targetMonth: string
): Promise<UnitConsumptionTarget | null> {
  try {
    return await apiGet<UnitConsumptionTarget | null>(`${API_BASE}/energy/targets/${workshopId}/${targetMonth}`)
  } catch {
    return null
  }
}

// ═══════════════════════════════════════════════════════════
//  AI 分析（V2 - 支持单耗）
// ═══════════════════════════════════════════════════════════

export type AISuggestion = components['schemas']['AISuggestion']
export type AIAnalysisResult = components['schemas']['AIAnalysisResponse']

export type EnergyAiJobState = components['schemas']['EnergyAiJobState']

/** 轮询 AI 能耗分析任务状态。 */
export async function fetchEnergyAiJob(jobId: string): Promise<EnergyAiJobState> {
  return apiGet<EnergyAiJobState>(`${API_BASE}/energy/ai-analysis-v2/jobs/${jobId}`)
}