// production module TypeScript types

import type { components } from '@/types/generated/schema'

// ============ Enums ============

export enum BatchStatus {
  DRAFT = 'draft',
  RELEASED = 'released',
  IN_PROGRESS = 'in_progress',
  COMPLETED = 'completed',
  CANCELLED = 'cancelled',
}

export enum PlanStatus {
  DRAFT = 'draft',
  SUBMITTED = 'submitted',
  REVIEWED = 'reviewed',
  APPROVED = 'approved',
  EXECUTING = 'executing',
  COMPLETED = 'completed',
  CANCELLED = 'cancelled',
  SUPERSEDED = 'superseded',
}

export enum SalesPlanStatus {
  DRAFT = 'draft',
  SUBMITTED = 'submitted',
  APPROVED = 'approved',
  SUPERSEDED = 'superseded',
}

export enum TaskStatus {
  PENDING = 'pending',
  ASSIGNED = 'assigned',
  IN_PROGRESS = 'in_progress',
  COMPLETED = 'completed',
}

// 状态文案与颜色统一在 `@/lib/production/status-map`（BATCH / PLAN / TASK 三张字典，
// 需要下拉选项时用 `statusFilterOptions(map)`），此处不再重复定义 `*_STATUS_OPTIONS`，
// 避免同一份业务文案出现两处来源。

// ============ Batch Types ============

/** 响应体字段一律来自生成 schema；`status` 收窄成枚举，便于组件内做值比较与联动。 */
export type Batch = Omit<components['schemas']['BatchResponse'], 'status'> & { status: BatchStatus }

export type BatchMaterial = components['schemas']['BatchMaterialResponse']

export type BatchFormData = components['schemas']['BatchCreate']

export type BatchMaterialFormData = components['schemas']['BatchMaterialCreate']

// ============ ProductionPlan Types ============

export type ProductionPlan = components['schemas']['PlanHeadResponse']

export type ProductionPlanFormData = components['schemas']['PlanHeadCreate']

// ============ Query Parameters ============
// 后端把列表筛选参数声明为 FastAPI Query 参数，OpenAPI 不生成对应的请求模型，
// 因此这三组查询参数没有可引用的生成类型，保留手写并在 PR 说明中登记。

export interface BatchQueryParams {
  page?: number
  page_size?: number
  status?: BatchStatus
  product_code?: string
  batch_no?: string
  exclude_cancelled?: boolean
}

export interface PlanQueryParams {
  page?: number
  page_size?: number
  status?: PlanStatus
  plan_month?: string
}

// ============ Sales Plan Types（M2） ============

export type SalesPlan = components['schemas']['SalesPlanHeadResponse']

export type SalesPlanFormData = components['schemas']['SalesPlanHeadCreate']

export interface SalesPlanQueryParams {
  page?: number
  page_size?: number
  status?: SalesPlanStatus
  plan_month?: string
  keyword?: string
}
