/**
 * Research 模块类型定义（绑定 OpenAPI Generated Types）
 */

import type { components } from '@/types/generated/schema'

// 研发项目类型定义

export type ResearchProjectStage = '立项' | '研发中试' | '验证' | '注册' | '商业化'
export type ResearchProjectStatus = '进行中' | '已暂停' | '已完成' | '已终止'

export type ResearchProject = components['schemas']['ResearchProjectResponse']

export interface ResearchProjectFilters {
  stage?: ResearchProjectStage | ''
  status?: ResearchProjectStatus | ''
  keyword?: string
  page?: number
  page_size?: number
}

export interface ResearchProjectListResponse {
  items: ResearchProject[]
  total: number
  page: number
  page_size: number
}

export type ResearchProjectCreate = components['schemas']['ResearchProjectCreate']
export type ResearchProjectUpdate = components['schemas']['ResearchProjectUpdate']

// EDBO+ 贝叶斯优化类型定义

export interface EDBOOptimizeRequest {
  objectives: string[]
  objective_modes: ('max' | 'min')[]
  batch_size: number
}

export type EDBOOptimizeResponse = components['schemas']['EDBOOptimizeResponse']
