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
  APPROVED = 'approved',
  EXECUTING = 'executing',
  COMPLETED = 'completed',
}

export enum ProcessSpecStatus {
  DRAFT = 'draft',
  APPROVED = 'approved',
  EFFECTIVE = 'effective',
  ARCHIVED = 'archived',
}

export enum TaskStatus {
  PENDING = 'pending',
  ASSIGNED = 'assigned',
  IN_PROGRESS = 'in_progress',
  COMPLETED = 'completed',
}

export enum OperationType {
  MATERIAL_ADD = 'material_add',
  TRANSFER = 'transfer',
  SAMPLING = 'sampling',
  EQUIPMENT_CHECK = 'equipment_check',
  PARAMETER_RECORD = 'parameter_record',
  PACKAGING = 'packaging',
}

// 状态的颜色语义（tone）统一在 `@/lib/production/status-map`，此处只保留业务文案
export const PLAN_STATUS_OPTIONS = [
  { value: PlanStatus.DRAFT, label: '草稿' },
  { value: PlanStatus.APPROVED, label: '已批准' },
  { value: PlanStatus.EXECUTING, label: '执行中' },
  { value: PlanStatus.COMPLETED, label: '已完成' },
]

export const PROCESS_SPEC_STATUS_OPTIONS = [
  { value: ProcessSpecStatus.DRAFT, label: '草稿' },
  { value: ProcessSpecStatus.APPROVED, label: '已批准' },
  { value: ProcessSpecStatus.EFFECTIVE, label: '已生效' },
  { value: ProcessSpecStatus.ARCHIVED, label: '已归档' },
]

export const TASK_STATUS_OPTIONS = [
  { value: TaskStatus.PENDING, label: '待执行' },
  { value: TaskStatus.ASSIGNED, label: '已分配' },
  { value: TaskStatus.IN_PROGRESS, label: '执行中' },
  { value: TaskStatus.COMPLETED, label: '已完成' },
]

export const OPERATION_TYPE_OPTIONS = [
  { value: OperationType.MATERIAL_ADD, label: '投料' },
  { value: OperationType.TRANSFER, label: '转序' },
  { value: OperationType.SAMPLING, label: '取样' },
  { value: OperationType.EQUIPMENT_CHECK, label: '设备检查' },
  { value: OperationType.PARAMETER_RECORD, label: '参数记录' },
  { value: OperationType.PACKAGING, label: '包装' },
]

// ============ Batch Types ============

/** 响应体字段一律来自生成 schema；`status` 收窄成枚举，便于组件内做值比较与联动。 */
export type Batch = Omit<components['schemas']['BatchResponse'], 'status'> & { status: BatchStatus }

export type BatchMaterial = components['schemas']['BatchMaterialResponse']

export type BatchFormData = components['schemas']['BatchCreate']

export type BatchMaterialFormData = components['schemas']['BatchMaterialCreate']

// ============ ProductionPlan Types ============

export type ProductionPlan = Omit<components['schemas']['ProductionPlanResponse'], 'status'> & {
  status: PlanStatus
}

export type PlanTask = Omit<components['schemas']['PlanTaskResponse'], 'status'> & { status: TaskStatus }

export type ProductionPlanFormData = components['schemas']['ProductionPlanCreate']

export type PlanTaskFormData = components['schemas']['PlanTaskCreate']

// ============ ProcessSpec Types ============

export type ProcessSpec = Omit<components['schemas']['ProcessSpecResponse'], 'status'> & {
  status: ProcessSpecStatus
}

export type ProcessStep = components['schemas']['ProcessStepResponse']

export type ProcessParameter = components['schemas']['ProcessParameterResponse']

export type ProcessSpecFormData = components['schemas']['ProcessSpecCreate']

export type ProcessStepFormData = components['schemas']['ProcessStepCreate']

export type ProcessParameterFormData = components['schemas']['ProcessParameterCreate']

// ============ ProductionRecord Types ============

export type ProductionRecord = Omit<components['schemas']['ProductionRecordResponse'], 'operation_type'> & {
  operation_type: OperationType
}

export type ProductionRecordFormData = components['schemas']['ProductionRecordCreate']

// ============ MaterialBalance Types ============

export type MaterialBalance = components['schemas']['MaterialBalanceResponse']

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

export interface ProcessSpecQueryParams {
  page?: number
  page_size?: number
  status?: ProcessSpecStatus
  product_code?: string
}