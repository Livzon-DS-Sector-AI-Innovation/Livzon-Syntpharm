/**
 * Research 模块类型定义（绑定 OpenAPI Generated Types）
 */

import type { components, operations } from '@/types/generated/schema'
import type { PaginatedResponse } from '@/types/common'

// 研发项目类型定义

export type ResearchProjectStage = '立项' | '研发中试' | '验证' | '注册' | '商业化'
export type ResearchProjectStatus = '进行中' | '已暂停' | '已完成' | '已终止'

export type ResearchProject = components['schemas']['ResearchProjectResponse']

export type ResearchProjectFilters = NonNullable<
  operations['get_projects_api_v1_research_projects_get']['parameters']['query']
>

export type ResearchProjectListResponse = PaginatedResponse<ResearchProject>

export type ResearchProjectCreate = components['schemas']['ResearchProjectCreate']
export type ResearchProjectUpdate = components['schemas']['ResearchProjectUpdate']

// EDBO+ 贝叶斯优化类型定义

export type EDBOOptimizeResponse = components['schemas']['EDBOOptimizeResponse']
