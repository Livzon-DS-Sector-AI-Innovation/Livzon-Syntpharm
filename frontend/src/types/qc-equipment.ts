import type { components } from '@/types/generated/schema'

type Schemas = components['schemas']

export type QcEquipmentStatus = Schemas['QcEquipmentStatus']
export type QcEquipmentItem = Schemas['QcEquipmentItem']
export type QcEquipmentCreateInput = Schemas['QcEquipmentCreate']
export type QcEquipmentUpdateInput = Schemas['QcEquipmentUpdate']
export type QcEquipmentReactivateInput = Schemas['QcEquipmentReactivateRequest']
export type QcEquipmentScheduleInput = Schemas['QcEquipmentScheduleRequest']
export type QcEquipmentStatusSummary = Schemas['QcEquipmentStatusSummary']
export type QcEquipmentListPayload = Schemas['QcEquipmentListPayload']
export type QcEquipmentListResponse = Schemas['QcEquipmentListResponse']
export type QcEquipmentDetailResponse = Schemas['QcEquipmentDetailResponse']
export type QcEquipmentActionPayload = Schemas['QcEquipmentActionPayload']
export type QcEquipmentActionResponse = Schemas['QcEquipmentActionResponse']

export type QcCalibrationSideStats = Schemas['QcCalibrationSideStats']
export type QcCalibrationDashboardItem = Schemas['QcCalibrationDashboardItem']
export type QcCalibrationDashboardPayload = Schemas['QcCalibrationDashboardPayload']
export type QcCalibrationDashboardResponse = Schemas['QcCalibrationDashboardResponse']

export type QcImportBatchStatus = Schemas['QcImportBatchStatus']
export type QcImportBatchCreateResponse = Schemas['QcImportBatchCreateResponse']
export type QcImportBatchStatusResponse = Schemas['QcImportBatchStatusResponse']
export type QcImportConfirmInput = Schemas['QcImportConfirmRequest']
export type QcImportRowItem = Schemas['QcImportRowItem']
export type QcImportRowListResponse = Schemas['QcImportRowListResponse']

export type QcExportCreateInput = Schemas['QcExportCreateRequest']
export type QcExportTaskStatus = Schemas['QcExportTaskStatus']
export type QcExportTaskCreateResponse = Schemas['QcExportTaskCreateResponse']
export type QcExportTaskStatusResponse = Schemas['QcExportTaskStatusResponse']

export type QcReminderRecipientItem = Schemas['QcReminderRecipientItem']
export type QcReminderRecipientCreateInput = Schemas['QcReminderRecipientCreate']
export type QcReminderRecipientUpdateInput = Schemas['QcReminderRecipientUpdate']
export type QcReminderRecipientListResponse = Schemas['QcReminderRecipientListResponse']
export type QcReminderRecipientResponse = Schemas['QcReminderRecipientResponse']

export type QcReminderPushTarget = Schemas['QcReminderPushTarget']
export type QcReminderPushInput = Schemas['QcReminderPushRequest']
export type QcReminderPushResult = Schemas['QcReminderPushResult']
export type QcReminderPushResponse = Schemas['QcReminderPushResponse']
export type QcReminderLogItem = Schemas['QcReminderLogItem']
export type QcReminderLogListResponse = Schemas['QcReminderLogListResponse']

export type QcAuditFieldChange = Schemas['QcAuditFieldChange']
export type QcAuditLogItem = Schemas['QcAuditLogItem']
export type QcAuditLogListResponse = Schemas['QcAuditLogListResponse']

export type QcUserViewItem = Schemas['QcUserViewItem']
export type QcUserViewUpdateInput = Schemas['QcUserViewUpdate']
export type QcUserViewResponse = Schemas['QcUserViewResponse']

export type QcLocationNode = Schemas['QcLocationNode']
export type QcLocationTreeResponse = Schemas['QcLocationTreeResponse']

export type QcPaginationMeta = Schemas['PaginationMeta']

export interface QcEquipmentListQuery {
  keyword?: string
  include_retired?: boolean
  statuses?: string[]
  equipment_code?: string
  name?: string
  manufacturer?: string
  model_spec?: string
  serial_no?: string
  asset_no?: string
  ext_cal_agency?: string
  ext_cal_basis?: string
  int_cal_basis?: string
  team_dept_id?: string
  location_id?: string
  owner_user_id?: string
  need_ext_calibration?: boolean
  is_ext_physical_send?: boolean
  need_int_calibration?: boolean
  ext_due_state?: string
  int_due_state?: string
  commissioning_from?: string
  commissioning_to?: string
  ext_next_from?: string
  ext_next_to?: string
  int_next_from?: string
  int_next_to?: string
  sort_by?: string
  sort_order?: 'asc' | 'desc'
  page?: number
  page_size?: number
}

export interface QcDashboardQuery {
  cal_type: 'external' | 'internal'
  due_state?: string
  keyword?: string
  team_dept_id?: string
  is_ext_physical_send?: boolean
  page?: number
  page_size?: number
}
