import type { HttpHandler } from 'msw'
import type { components } from '@/types/generated/schema'
import type {
  Equipment,
  EquipmentCategory,
  InspectionTemplate,
  Location,
  SparePart,
} from '@/types/equipment/generated-bridge'
import { mockTypedGet, type RequestRecorder } from '../../utils/typed-msw'

export type EquipmentCategorySchema = EquipmentCategory
export type LocationSchema = Location
export type EquipmentSchema = Equipment
export type CalibrationPlanSchema = components['schemas']['CalibrationPlanResponse']
export type CalibrationRecordSchema = components['schemas']['CalibrationRecordResponse']
export type MaintenancePlanSchema = components['schemas']['MaintenancePlanResponse']
export type SparePartSchema = SparePart
export type WorkOrderSchema = components['schemas']['WorkOrderResponse']
export type InspectionTemplateSchema = InspectionTemplate
export type FailureCodeSchema = components['schemas']['FailureCodeResponse']

export function buildEquipment(overrides?: Partial<EquipmentSchema>): EquipmentSchema {
  return {
    id: 'eq-101',
    equipment_no: 'EQ-101-001',
    asset_no: 'FA-2026-001',
    tag_no: '101-R-001',
    name: '101反应釜',
    model: 'RF-5000L',
    manufacturer: '华东制药装备',
    serial_number: 'SN-001',
    category_id: 'cat-1',
    location_id: 'loc-1',
    department: '101合成车间',
    location_text: '101车间二层',
    status: '在用',
    commissioning_date: '2024-06-01',
    warranty_expiry: '2027-06-01',
    responsible_person: '王工',
    is_fixed_asset: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    ...overrides,
  } as EquipmentSchema
}

export function buildCalibrationPlan(
  overrides?: Partial<CalibrationPlanSchema>,
): CalibrationPlanSchema {
  return {
    id: 'cal-plan-1',
    equipment_id: 'eq-101',
    calibration_type: '外部检定',
    cycle_months: 12,
    last_calibration_date: '2026-01-10',
    next_calibration_date: '2027-01-10',
    responsible_person_id: 'user-1',
    responsible_person_name: '赵校准',
    status: '启用',
    remark: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    created_by: null,
    updated_by: null,
    ...overrides,
  }
}

export function buildCalibrationRecord(
  overrides?: Partial<CalibrationRecordSchema>,
): CalibrationRecordSchema {
  return {
    id: 'cal-rec-1',
    calibration_plan_id: 'cal-plan-1',
    equipment_id: 'eq-101',
    calibration_date: '2026-01-10',
    calibration_type: '外部检定',
    result: '合格',
    certificate_no: 'CERT-2026-001',
    calibrated_by: '省计量院',
    next_due_date: '2027-01-10',
    remark: null,
    created_at: '2026-01-10T00:00:00Z',
    updated_at: '2026-01-10T00:00:00Z',
    created_by: null,
    updated_by: null,
    ...overrides,
  }
}

export function buildMaintenancePlan(
  overrides?: Partial<MaintenancePlanSchema>,
): MaintenancePlanSchema {
  return {
    id: 'mp-1',
    equipment_id: 'eq-101',
    plan_name: '101反应釜月度保养',
    plan_type: '预防性维护',
    frequency: 1,
    frequency_unit: '月',
    last_maintenance_date: '2026-11-15',
    next_maintenance_date: '2026-12-15',
    responsible_person_id: 'user-1',
    responsible_person_name: '李维保',
    maintenance_content: '检查机械密封与减速机油位',
    status: '启用',
    remark: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    created_by: null,
    updated_by: null,
    ...overrides,
  }
}

export interface EquipmentMockFixtures {
  categories?: Record<string, unknown>[]
  locations?: Record<string, unknown>[]
  departments?: Record<string, unknown>[]
  equipments?: EquipmentSchema[]
  statistics?: Record<string, unknown>
  inspectionTemplates?: Record<string, unknown>[]
  inspectionTasks?: Record<string, unknown>[]
  inspectionRoutes?: Record<string, unknown>[]
  workOrders?: Record<string, unknown>[]
  workOrderStats?: Record<string, unknown>
  failureCodes?: FailureCodeSchema[]
  calibrationPlans?: CalibrationPlanSchema[]
  calibrationRecords?: CalibrationRecordSchema[]
  maintenancePlans?: MaintenancePlanSchema[]
  overduePlans?: MaintenancePlanSchema[]
  spareParts?: Record<string, unknown>[]
  stockWarnings?: Record<string, unknown>[]
}

/** Equipment 模块可复用类型化 MSW handlers，返回完整 API Response Envelope。 */
export function createEquipmentHandlers(
  recorder?: RequestRecorder,
  fixtures: EquipmentMockFixtures = {},
): HttpHandler[] {
  const categories = fixtures.categories ?? [
    { id: 'cat-1', code: 'CAT-R', name: '反应设备', parent_id: null, sort_order: 1, is_active: true, children: [] },
  ]
  const locations = fixtures.locations ?? [
    { id: 'loc-1', code: 'LOC-101', name: '101合成车间', parent_id: null, sort_order: 1, is_active: true, children: [] },
  ]
  const departments = fixtures.departments ?? [
    { name: '101合成车间', count: 12 },
  ]
  const equipments = fixtures.equipments ?? [buildEquipment()]
  const statistics = fixtures.statistics ?? {
    total: equipments.length,
    by_status: { '在用': equipments.length, '备用': 0, '维修中': 0, '停用': 0, '报废': 0 },
    by_category: { '反应设备': equipments.length },
    by_location: { '101合成车间': equipments.length },
  }
  const inspectionTemplates = fixtures.inspectionTemplates ?? [
    {
      id: 'tpl-1',
      name: '反应釜日常巡检模板',
      code: 'TPL-001',
      equipment_category_id: 'cat-1',
      description: '每日点检温度、压力、密封',
      is_active: true,
      items: [],
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
    },
  ]
  const inspectionTasks = fixtures.inspectionTasks ?? []
  const inspectionRoutes = fixtures.inspectionRoutes ?? []
  const workOrders = fixtures.workOrders ?? [
    {
      id: 'wo-1',
      work_order_no: 'WO-2026-001',
      equipment_id: 'eq-101',
      equipment_name: '101反应釜',
      asset_no: 'FA-2026-001',
      fault_description: '机械密封渗漏处理',
      order_type: '故障维修',
      priority: '高',
      status: '待处理',
      reported_at: '2026-12-20T08:00:00Z',
      actual_duration: null,
      created_at: '2026-12-20T08:00:00Z',
      updated_at: '2026-12-20T08:00:00Z',
    },
  ]
  const workOrderStats = fixtures.workOrderStats ?? {
    total: workOrders.length,
    pending: 1,
    in_progress: 0,
    completed: 0,
    by_status: { '待处理': 1 },
    by_priority: { '高': 1 },
    by_type: { '故障维修': 1 },
  }
  const failureCodes: FailureCodeSchema[] = fixtures.failureCodes ?? [
    {
      id: 'fc-1',
      code: 'SYM-01',
      name: '密封泄漏',
      description: '轴封滴漏',
      sort_order: 1,
      is_active: true,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
      created_by: null,
      updated_by: null,
    },
  ]
  const calibrationPlans = fixtures.calibrationPlans ?? [buildCalibrationPlan()]
  const calibrationRecords = fixtures.calibrationRecords ?? [buildCalibrationRecord()]
  const maintenancePlans = fixtures.maintenancePlans ?? [buildMaintenancePlan()]
  const overduePlans = fixtures.overduePlans ?? [buildMaintenancePlan({ id: 'mp-overdue', plan_name: '逾期保养计划A' })]
  const spareParts = fixtures.spareParts ?? [
    {
      id: 'sp-1',
      code: 'SP-SEAL-001',
      name: '204型机械密封件',
      category: '密封件',
      specification: 'DN80',
      unit: '套',
      default_supplier: '华东密封厂',
      current_qty: 3,
      min_qty: 5,
      max_qty: 20,
      unit_price: 420,
      location: 'A区-03货架',
      is_active: true,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
    },
  ]
  const stockWarnings = fixtures.stockWarnings ?? [
    {
      spare_part_id: 'sp-1',
      code: 'SP-SEAL-001',
      name: '204型机械密封件',
      current_qty: 3,
      min_qty: 5,
      shortage: 2,
      unit: '套',
    },
  ]

  return [
    // 待 #93 补全后端 response_model 后，ApiResponse 类端点将自动收口为具体 DTO 约束
    mockTypedGet('/api/v1/equipment/categories', () => ({ code: 200, message: 'success', data: categories }), recorder),
    mockTypedGet('/api/v1/equipment/locations', () => ({ code: 200, message: 'success', data: locations }), recorder),
    mockTypedGet('/api/v1/equipment/departments', () => ({ code: 200, message: 'success', data: departments }), recorder),
    mockTypedGet(
      '/api/v1/equipment/equipments',
      () => ({
        code: 200,
        message: 'success',
        data: equipments,
        meta: { page: 1, page_size: 20, total: equipments.length },
      }),
      recorder,
    ),
    mockTypedGet('/api/v1/equipment/equipments/statistics', () => ({ code: 200, message: 'success', data: statistics }), recorder),
    mockTypedGet(
      '/api/v1/equipment/maintenance/inspection-templates/',
      () => ({
        code: 200,
        message: 'success',
        data: inspectionTemplates,
        meta: { page: 1, page_size: 20, total: inspectionTemplates.length },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/equipment/inspection/tasks',
      () => ({
        code: 200,
        message: 'success',
        data: inspectionTasks,
        meta: { page: 1, page_size: 20, total: inspectionTasks.length },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/equipment/inspection/routes',
      () => ({
        code: 200,
        message: 'success',
        data: inspectionRoutes,
        meta: { page: 1, page_size: 20, total: inspectionRoutes.length },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/equipment/maintenance/work-orders/',
      () => ({
        code: 200,
        message: 'success',
        data: workOrders,
        meta: { page: 1, page_size: 20, total: workOrders.length },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/equipment/maintenance/work-orders/statistics',
      () => ({ code: 200, message: 'success', data: workOrderStats }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/equipment/maintenance/failure-codes/symptoms',
      () => ({ code: 200, message: 'success', data: failureCodes }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/equipment/maintenance/failure-codes/causes',
      () => ({ code: 200, message: 'success', data: failureCodes }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/equipment/maintenance/failure-codes/actions',
      () => ({ code: 200, message: 'success', data: failureCodes }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/equipment/maintenance/calibration/plans',
      () => ({
        code: 200,
        message: 'success',
        data: calibrationPlans,
        meta: { page: 1, page_size: 20, total: calibrationPlans.length },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/equipment/maintenance/calibration/records',
      () => ({
        code: 200,
        message: 'success',
        data: calibrationRecords,
        meta: { page: 1, page_size: 20, total: calibrationRecords.length },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/equipment/maintenance/plans/',
      () => ({
        code: 200,
        message: 'success',
        data: maintenancePlans,
        meta: { page: 1, page_size: 20, total: maintenancePlans.length },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/equipment/maintenance/plans/overdue',
      () => ({
        code: 200,
        message: 'success',
        data: overduePlans,
        meta: { page: 1, page_size: 20, total: overduePlans.length },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/equipment/maintenance/config/claim-timeout',
      () => ({ code: 200, message: 'success', data: { emergency: 15, high: 30, medium: 60, low: 120 } }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/equipment/spare-parts/',
      () => ({
        code: 200,
        message: 'success',
        data: spareParts,
        meta: { page: 1, page_size: 20, total: spareParts.length },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/equipment/spare-parts/stock/warnings',
      () => ({ code: 200, message: 'success', data: stockWarnings }),
      recorder,
    ),
  ]
}
