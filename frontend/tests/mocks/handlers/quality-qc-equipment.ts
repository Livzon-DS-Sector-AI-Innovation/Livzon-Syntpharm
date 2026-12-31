import { http, HttpResponse, type HttpHandler } from 'msw'
import type { components } from '@/types/generated/schema'
import { mockTypedGet, mockTypedPost, type RequestRecorder } from '../../utils/typed-msw'

type Schemas = components['schemas']

export const DEFAULT_QC_EQUIPMENTS: Schemas['QcEquipmentItem'][] = [
  {
    id: 'qc-eq-1',
    equipment_code: 'QC-011',
    name: '赛多利斯分析天平',
    manufacturer: 'Sartorius',
    model_spec: 'MSA225P',
    serial_no: 'SN-2026-001',
    asset_no: 'FA-001',
    commissioning_date: '2024-01-15',
    team_dept_id: 'dept-qc-1',
    team_name: '理化一班',
    location_id: 'loc-qc-1',
    location_name: '质检楼201天平室',
    owner_user_id: 'u-qc-owner',
    owner_name: '张三',
    status: 'normal',
    remarks: '十万分之一天平',
    need_ext_calibration: true,
    is_ext_physical_send: true,
    ext_cal_cycle_months: 12,
    last_ext_cal_date: '2025-05-01',
    next_ext_cal_date: '2026-05-01',
    ext_cal_agency: '广东省计量科学研究院',
    ext_cal_basis: 'JJG 1036-2022',
    ext_cal_params: '0.01mg~220g 示值误差',
    ext_planned_cal_date: null,
    ext_planned_note: null,
    ext_planned_by_name: null,
    ext_planned_at: null,
    need_int_calibration: true,
    int_cal_cycle_months: 3,
    last_int_cal_date: '2026-01-15',
    next_int_cal_date: '2026-04-15',
    int_cal_basis: 'SOP-QC-008',
    int_cal_params: '砝码核查点 10g/100g',
    int_planned_cal_date: '2026-04-10',
    int_planned_note: '已安排内校',
    int_planned_by_name: '张三',
    int_planned_at: '2026-04-01T08:00:00Z',
    ext_due_state: 'due_soon',
    ext_days_remaining: 25,
    ext_lead_days: 60,
    ext_planned_state: 'none',
    int_due_state: 'overdue',
    int_days_remaining: -2,
    int_lead_days: 30,
    int_planned_state: 'scheduled',
    can_edit: true,
    warnings: [],
    created_at: '2025-01-01T08:00:00Z',
    updated_at: '2026-04-01T08:00:00Z',
  },
  {
    id: 'qc-eq-2',
    equipment_code: 'QC-099',
    name: '老旧电导率仪',
    manufacturer: 'Mettler',
    model_spec: 'FE38',
    serial_no: 'SN-OLD-099',
    asset_no: null,
    commissioning_date: '2018-03-01',
    team_dept_id: 'dept-qc-1',
    team_name: '理化一班',
    location_id: 'loc-qc-1',
    location_name: '质检楼201天平室',
    owner_user_id: 'u-qc-owner',
    owner_name: '张三',
    status: 'retired',
    remarks: '已退役归档',
    need_ext_calibration: false,
    is_ext_physical_send: false,
    ext_cal_cycle_months: null,
    last_ext_cal_date: null,
    next_ext_cal_date: null,
    ext_cal_agency: null,
    ext_cal_basis: null,
    ext_cal_params: null,
    ext_planned_cal_date: null,
    ext_planned_note: null,
    ext_planned_by_name: null,
    ext_planned_at: null,
    need_int_calibration: false,
    int_cal_cycle_months: null,
    last_int_cal_date: null,
    next_int_cal_date: null,
    int_cal_basis: null,
    int_cal_params: null,
    int_planned_cal_date: null,
    int_planned_note: null,
    int_planned_by_name: null,
    int_planned_at: null,
    ext_due_state: 'not_required',
    ext_days_remaining: null,
    ext_lead_days: 30,
    ext_planned_state: 'none',
    int_due_state: 'not_required',
    int_days_remaining: null,
    int_lead_days: 30,
    int_planned_state: 'none',
    can_edit: false,
    warnings: [],
    created_at: '2025-01-01T08:00:00Z',
    updated_at: '2026-03-01T08:00:00Z',
  },
]

export const DEFAULT_QC_DASHBOARD_ITEMS: Schemas['QcCalibrationDashboardItem'][] = [
  {
    equipment_id: 'qc-eq-1',
    equipment_code: 'QC-011',
    name: '赛多利斯分析天平',
    status: 'normal',
    team_dept_id: 'dept-qc-1',
    team_name: '理化一班',
    location_name: '质检楼201天平室',
    owner_name: '张三',
    cal_type: 'external',
    is_ext_physical_send: true,
    cal_cycle_months: 12,
    last_cal_date: '2025-05-01',
    next_cal_date: '2026-05-01',
    cal_agency: '广东省计量科学研究院',
    cal_basis: 'JJG 1036-2022',
    cal_params: '0.01mg~220g 示值误差',
    due_state: 'due_soon',
    days_remaining: 25,
    lead_days: 60,
    planned_cal_date: null,
    planned_note: null,
    planned_by_name: null,
    planned_state: 'none',
    can_edit: true,
    can_schedule: true,
  },
]

export const DEFAULT_QC_AUDIT_LOGS: Schemas['QcAuditLogItem'][] = [
  {
    id: 'audit-1',
    equipment_id: 'qc-eq-1',
    equipment_code: 'QC-011',
    action: 'create',
    source: 'web',
    operator_id: 'u-qc-owner',
    operator_name: '张三',
    summary: '新增设备 QC-011（赛多利斯分析天平）',
    changed_fields: [{ field: 'status', label: '设备状态', old: null, new: 'normal' }],
    created_at: '2026-04-01T08:00:00Z',
  },
]

export const DEFAULT_QC_REMINDER_LOGS: Schemas['QcReminderLogItem'][] = [
  {
    id: 'rem-log-1',
    reminder_round_id: 'round-1',
    equipment_id: 'qc-eq-1',
    equipment_code: 'QC-011',
    equipment_name: '赛多利斯分析天平',
    cal_type: 'external',
    trigger_type: 'scheduled_due',
    due_date_snapshot: '2026-05-01',
    days_remaining: 25,
    recipient_user_id: 'u-qc-owner',
    recipient_name: '张三',
    status: 'sent',
    feishu_message_id: 'om_123',
    error_message: null,
    triggered_by_name: '系统定时任务',
    created_at: '2026-04-01T08:30:00Z',
  },
]

export interface QualityQcEquipmentHandlerOverrides {
  qcEquipments?: Schemas['QcEquipmentItem'][]
  qcDashboardItems?: Schemas['QcCalibrationDashboardItem'][]
  qcAuditLogs?: Schemas['QcAuditLogItem'][]
  qcReminderLogs?: Schemas['QcReminderLogItem'][]
}

export function createQualityQcEquipmentHandlers(
  recorder?: RequestRecorder,
  overrides: QualityQcEquipmentHandlerOverrides = {},
): HttpHandler[] {
  let allEquipments = [...(overrides.qcEquipments ?? DEFAULT_QC_EQUIPMENTS)]
  const dashItems = overrides.qcDashboardItems ?? DEFAULT_QC_DASHBOARD_ITEMS
  const auditLogs = overrides.qcAuditLogs ?? DEFAULT_QC_AUDIT_LOGS
  const reminderLogs = overrides.qcReminderLogs ?? DEFAULT_QC_REMINDER_LOGS

  // 批量导入有状态模拟（纯 MSW，用于验证上传 -> 校验通过 -> 二次确认 -> 轮询 completed -> 行列表刷新）
  let importStatus: 'validated' | 'importing' | 'completed' = 'validated'
  let importingPollCount = 0

  return [
    mockTypedGet(
      '/api/v1/quality/qc-equipment/equipments',
      ({ url }) => {
        const includeRetired = url.searchParams.get('include_retired') === 'true'
        const keyword = (url.searchParams.get('keyword') ?? '').trim().toLowerCase()
        const filtered = allEquipments.filter((e) => {
          if (!includeRetired && e.status === 'retired') return false
          if (keyword && !`${e.equipment_code} ${e.name}`.toLowerCase().includes(keyword)) {
            return false
          }
          return true
        })
        return {
          code: 200,
          message: 'success',
          data: {
            items: filtered,
            status_summary: {
              total_active: allEquipments.filter((e) => e.status !== 'retired').length,
              normal: allEquipments.filter((e) => e.status === 'normal').length,
              running: allEquipments.filter((e) => e.status === 'running').length,
              maintenance: allEquipments.filter((e) => e.status === 'maintenance').length,
              other: allEquipments.filter((e) => e.status === 'other').length,
              retired: allEquipments.filter((e) => e.status === 'retired').length,
            },
          },
          meta: {
            page: 1,
            page_size: 20,
            total: filtered.length,
            total_pages: 1,
          },
        }
      },
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/qc-equipment/dashboard',
      ({ url }) => {
        const calType: 'external' | 'internal' =
          url.searchParams.get('cal_type') === 'internal' ? 'internal' : 'external'
        const scopedItems = dashItems.map((item) => ({ ...item, cal_type: calType }))
        return {
          code: 200,
          message: 'success',
          data: {
            today: '2026-04-06',
            cal_type: calType,
            external_stats: {
              overdue: 0,
              due_soon: 1,
              normal: 0,
              unset: 0,
              planned: 0,
              plan_overdue: 0,
            },
            internal_stats: {
              overdue: 1,
              due_soon: 0,
              normal: 0,
              unset: 0,
              planned: 1,
              plan_overdue: 0,
            },
            config: {
              ext_remind_days: 30,
              ext_physical_remind_days: 60,
              int_remind_days: 30,
              reminder_enabled: true,
              daily_remind_time: '08:30',
              overdue_repeat_freq: 'weekly_mon',
            },
            items: scopedItems,
          },
          meta: {
            page: 1,
            page_size: 20,
            total: scopedItems.length,
            total_pages: 1,
          },
        }
      },
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/qc-equipment/view',
      () => ({
        code: 200,
        message: 'success',
        data: {
          visible_columns: [],
          column_widths: {},
          is_default: true,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/qc-equipment/locations',
      () => ({
        code: 200,
        message: 'success',
        data: [
          {
            id: 'loc-qc-1',
            name: '质检楼201天平室',
            code: 'QC-201',
            children: [],
          },
        ],
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/qc-equipment/equipments/{equipment_id}',
      ({ params }) => {
        const hit =
          allEquipments.find((e) => e.id === String(params.equipment_id)) ?? allEquipments[0]
        return {
          code: 200,
          message: 'success',
          data: hit,
        }
      },
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/qc-equipment/audit-logs',
      ({ url }) => {
        const page = Number(url.searchParams.get('page') ?? '1')
        const pageSize = Number(url.searchParams.get('page_size') ?? '20')
        return {
          code: 200,
          message: 'success',
          data: auditLogs,
          meta: {
            page,
            page_size: pageSize,
            total: auditLogs.length,
            total_pages: Math.max(1, Math.ceil(auditLogs.length / pageSize)),
          },
        }
      },
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/qc-equipment/reminders/logs',
      ({ url }) => {
        const page = Number(url.searchParams.get('page') ?? '1')
        const pageSize = Number(url.searchParams.get('page_size') ?? '20')
        return {
          code: 200,
          message: 'success',
          data: reminderLogs,
          meta: {
            page,
            page_size: pageSize,
            total: reminderLogs.length,
            total_pages: Math.max(1, Math.ceil(reminderLogs.length / pageSize)),
          },
        }
      },
      recorder,
    ),
    http.get('*/api/v1/quality/qc-equipment/template', ({ request }) => {
      const url = new URL(request.url)
      recorder?.requests.push({
        method: request.method,
        pathname: url.pathname,
        searchParams: url.searchParams,
      })
      return new HttpResponse(new Uint8Array([80, 75, 3, 4]), {
        status: 200,
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        },
      })
    }),
    mockTypedGet(
      '/api/v1/quality/qc-equipment/recipients',
      () => ({
        code: 200,
        message: 'success',
        data: [],
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/qc-equipment/settings',
      () => ({
        code: 200,
        message: 'success',
        data: {
          ext_remind_days: 30 as const,
          ext_physical_remind_days: 60 as const,
          int_remind_days: 30 as const,
          reminder_enabled: true,
          daily_remind_time: '09:00',
          overdue_repeat_freq: 'weekly_mon' as const,
          cycle_deviation_warn_days: 15,
        },
      }),
      recorder,
    ),
    mockTypedPost(
      '/api/v1/quality/qc-equipment/imports/upload',
      () => {
        importStatus = 'validated'
        importingPollCount = 0
        return {
          code: 200,
          message: 'success',
          data: {
            id: 'batch-1',
            file_name: 'qc-import.xlsx',
            status: 'validated',
            total_rows: 1,
            valid_rows: 1,
            warning_rows: 0,
            error_rows: 0,
            imported_rows: 0,
            error_message: null,
            created_by_name: '测试管理员',
            created_at: '2026-04-06T08:00:00Z',
          },
        }
      },
      recorder,
    ),
    mockTypedPost(
      '/api/v1/quality/qc-equipment/imports/{batch_id}/confirm',
      ({ params }) => {
        importStatus = 'importing'
        importingPollCount = 0
        return {
          code: 200,
          message: 'success',
          data: {
            id: String(params.batch_id ?? 'batch-1'),
            file_name: 'qc-import.xlsx',
            status: 'importing',
            total_rows: 1,
            valid_rows: 1,
            warning_rows: 0,
            error_rows: 0,
            imported_rows: 0,
            error_message: null,
            created_by_name: '测试管理员',
            created_at: '2026-04-06T08:00:00Z',
          },
        }
      },
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/qc-equipment/imports/{batch_id}',
      ({ params }) => {
        if (importStatus === 'importing') {
          importingPollCount += 1
          if (importingPollCount >= 1) {
            importStatus = 'completed'
          }
        }
        return {
          code: 200,
          message: 'success',
          data: {
            id: String(params.batch_id ?? 'batch-1'),
            file_name: 'qc-import.xlsx',
            status: importStatus,
            total_rows: 1,
            valid_rows: 1,
            warning_rows: 0,
            error_rows: 0,
            imported_rows: importStatus === 'completed' ? 1 : 0,
            error_message: null,
            created_by_name: '测试管理员',
            created_at: '2026-04-06T08:00:00Z',
          },
        }
      },
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/qc-equipment/imports/{batch_id}/rows',
      ({ url }) => {
        const statusParam = url.searchParams.get('status')
        const rowStatus = importStatus === 'completed' ? 'imported' : 'valid'
        const allRows: Schemas['QcImportRowItem'][] = [
          {
            id: 'row-1',
            row_no: 2,
            status: rowStatus,
            equipment_code: 'QC-NEW-01',
            equipment_name: '新导入电子天平',
            errors: [],
            warnings: [],
          },
        ]
        const filtered = statusParam ? allRows.filter((r) => r.status === statusParam) : allRows
        return {
          code: 200,
          message: 'success',
          data: filtered,
          meta: {
            page: 1,
            page_size: 10,
            total: filtered.length,
            total_pages: 1,
          },
        }
      },
      recorder,
    ),
    mockTypedPost(
      '/api/v1/quality/qc-equipment/exports',
      () => ({
        code: 200,
        message: 'success',
        data: {
          id: 'exp-1',
          mode: 'due_external',
          status: 'completed',
          file_name: 'qc-export.xlsx',
          row_count: 1,
          error_message: null,
          created_by_name: '测试管理员',
          created_at: '2026-04-06T08:00:00Z',
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/qc-equipment/exports/{export_id}',
      ({ params }) => ({
        code: 200,
        message: 'success',
        data: {
          id: String(params.export_id ?? 'exp-1'),
          mode: 'due_external',
          status: 'completed',
          file_name: 'qc-export.xlsx',
          row_count: 1,
          error_message: null,
          created_by_name: '测试管理员',
          created_at: '2026-04-06T08:00:00Z',
        },
      }),
      recorder,
    ),
    mockTypedPost(
      '/api/v1/quality/qc-equipment/equipments/batch-delete',
      async ({ request }) => {
        const body = (await request.json()) as Schemas['QcEquipmentBatchDeleteRequest']
        const uniqueIds = Array.from(new Set(body.equipment_ids ?? []))
        const targets = allEquipments.filter((e) => uniqueIds.includes(e.id))
        const deletedCodes = targets.map((e) => e.equipment_code).sort()
        allEquipments = allEquipments.filter((e) => !uniqueIds.includes(e.id))
        return {
          code: 200,
          message: `已软删除 ${deletedCodes.length} 台误录设备，编号已释放可复用`,
          data: {
            deleted_count: deletedCodes.length,
            deleted_codes: deletedCodes,
            message: `已软删除 ${deletedCodes.length} 台误录设备，编号已释放可复用`,
          },
        }
      },
      recorder,
    ),
    mockTypedPost(
      '/api/v1/quality/qc-equipment/equipments/{equipment_id}/calibration-record',
      () => ({
        code: 200,
        message: 'success',
        data: allEquipments[0],
      }),
      recorder,
    ),
  ]
}
