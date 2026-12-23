/**
 * SOP AI 模块类型定义（绑定 OpenAPI Generated Types）
 */

import type { components, operations } from '@/types/generated/schema'

export type { PaginatedResponse, ApiResponse } from '@/types/common'

// ============ 配置与校验类型 ============

export type SopAiConfig = components['schemas']['SopAiConfigResponse']

export type CheckStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled'
export type CheckType = components['schemas']['CheckType']
export type FileType = 'doc' | 'docx' | 'pdf' | 'txt'
export type RiskLevel = 'high' | 'medium' | 'low'
export type ProblemType = 'duplicate' | 'conflict' | 'compliance' | 'format' | 'content'
export type HandleStatus = 'pending' | 'confirmed' | 'ignored' | 'fixed'

export type CheckProblem = NonNullable<components['schemas']['CheckRecordDetail']['problems']>[number]
export type CheckMain = components['schemas']['CheckMainResponse']
export type CheckMainDetail = Omit<components['schemas']['CheckRecordDetail'], 'problems'> & {
  problems: CheckProblem[]
}

// ============ 请求与响应类型 ============

export type SingleCheckRequest = components['schemas']['SingleCheckRequest']
export type BatchCheckRequest = components['schemas']['BatchCheckRequest']
export type ProblemHandleRequest = components['schemas']['ProblemHandleRequest']
export type CheckTaskResponse = components['schemas']['SingleCheckResponse']
export type BatchCheckResult = components['schemas']['BatchCheckResponse']

export type CheckRecordFilter = NonNullable<
  operations['list_records_api_v1_quality_sop_ai_records_get']['parameters']['query']
>

// ============ 定时任务类型（本地视图结构） ============

export interface ScheduledJob {
  job_id: string
  job_name: string
  cron_expression: string
  file_pattern: string
  enabled: boolean
  next_run_time?: string
  last_run_time?: string
  run_count: number
}
