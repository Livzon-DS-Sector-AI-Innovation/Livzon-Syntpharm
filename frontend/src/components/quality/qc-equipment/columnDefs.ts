export interface QcColumnMeta {
  key: string
  label: string
  group: '基础信息' | '外部校准' | '内部校准'
  defaultWidth: number
  sortable?: boolean
}

export const QC_EQUIPMENT_COLUMNS: readonly QcColumnMeta[] = [
  { key: 'equipment_code', label: '设备编号', group: '基础信息', defaultWidth: 140, sortable: true },
  { key: 'name', label: '设备名称', group: '基础信息', defaultWidth: 180, sortable: true },
  { key: 'status', label: '设备状态', group: '基础信息', defaultWidth: 100, sortable: true },
  { key: 'team_name', label: '归属班组', group: '基础信息', defaultWidth: 140, sortable: true },
  { key: 'location_name', label: '存放位置', group: '基础信息', defaultWidth: 160, sortable: true },
  { key: 'owner_name', label: 'QC设备负责人', group: '基础信息', defaultWidth: 140, sortable: true },
  { key: 'manufacturer', label: '生产厂家', group: '基础信息', defaultWidth: 160, sortable: true },
  { key: 'model_spec', label: '规格型号', group: '基础信息', defaultWidth: 160, sortable: true },
  { key: 'serial_no', label: '出厂编号/序列号', group: '基础信息', defaultWidth: 150, sortable: true },
  { key: 'asset_no', label: '固定资产编号', group: '基础信息', defaultWidth: 140, sortable: true },
  { key: 'commissioning_date', label: '启用日期', group: '基础信息', defaultWidth: 120, sortable: true },
  { key: 'need_ext_calibration', label: '需要外校', group: '外部校准', defaultWidth: 96 },
  { key: 'is_ext_physical_send', label: '实物送外', group: '外部校准', defaultWidth: 96 },
  { key: 'ext_cal_cycle_months', label: '外校周期(月)', group: '外部校准', defaultWidth: 110, sortable: true },
  { key: 'last_ext_cal_date', label: '上次外部校准', group: '外部校准', defaultWidth: 125, sortable: true },
  { key: 'next_ext_cal_date', label: '下次外部校准', group: '外部校准', defaultWidth: 125, sortable: true },
  { key: 'ext_due_state', label: '外校到期状态', group: '外部校准', defaultWidth: 140 },
  { key: 'ext_cal_agency', label: '外部校准机构', group: '外部校准', defaultWidth: 180, sortable: true },
  { key: 'ext_cal_basis', label: '外部校准依据', group: '外部校准', defaultWidth: 200 },
  { key: 'ext_cal_params', label: '外部校准参数', group: '外部校准', defaultWidth: 180 },
  { key: 'ext_planned_cal_date', label: '外校计划日期', group: '外部校准', defaultWidth: 130, sortable: true },
  { key: 'need_int_calibration', label: '需要内校', group: '内部校准', defaultWidth: 96 },
  { key: 'int_cal_cycle_months', label: '内校周期(月)', group: '内部校准', defaultWidth: 110, sortable: true },
  { key: 'last_int_cal_date', label: '上次内部校准', group: '内部校准', defaultWidth: 125, sortable: true },
  { key: 'next_int_cal_date', label: '下次内部校准', group: '内部校准', defaultWidth: 125, sortable: true },
  { key: 'int_due_state', label: '内校到期状态', group: '内部校准', defaultWidth: 140 },
  { key: 'int_cal_basis', label: '内部校准依据', group: '内部校准', defaultWidth: 200 },
  { key: 'int_cal_params', label: '内部校准参数', group: '内部校准', defaultWidth: 180 },
  { key: 'int_planned_cal_date', label: '内校计划日期', group: '内部校准', defaultWidth: 130, sortable: true },
  { key: 'remarks', label: '备注', group: '基础信息', defaultWidth: 200 },
]

export const ALL_QC_COLUMN_KEYS: string[] = QC_EQUIPMENT_COLUMNS.map((c) => c.key)

export const STATUS_OPTIONS = [
  { value: 'normal', label: '正常', color: 'success' as const },
  { value: 'running', label: '运行', color: 'processing' as const },
  { value: 'maintenance', label: '维修', color: 'warning' as const },
  { value: 'retired', label: '退役', color: 'default' as const },
  { value: 'other', label: '其他', color: 'default' as const },
]

export const STATUS_META: Record<string, { label: string; color: string }> = Object.fromEntries(
  STATUS_OPTIONS.map((o) => [o.value, { label: o.label, color: o.color }]),
)

export const DUE_STATE_META: Record<string, { label: string; color: string }> = {
  overdue: { label: '已超期', color: 'error' },
  due_soon: { label: '即将到期', color: 'warning' },
  normal: { label: '正常', color: 'success' },
  not_required: { label: '免校', color: 'default' },
  unset: { label: '未设日期', color: 'default' },
}

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  create: '新增设备',
  update: '编辑信息',
  calibration_update: '更新校准时间',
  status_change: '变更状态',
  retire: '设备退役',
  reactivate: '重新启用',
  soft_delete: '管理员软删除',
  batch_import: '批量导入',
  export: '导出台账',
  schedule_marked: '标记已安排校准',
  reminder_pushed: '推送飞书提醒',
}

export const TRIGGER_TYPE_LABELS: Record<string, string> = {
  scheduled_due: '定时即将到期',
  scheduled_overdue: '定时超期催办',
  scheduled_planned_overdue: '计划逾期再催',
  manual_single: '手动单条推送',
  manual_batch: '手动批量推送',
}
