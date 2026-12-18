/**
 * 风险作业报备：响应/请求契约全部来自 @/types/generated/schema。
 */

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

export type {
  SpecialOperationReport,
  SpecialOperationReportFormData,
  SpecialOperationReportQueryParams,
  SpecialOperationLedgerQueryParams,
  SpecialOperationLedgerStats,
  HazardRiskOption,
  DailyRiskReport,
  DailyRiskReportFormData,
  DailyRiskReportQueryParams,
} from './contracts'
