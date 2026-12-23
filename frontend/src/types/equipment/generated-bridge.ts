/**
 * Equipment 模块 OpenAPI Generated Types 统一别名层
 *
 * 所有请求/响应契约直接绑定 `@/types/generated/schema`，禁止在此手写契约形状。
 */

import type { components, operations } from '../generated/schema'

// ============================================================================
// Request Types (from generated schema)
// ============================================================================

export type EquipmentCategoryCreate = components['schemas']['EquipmentCategoryCreate']
export type EquipmentCategoryUpdate = components['schemas']['EquipmentCategoryUpdate']
export type EquipmentCreate = components['schemas']['EquipmentCreate']
export type EquipmentUpdate = components['schemas']['EquipmentUpdate']
export type LocationCreate = components['schemas']['LocationCreate']
export type LocationUpdate = components['schemas']['LocationUpdate']
export type FailureCodeCreate = components['schemas']['FailureCodeCreate']
export type FailureCodeUpdate = components['schemas']['FailureCodeUpdate']
export type SparePartCreate = components['schemas']['SparePartCreate']
export type SparePartUpdate = components['schemas']['SparePartUpdate']
export type WorkOrderCreate = components['schemas']['WorkOrderCreate']
export type CreateWorkOrderInput = WorkOrderCreate
export type WorkOrderUpdate = components['schemas']['WorkOrderUpdate']
export type CalibrationPlanCreate = components['schemas']['CalibrationPlanCreate']
export type CalibrationPlanUpdate = components['schemas']['CalibrationPlanUpdate']
export type InspectionTemplateCreate = components['schemas']['InspectionTemplateCreate']
export type InspectionTemplateUpdate = components['schemas']['InspectionTemplateUpdate']
export type InspectionTemplateItemCreate = components['schemas']['InspectionTemplateItemCreate']
export type InspectionTemplateItemUpdate = components['schemas']['InspectionTemplateItemUpdate']

// ============================================================================
// Response Types (bound to generated schema)
// ============================================================================

export type EquipmentCategoryResponse = components['schemas']['EquipmentCategoryResponse']
export type EquipmentCategoryTree = components['schemas']['EquipmentCategoryTree']
export type LocationResponse = components['schemas']['LocationResponse']
export type LocationTree = components['schemas']['LocationTree']
export type EquipmentResponse = components['schemas']['EquipmentResponse']
export type FailureCodeResponse = components['schemas']['FailureCodeResponse']
export type SparePartResponse = components['schemas']['SparePartResponse']
export type WorkOrderResponse = components['schemas']['WorkOrderResponse']
export type CalibrationPlanResponse = components['schemas']['CalibrationPlanResponse']
export type CalibrationRecordResponse =
  components['schemas']['app__modules__equipment__schemas__calibration__CalibrationRecordResponse']
export type InspectionTemplateResponse = components['schemas']['InspectionTemplateResponse']
export type InspectionTemplateItemResponse = components['schemas']['InspectionTemplateItemResponse']
export type MaintenancePlanResponse = components['schemas']['MaintenancePlanResponse']
export type MaterialRecordResponse = components['schemas']['MaterialConsumeResponse'] & {
  spare_part_name?: string
  spare_part_code?: string
  spare_part_unit?: string
}
export type StockWarningResponse = components['schemas']['StockWarningResponse']
export type SparePartStockResponse = components['schemas']['StockResponse']
export type InspectionRecordItemResponse =
  components['schemas']['app__modules__equipment__schemas__inspection_template__InspectionRecordItem']

// ============================================================================
// Statistics & Supporting Response Types (bound to generated schema)
// ============================================================================

export type EquipmentStatistics = components['schemas']['EquipmentStatistics']
export type WorkOrderStatistics = components['schemas']['WorkOrderStatistics']
export type ClaimTimeoutConfig = components['schemas']['ClaimTimeoutConfig']
export type Maintainer = components['schemas']['MaintainerBrief'] & {
  id?: string
  employee_id?: string
}
export type WorkOrderImage = components['schemas']['WorkOrderImageResponse']
export type DepartmentOption = components['schemas']['EquipmentDepartmentOption']
export type EquipmentRole = components['schemas']['RoleResponse']

// ============================================================================
// List / Filter Types
// ============================================================================

export type { PaginatedResponse } from '@/types/common'

type QueryParams<T> = { [K in keyof T]: Exclude<T[K], null> }

export type EquipmentFilters = QueryParams<
  NonNullable<operations['get_equipments_api_v1_equipment_equipments_get']['parameters']['query']>
>

export type WorkOrderFilters = QueryParams<
  NonNullable<operations['list_work_orders_api_v1_equipment_maintenance_work_orders__get']['parameters']['query']>
> & {
  assignee_id?: string
  exclude_status?: string
}

export type SparePartFilters = QueryParams<
  NonNullable<operations['list_spare_parts_api_v1_equipment_spare_parts__get']['parameters']['query']>
> & {
  equipment_id?: string
  low_stock?: boolean
}

export type CalibrationPlanFilters = QueryParams<
  NonNullable<
    operations['list_calibration_plans_api_v1_equipment_maintenance_calibration_plans_get']['parameters']['query']
  >
> & {
  date_from?: string
  date_to?: string
}

export type CalibrationRecordFilters = QueryParams<
  NonNullable<
    operations['list_calibration_records_api_v1_equipment_maintenance_calibration_records_get']['parameters']['query']
  >
> & {
  calibration_type?: string
}

export type InspectionTemplateFilters = QueryParams<
  NonNullable<
    operations['list_inspection_templates_api_v1_equipment_maintenance_inspection_templates__get']['parameters']['query']
  >
>

export type MaintenancePlanFilters = QueryParams<
  NonNullable<operations['list_maintenance_plans_api_v1_equipment_maintenance_plans__get']['parameters']['query']>
> & {
  category_id?: string
  date_from?: string
  date_to?: string
}

// ============================================================================
// Paginated List Envelopes (UI/client helper shapes)
// ============================================================================

export interface EquipmentListResponse {
  items: EquipmentResponse[]
  total: number
  page: number
  page_size: number
}

export interface WorkOrderListResponse {
  items: WorkOrderResponse[]
  total: number
  page: number
  page_size: number
}

export interface SparePartListResponse {
  items: SparePartResponse[]
  total: number
  page: number
  page_size: number
}

export interface CalibrationPlanListResponse {
  items: CalibrationPlanResponse[]
  total: number
  page: number
  page_size: number
}

export interface EquipmentCalibrationRecordListResponse {
  items: CalibrationRecordResponse[]
  total: number
  page: number
  page_size: number
}

export interface MaintenancePlanListResponse {
  items: MaintenancePlanResponse[]
  total: number
  page: number
  page_size: number
}

export interface InspectionTemplateListResponse {
  items: InspectionTemplateResponse[]
  total: number
  page: number
  page_size: number
}

// ============================================================================
// Domain Aliases (for backward compatibility across consumers)
// ============================================================================

export type EquipmentCategory = EquipmentCategoryTree
export type Location = LocationTree
export type Equipment = EquipmentResponse
export type FailureCode = FailureCodeResponse
export type SparePart = SparePartResponse
export type WorkOrder = WorkOrderResponse
export type CalibrationPlan = CalibrationPlanResponse
export type CalibrationRecord = CalibrationRecordResponse
export type InspectionTemplate = InspectionTemplateResponse
export type InspectionTemplateItem = InspectionTemplateItemResponse
export type MaintenancePlan = MaintenancePlanResponse
export type MaterialRecord = MaterialRecordResponse
export type StockWarning = StockWarningResponse
export type InspectionRecordItem = InspectionRecordItemResponse

// ============================================================================
// Enum / Literal Aliases (derived from generated schema)
// ============================================================================

export type EquipmentStatus = components['schemas']['EquipmentResponse']['status']
export type WorkOrderStatus = components['schemas']['WorkOrderResponse']['status']
export type WorkOrderPriority = components['schemas']['WorkOrderResponse']['priority']
export type WorkOrderType = components['schemas']['WorkOrderResponse']['order_type']
export type CalibrationType = components['schemas']['CalibrationPlanResponse']['calibration_type']
export type CalibrationResult =
  components['schemas']['app__modules__equipment__schemas__calibration__CalibrationRecordResponse']['result']
export type CalibrationPlanStatus = components['schemas']['CalibrationPlanResponse']['status']
export type MaintenancePlanStatus = components['schemas']['MaintenancePlanResponse']['status']

// ============================================================================
// Input Type Aliases
// ============================================================================

export type CreateCategoryInput = EquipmentCategoryCreate
export type UpdateCategoryInput = EquipmentCategoryUpdate
export type CreateLocationInput = LocationCreate
export type UpdateLocationInput = LocationUpdate
export type CreateEquipmentInput = EquipmentCreate
export type UpdateEquipmentInput = EquipmentUpdate
export type CreateFailureCodeInput = FailureCodeCreate
export type UpdateFailureCodeInput = FailureCodeUpdate
export type UpdateWorkOrderInput = WorkOrderUpdate
export type AssignWorkOrderInput = components['schemas']['WorkOrderAssign']
export type CompleteWorkOrderInput = components['schemas']['WorkOrderComplete']
export type VerifyWorkOrderInput = components['schemas']['WorkOrderVerify']
export type CreateCalibrationPlanInput = CalibrationPlanCreate
export type UpdateCalibrationPlanInput = CalibrationPlanUpdate
export type CreateCalibrationRecordInput =
  components['schemas']['app__modules__equipment__schemas__calibration__CalibrationRecordCreate']
export type CreateSparePartInput = SparePartCreate
export type UpdateSparePartInput = SparePartUpdate
export type StockInboundInput = components['schemas']['StockInboundRequest']
export type StockAdjustInput = components['schemas']['StockAdjustRequest']
export type CreateMaintenancePlanInput = components['schemas']['MaintenancePlanCreate']
export type UpdateMaintenancePlanInput = components['schemas']['MaintenancePlanUpdate']
export type CreateInspectionTemplateInput = InspectionTemplateCreate
export type UpdateInspectionTemplateInput = InspectionTemplateUpdate
export type CreateInspectionTemplateItemInput = InspectionTemplateItemCreate
export type UpdateInspectionTemplateItemInput = InspectionTemplateItemUpdate
export type InspectionCompleteInput = components['schemas']['InspectionCompleteRequest']
export type MaterialConsumeInput = components['schemas']['MaterialConsumeRequest']
export type CreateRoleInput = components['schemas']['app__modules__equipment__schemas__personnel__RoleCreate']
export type UpdateRoleInput = components['schemas']['app__modules__equipment__schemas__personnel__RoleUpdate']
export type AddPersonnelInput = components['schemas']['PersonnelAddRequest']
export type AssignRolesInput = components['schemas']['PersonnelRoleAssign']
export type AssignCategoriesInput = components['schemas']['PersonnelCategoryAssign']
