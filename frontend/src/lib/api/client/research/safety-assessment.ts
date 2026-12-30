import { apiGet } from '@/lib/api/client'
import type { PollingJobState } from '@/hooks/usePollingJob'
import type { components, operations } from '@/types/generated/schema'

type Schemas = components['schemas']

type SafetyOverviewQuery = NonNullable<
  operations['get_overview_api_api_v1_research_safety_assessment_overview_get']['parameters']['query']
>
type RegulatoryHitsQuery = NonNullable<
  operations['list_regulatory_hits_api_api_v1_research_safety_assessment_regulatory_lists__list_id__hits_get']['parameters']['query']
>
type ReportExportsQuery = NonNullable<
  operations['list_report_exports_api_api_v1_research_safety_assessment_reports_exports_get']['parameters']['query']
>

const API_BASE = '/api/v1'
const SA_PREFIX = `${API_BASE}/research/safety-assessment`

export type SafetyOverviewParams = SafetyOverviewQuery

/**
 * 浏览器侧拉取项目总览（用于切换搜索词 / 风险等级后的重新取数）。
 * 筛选在后端完成，避免前端拿到全量数据再过滤。
 */
export async function fetchSafetyOverview(params: SafetyOverviewParams = {}): Promise<Schemas['OverviewResponse']> {
  const qs = new URLSearchParams()
  if (params.keyword) qs.set('keyword', params.keyword)
  if (params.grade) qs.set('grade', params.grade)
  const query = qs.toString()
  return apiGet<Schemas['OverviewResponse']>(`${SA_PREFIX}/overview${query ? `?${query}` : ''}`)
}

/** 反应相关的 SDS 文件列表（含解析状态与危害摘要） */
export async function fetchSdsList(reactionId: string): Promise<Schemas['SdsFileRead'][]> {
  return apiGet<Schemas['SdsFileRead'][]>(`${SA_PREFIX}/reactions/${reactionId}/sds`)
}

/** 反应详情快照：异步提取完成后刷新页面数据 */
export async function fetchReactionSnapshot(reactionId: string): Promise<Schemas['ReactionDetail']> {
  return apiGet<Schemas['ReactionDetail']>(`${SA_PREFIX}/reactions/${reactionId}`)
}

/** 四类法规清单 */
export async function fetchRegulatoryLists(): Promise<Schemas['RegulatoryListRead'][]> {
  return apiGet<Schemas['RegulatoryListRead'][]>(`${SA_PREFIX}/regulatory/lists`)
}

/** 清单条目分页（按 CAS 或名称搜索） */
export async function fetchRegulatoryHits(
  listId: string,
  params: RegulatoryHitsQuery = {},
): Promise<Schemas['RegulatoryHitPage']> {
  const qs = new URLSearchParams()
  if (params.keyword) qs.set('keyword', params.keyword)
  qs.set('page', String(params.page ?? 1))
  qs.set('page_size', String(params.page_size ?? 20))
  return apiGet<Schemas['RegulatoryHitPage']>(
    `${SA_PREFIX}/regulatory/lists/${listId}/hits?${qs.toString()}`,
  )
}

/** 历史导出报告（按反应或项目分页） */
export async function fetchReportExports(params: ReportExportsQuery = {}): Promise<Schemas['ReportExportPage']> {
  const query = new URLSearchParams()
  if (params.reaction_id) query.set('reaction_id', params.reaction_id)
  else if (params.project_id) query.set('project_id', params.project_id)
  query.set('page', String(params.page ?? 1))
  query.set('page_size', String(params.page_size ?? 20))
  return apiGet<Schemas['ReportExportPage']>(
    `${SA_PREFIX}/reports/exports?${query.toString()}`,
  )
}

/** 疑似重复物料（只提示，不自动合并） */
export async function fetchMaterialDuplicates(reactionId: string): Promise<Schemas['DuplicateGroupRead'][]> {
  return apiGet<Schemas['DuplicateGroupRead'][]>(`${SA_PREFIX}/reactions/${reactionId}/materials/duplicates`)
}

/** 轮询反应安全评估后台任务状态（配合 usePollingJob） */
export async function fetchSaBackgroundJob<T = Record<string, unknown>>(
  jobId: string,
): Promise<PollingJobState<T>> {
  const data = await apiGet<Schemas['AsyncJobState']>(`${SA_PREFIX}/background-jobs/${jobId}`)
  return data as PollingJobState<T>
}

/** 轮询一键评估任务（把 AssessmentJobStatus 适配成 usePollingJob 的通用状态） */
export async function fetchSaAssessmentJobForPolling(
  runId: string,
): Promise<PollingJobState<{ stage: string | null; grade: string | null }>> {
  const data = await apiGet<Schemas['AssessmentJobStatus']>(`${SA_PREFIX}/jobs/${runId}`)
  const status: 'running' | 'done' | 'failed' = data.finished ? (data.error ? 'failed' : 'done') : 'running'
  return {
    job_id: data.run_id,
    status,
    result: { stage: data.stage ?? null, grade: data.grade ?? null },
    error: data.error ?? null,
  }
}
