import type { components } from '@/types/generated/schema'
import type {
  CalibrationPlan as GeneratedCalibrationPlan,
  CalibrationPlanFilters as GeneratedCalibrationPlanFilters,
  CalibrationPlanListResponse as GeneratedCalibrationPlanListResponse,
  CalibrationRecord as GeneratedCalibrationRecord,
  CalibrationRecordFilters as GeneratedCalibrationRecordFilters,
  EquipmentCalibrationRecordListResponse as GeneratedCalibrationRecordListResponse,
} from './generated-bridge'

export type CreateCalibrationPlanInput = components['schemas']['CalibrationPlanCreate']
export type UpdateCalibrationPlanInput = components['schemas']['CalibrationPlanUpdate']
export type CreateCalibrationRecordInput =
  components['schemas']['app__modules__equipment__schemas__calibration__CalibrationRecordCreate']

// ==================== 校准管理 ====================
export type CalibrationType = components['schemas']['CalibrationPlanResponse']['calibration_type']
export type CalibrationResult =
  components['schemas']['app__modules__equipment__schemas__calibration__CalibrationRecordResponse']['result']
export type CalibrationPlanStatus = components['schemas']['CalibrationPlanResponse']['status']

export type CalibrationPlan = GeneratedCalibrationPlan
export type CalibrationPlanFilters = GeneratedCalibrationPlanFilters
export type CalibrationPlanListResponse = GeneratedCalibrationPlanListResponse

export type CalibrationRecord = GeneratedCalibrationRecord
export type CalibrationRecordFilters = GeneratedCalibrationRecordFilters
export type EquipmentCalibrationRecordListResponse = GeneratedCalibrationRecordListResponse
