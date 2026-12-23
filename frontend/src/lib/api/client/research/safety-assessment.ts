import { apiGet } from '@/lib/api/client'
import type {
  SaHazopGrid,
  SaOverviewResponse,
  SaReactionDetail,
  SaReportExportPage,
  SaRegulatoryHitPage,
  SaRegulatoryList,
  SaSdsFile,
} from '@/types/research/safety-assessment'

const API_BASE = '/api/v1'

export interface SafetyOverviewParams {
  keyword?: string
  grade?: string
}

/**
 * 浏览器侧拉取项目总览（用于切换搜索词 / 风险等级后的重新取数）。
 * 筛选在后端完成，避免前端拿到全量数据再过滤。
 */
export async function fetchSafetyOverview(params: SafetyOverviewParams = {}): Promise<SaOverviewResponse> {
  const qs = new URLSearchParams()
  if (params.keyword) qs.set('keyword', params.keyword)
  if (params.grade) qs.set('grade', params.grade)
  const query = qs.toString()
  return apiGet<SaOverviewResponse>(`${API_BASE}/research/safety-assessment/overview${query ? `?${query}` : ''}`)
}

/** 反应相关的 SDS 文件列表（含解析状态与危害摘要） */
export async function fetchSdsList(reactionId: string): Promise<SaSdsFile[]> {
  return apiGet<SaSdsFile[]>(`${API_BASE}/research/safety-assessment/reactions/${reactionId}/sds`)
}

/** 反应详情快照：异步提取后轮询物料是否增加 */
export async function fetchReactionSnapshot(reactionId: string): Promise<SaReactionDetail> {
  return apiGet<SaReactionDetail>(`${API_BASE}/research/safety-assessment/reactions/${reactionId}`)
}

/** 四类法规清单 */
export async function fetchRegulatoryLists(): Promise<SaRegulatoryList[]> {
  return apiGet<SaRegulatoryList[]>(`${API_BASE}/research/safety-assessment/regulatory/lists`)
}

/** 清单条目分页（按 CAS 或名称搜索） */
export async function fetchRegulatoryHits(
  listId: string,
  params: { keyword?: string; page?: number; pageSize?: number } = {},
): Promise<SaRegulatoryHitPage> {
  const qs = new URLSearchParams()
  if (params.keyword) qs.set('keyword', params.keyword)
  qs.set('page', String(params.page ?? 1))
  qs.set('page_size', String(params.pageSize ?? 20))
  return apiGet<SaRegulatoryHitPage>(
    `${API_BASE}/research/safety-assessment/regulatory/lists/${listId}/hits?${qs.toString()}`,
  )
}
/** 读取 HAZOP 网格（节点 + 偏差 + 三阶段） */
export async function fetchHazopGrid(reactionId: string): Promise<SaHazopGrid> {
  return apiGet<SaHazopGrid>(`${API_BASE}/research/safety-assessment/reactions/${reactionId}/hazop`)
}

/** 历史导出报告（按反应或项目分页） */
export async function fetchReportExports(params: {
  projectId?: string
  reactionId?: string
  page?: number
  pageSize?: number
}): Promise<SaReportExportPage> {
  const query = new URLSearchParams()
  if (params.reactionId) query.set('reaction_id', params.reactionId)
  else if (params.projectId) query.set('project_id', params.projectId)
  query.set('page', String(params.page ?? 1))
  query.set('page_size', String(params.pageSize ?? 20))
  return apiGet<SaReportExportPage>(
    `${API_BASE}/research/safety-assessment/reports/exports?${query.toString()}`,
  )
}
