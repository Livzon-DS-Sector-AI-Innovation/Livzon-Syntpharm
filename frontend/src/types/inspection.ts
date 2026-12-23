import type { components, operations } from '@/types/generated/schema'

// ==================== 巡检枚举（派生自生成契约） ====================
export type InspectionTaskStatus = components['schemas']['InspectionTaskResponse']['status']
export type InspectionPlanType = components['schemas']['InspectionTaskResponse']['plan_type']
export type InspectionOverallResult = NonNullable<
  components['schemas']['InspectionTaskResponse']['overall_result']
>
export type CheckResult =
  components['schemas']['app__modules__equipment__schemas__inspection__InspectionRecordItem']['result']

// ==================== 巡检路线 ====================
export type InspectionRoute = components['schemas']['InspectionRouteResponse']
export type InspectionRouteDetail = components['schemas']['InspectionRouteDetailResponse']
export type CreateInspectionRouteInput = components['schemas']['InspectionRouteCreate']
export type UpdateInspectionRouteInput = components['schemas']['InspectionRouteUpdate']

// ==================== 路线地点配置 ====================
export type RouteLocation = components['schemas']['RouteLocationResponse']
export type RouteLocationsBatch = components['schemas']['RouteLocationsBatch']
export type RouteLocationItem = components['schemas']['RouteLocationItem']

export type InspectionRouteFilters = NonNullable<
  operations['list_routes_api_v1_equipment_inspection_routes_get']['parameters']['query']
>

export type InspectionRouteListResponse = {
  items: InspectionRoute[]
  total: number
  page: number
  page_size: number
}

// ==================== 巡检任务 ====================
export type InspectionTask = components['schemas']['InspectionTaskResponse']
export type CreateInspectionTaskInput = components['schemas']['InspectionTaskCreate']

export type InspectionTaskFilters = NonNullable<
  operations['list_tasks_api_v1_equipment_inspection_tasks_get']['parameters']['query']
>

export type InspectionTaskListResponse = {
  items: InspectionTask[]
  total: number
  page: number
  page_size: number
}

// ==================== 巡检执行 ====================
export type InspectionRecordItem =
  components['schemas']['app__modules__equipment__schemas__inspection__InspectionRecordItem']
export type EquipmentCheckResult = components['schemas']['EquipmentCheckResult']
export type InspectionRecord = components['schemas']['InspectionRecordResponse']

// ==================== 线路巡检提交 ====================
export type RouteCheckSubmitInput = components['schemas']['RouteCheckSubmit']

// ==================== 巡检照片 ====================
export type InspectionPhoto = components['schemas']['InspectionPhotoResponse']

// ==================== 历史记录 ====================
export type InspectionTaskDetail = components['schemas']['InspectionTaskDetailResponse']

export type InspectionHistoryFilters = NonNullable<
  operations['get_history_api_v1_equipment_inspection_history_get']['parameters']['query']
>

export type InspectionHistoryListResponse = {
  items: InspectionTask[]
  total: number
  page: number
  page_size: number
}

// ==================== 定时任务 ====================
export type InspectionRouteSchedule = components['schemas']['InspectionScheduleResponse']
export type CreateInspectionScheduleInput = components['schemas']['InspectionScheduleCreate']
export type UpdateInspectionScheduleInput = components['schemas']['InspectionScheduleUpdate']

// ==================== AI 分析 ====================
export type InspectionAIItemResult = components['schemas']['InspectionAIItemResult']
