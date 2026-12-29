/**
 * 原料报告单类型定义（绑定 OpenAPI Generated Types）
 */

import type { components } from '@/types/generated/schema'

// ============ 模板相关类型 ============

/** UI 表格列编辑器配置（本地表单结构） */
export interface TemplateColumnConfig {
  key: string
  label: string
  type: 'text' | 'number' | 'date' | 'select'
  width?: number
  required?: boolean
  options?: { label: string; value: string }[]
}

export type TemplateUpdate = components['schemas']['TemplateUpdate']
export type TemplateResponse = Omit<components['schemas']['TemplateResponse'], 'table_fields'> & {
  table_fields: { columns?: TemplateColumnConfig[] }
}
export type TemplateListItem = components['schemas']['TemplateListItem']

// ============ 报告单相关类型 ============

export type ReportCreate = components['schemas']['ReportCreate']
export type ReportUpdate = components['schemas']['ReportUpdate']
export type ReportItemData = components['schemas']['ReportItemData']
export type ReportItemsBatchSave = components['schemas']['ReportItemsBatchSave']
export type ReportResponse = components['schemas']['ReportResponse']
export type ReportDetailResponse = Omit<components['schemas']['ReportDetailResponse'], 'template' | 'items'> & {
  template?: TemplateResponse | null
  items: Record<string, unknown>[]
}
export type ReportListItem = components['schemas']['ReportListItem']
export type ReportStatistics = components['schemas']['ReportStatistics']

// ============ 状态映射 ============

export const reportStatusLabels: Record<string, string> = {
  draft: '草稿',
  completed: '已完成',
  approved: '已审批',
  archived: '已归档',
}

export const reportStatusColors: Record<string, string> = {
  draft: 'default',
  completed: 'processing',
  approved: 'success',
  archived: 'warning',
}
