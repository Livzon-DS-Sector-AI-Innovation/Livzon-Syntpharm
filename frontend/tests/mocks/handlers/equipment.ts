import type { HttpHandler } from 'msw'
import type { components } from '@/types/generated/schema'
import type {
  CalibrationRecordResponse,
  DepartmentOption,
  Equipment,
  EquipmentCategory,
  EquipmentStatistics,
  InspectionTemplate,
  Location,
  SparePart,
  StockWarningResponse,
  WorkOrderStatistics,
} from '@/types/equipment/generated-bridge'
import { mockTypedGet, type RequestRecorder } from '../../utils/typed-msw'

export type EquipmentCategorySchema = EquipmentCategory
export type LocationSchema = Location
export type EquipmentSchema = Equipment
export type CalibrationPlanSchema = components['schemas']['CalibrationPlanResponse']
export type CalibrationRecordSchema = CalibrationRecordResponse
export type MaintenancePlanSchema = components['schemas']['MaintenancePlanResponse']
export type SparePartSchema = SparePart
export type WorkOrderSchema = components['schemas']['WorkOrderResponse']
export type InspectionTemplateSchema = InspectionTemplate
export type FailureCodeSchema = components['schemas']['FailureCodeResponse']
export type InspectionTaskSchema = components['schemas']['InspectionTaskResponse']
export type InspectionRouteSchema = components['schemas']['InspectionRouteResponse']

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

export function buildWorkOrder(
  overrides?: Partial<WorkOrderSchema>,
): WorkOrderSchema {
  return {
    id: 'wo-1',
    work_order_no: 'WO-2026-001',
    equipment_id: 'eq-101',
    equipment_name: '101反应釜',
    order_type: '故障维修',
    priority: '高',
    status: '待处理',
    fault_symptom_id: null,
    fault_cause_id: null,
    fault_action_id: null,
    fault_description: '机械密封渗漏处理',
    reporter_id: null,
    assignee_id: null,
    verified_by: null,
    reported_at: '2026-12-20T08:00:00Z',
    assigned_at: null,
    started_at: null,
    completed_at: null,
    verified_at: null,
    verification_result: null,
    verification_remark: null,
    repair_detail: null,
    actual_duration: null,
    original_equipment_status: null,
    maintenance_plan_id: null,
    planned_start_date: null,
    checklist_template_id: null,
    check_result: null,
    spare_parts_cost: 0,
    created_at: '2026-12-20T08:00:00Z',
    updated_at: '2026-12-20T08:00:00Z',
    created_by: null,
    updated_by: null,
    ...overrides,
  }
}

export function buildInspectionTask(
  overrides?: Partial<InspectionTaskSchema>,
): InspectionTaskSchema {
  return {
    id: 'insp-task-1',
    task_no: 'IT-20261224-001',
    route_id: null,
    equipment_id: 'eq-101',
    equipment_ids: ['eq-101'],
    template_ids: ['tpl-1'],
    equipment_templates: { 'eq-101': ['tpl-1'] },
    plan_type: '设备巡检',
    assigned_to: null,
    planned_time: '2026-12-24T09:00:00Z',
    status: '待执行',
    overall_result: null,
    started_at: null,
    completed_at: null,
    closed_at: null,
    closure_remark: null,
    route_summary: null,
    created_at: '2026-12-24T08:00:00Z',
    updated_at: '2026-12-24T08:00:00Z',
    route_name: null,
    equipment_name: '101反应釜',
    equipment_no: 'EQ-101-001',
    assignee_name: '王巡检',
    equipment_count: 1,
    completed_count: 0,
    completed_equipment_ids: [],
    photo_count: 0,
    ...overrides,
  }
}

export function buildInspectionRoute(
  overrides?: Partial<InspectionRouteSchema>,
): InspectionRouteSchema {
  return {
    id: 'insp-route-1',
    name: '101合成车间日常巡检路线',
    description: '覆盖二层反应釜区域',
    is_active: true,
    location_count: 1,
    equipment_count: 1,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    created_by: null,
    updated_by: null,
    ...overrides,
  }
}

export interface EquipmentMockFixtures {
  categories?: EquipmentCategorySchema[]
  locations?: LocationSchema[]
  departments?: DepartmentOption[]
  equipments?: EquipmentSchema[]
  statistics?: EquipmentStatistics
  inspectionTemplates?: InspectionTemplateSchema[]
  inspectionTasks?: InspectionTaskSchema[]
  inspectionRoutes?: InspectionRouteSchema[]
  workOrders?: WorkOrderSchema[]
  workOrderStats?: WorkOrderStatistics
  failureCodes?: FailureCodeSchema[]
  calibrationPlans?: CalibrationPlanSchema[]
  calibrationRecords?: CalibrationRecordSchema[]
  maintenancePlans?: MaintenancePlanSchema[]
  overduePlans?: MaintenancePlanSchema[]
  spareParts?: SparePartSchema[]
  stockWarnings?: StockWarningResponse[]
}

/** Equipment 模块可复用类型化 MSW handlers，返回完整 API Response Envelope。 */
export function createEquipmentHandlers(
  recorder?: RequestRecorder,
  fixtures: EquipmentMockFixtures = {},
): HttpHandler[] {
  const categories: EquipmentCategorySchema[] = fixtures.categories ?? [
    {
      id: 'cat-1',
      code: 'CAT-R',
      name: '反应设备',
      parent_id: null,
      description: null,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
      created_by: null,
      updated_by: null,
      children: [],
    },
  ]
  const locations: LocationSchema[] = fixtures.locations ?? [
    {
      id: 'loc-1',
      code: 'LOC-101',
      name: '101合成车间',
      parent_id: null,
      description: null,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
      created_by: null,
      updated_by: null,
      children: [],
    },
  ]
  const departments: DepartmentOption[] = fixtures.departments ?? [
    { id: 'dept-101', name: '101合成车间' },
  ]
  const equipments = fixtures.equipments ?? [buildEquipment()]
  const statistics: EquipmentStatistics = fixtures.statistics ?? {
    total: equipments.length,
    by_status: { '在用': equipments.length, '备用': 0, '维修中': 0, '停用': 0, '报废': 0 },
    by_category: { '反应设备': equipments.length },
    by_location: { '101合成车间': equipments.length },
  }
  const inspectionTemplates: InspectionTemplateSchema[] = fixtures.inspectionTemplates ?? [
    {
      id: 'tpl-1',
      name: '反应釜日常巡检模板',
      equipment_category_id: 'cat-1',
      description: '每日点检温度、压力、密封',
      is_active: true,
      items_count: 0,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
      created_by: null,
      updated_by: null,
    },
  ]
  const inspectionTasks: InspectionTaskSchema[] = fixtures.inspectionTasks ?? [buildInspectionTask()]
  const inspectionRoutes: InspectionRouteSchema[] = fixtures.inspectionRoutes ?? [buildInspectionRoute()]
  const workOrders: WorkOrderSchema[] = fixtures.workOrders ?? [buildWorkOrder()]
  const workOrderStats: WorkOrderStatistics = fixtures.workOrderStats ?? {
    total: workOrders.length,
    by_status: workOrders.reduce<Record<string, number>>((acc, item) => {
      acc[item.status] = (acc[item.status] ?? 0) + 1
      return acc
    }, {}),
    by_priority: workOrders.reduce<Record<string, number>>((acc, item) => {
      acc[item.priority] = (acc[item.priority] ?? 0) + 1
      return acc
    }, {}),
    by_type: workOrders.reduce<Record<string, number>>((acc, item) => {
      acc[item.order_type] = (acc[item.order_type] ?? 0) + 1
      return acc
    }, {}),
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
  const defaultSparePart: SparePartSchema = {
    id: 'sp-1',
    code: 'SP-SEAL-001',
    name: '204型机械密封件',
    category: '密封件',
    specification: 'DN80',
    unit: '套',
    default_supplier: '华东密封厂',
    unit_price: 420,
    is_active: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    created_by: null,
    updated_by: null,
  }
  const spareParts: SparePartSchema[] = fixtures.spareParts ?? [defaultSparePart]
  const stockWarnings: StockWarningResponse[] = fixtures.stockWarnings ?? [
    {
      spare_part: defaultSparePart,
      stock: {
        id: 'stk-1',
        spare_part_id: 'sp-1',
        warehouse_location: 'A区-03货架',
        current_qty: 3,
        safety_qty: 5,
        min_order_qty: 10,
      },
      shortage: 2,
    },
  ]

  return [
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
