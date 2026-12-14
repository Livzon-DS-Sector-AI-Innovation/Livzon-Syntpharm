/**
 * 风险作业报备：响应/请求契约全部来自 @/types/generated/schema。
 */

import type { Schemas, QueryOf } from './schema'

export enum ReportStatus {
  DRAFT = 'draft',
  SUBMITTED = 'submitted',
  APPROVED = 'approved',
  REJECTED = 'rejected',
}

export const REPORT_STATUS_OPTIONS = [
  { value: ReportStatus.DRAFT, label: '草稿', color: 'default' },
  { value: ReportStatus.SUBMITTED, label: '已提交', color: 'blue' },
  { value: ReportStatus.APPROVED, label: '已审批', color: 'green' },
  { value: ReportStatus.REJECTED, label: '已驳回', color: 'red' },
]

export const REPORT_TYPE_OPTIONS = [
  { value: 'regular', label: '常规作业', color: 'blue' },
  { value: 'non_regular', label: '非常规作业', color: 'orange' },
]

type ReportFormOverrides = {
  operation_type: string
  operation_level: string
}

export type SpecialOperationReport = Omit<
  Schemas['SpecialOperationReportResponse'],
  'operation_type' | 'operation_level'
> & {
  operation_type: string
  operation_level: string
}

export type SpecialOperationReportFormData = Omit<
  Schemas['SpecialOperationReportCreate'],
  keyof ReportFormOverrides
> &
  ReportFormOverrides

export type SpecialOperationReportQueryParams = QueryOf<'/api/v1/safety/special-operation-reports', 'get'>

export type SpecialOperationLedgerQueryParams = QueryOf<'/api/v1/safety/special-operation-reports', 'get'>

export type SpecialOperationLedgerStats = {
  operation_type: string
  count: number
  critical_count: number
}

/**
 * 危险源选项。后端该接口尚未声明 response_model，契约暂未进入 OpenAPI；
 * Commit 3 补齐后端模型后改为生成类型。
 */
export interface HazardRiskOption {
  id: string
  hazard_id_no: string
  department: string
  position: string
  specific_activity: string
  inherent_risk_level: string
  inherent_risk_label: string
  existing_engineering_controls?: string
  existing_management_controls?: string
  existing_ppe?: string
  existing_emergency_measures?: string
}

export type DailyRiskReport = Schemas['DailyRiskReportResponse']

export type DailyRiskReportFormData = Schemas['DailyRiskReportCreate']

export type DailyRiskReportQueryParams = QueryOf<'/api/v1/safety/daily-risk-reports', 'get'>
