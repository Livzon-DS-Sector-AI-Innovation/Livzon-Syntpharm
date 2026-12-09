import { apiGet } from '@/lib/api/client'
import type { SaOverviewResponse, SaReactionDetail, SaSdsFile } from '@/types/research/safety-assessment'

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