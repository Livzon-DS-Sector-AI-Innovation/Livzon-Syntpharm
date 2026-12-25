// ========== 仪器校准管理类型定义 ==========

import type { components, operations } from '@/types/generated/schema'

// ========== Enums（绑定后端生成枚举） ==========

export type InstrumentStatus = components['schemas']['InstrumentStatus']

export const InstrumentStatus = {
  DRAFT: 'draft',
  SUBMITTED: 'submitted',
  ADMIN_APPROVED: 'admin_approved',
  QA_APPROVED: 'qa_approved',
  ACTIVE: 'active',
  INACTIVE: 'inactive',
} as const satisfies Record<string, InstrumentStatus>

export const InstrumentStatusLabels: Record<InstrumentStatus, string> = {
  [InstrumentStatus.DRAFT]: '草稿',
  [InstrumentStatus.SUBMITTED]: '已提交',
  [InstrumentStatus.ADMIN_APPROVED]: '设备管理员已审核',
  [InstrumentStatus.QA_APPROVED]: 'QA已审核',
  [InstrumentStatus.ACTIVE]: '已启用',
  [InstrumentStatus.INACTIVE]: '已停用',
}

export const InstrumentStatusColors: Record<InstrumentStatus, string> = {
  [InstrumentStatus.DRAFT]: 'default',
  [InstrumentStatus.SUBMITTED]: 'processing',
  [InstrumentStatus.ADMIN_APPROVED]: 'processing',
  [InstrumentStatus.QA_APPROVED]: 'processing',
  [InstrumentStatus.ACTIVE]: 'success',
  [InstrumentStatus.INACTIVE]: 'default',
}

export type CalibrationMethod = components['schemas']['CalibrationMethod']

export const CalibrationMethod = {
  EXTERNAL: 'external',
  INTERNAL: 'internal',
} as const satisfies Record<string, CalibrationMethod>

export const CalibrationMethodLabels: Record<CalibrationMethod, string> = {
  [CalibrationMethod.EXTERNAL]: '外委校准',
  [CalibrationMethod.INTERNAL]: '内部校准',
}

export type CalibrationCycleUnit = components['schemas']['CalibrationCycleUnit']

export const CalibrationCycleUnit = {
  MONTH: 'month',
  YEAR: 'year',
} as const satisfies Record<string, CalibrationCycleUnit>

export const CalibrationCycleUnitLabels: Record<CalibrationCycleUnit, string> = {
  [CalibrationCycleUnit.MONTH]: '月',
  [CalibrationCycleUnit.YEAR]: '年',
}

export type IQStatus = components['schemas']['IQStatus']

export const IQStatus = {
  PENDING: 'pending',
  CONFIRMED: 'confirmed',
  NOT_REQUIRED: 'not_required',
} as const satisfies Record<string, IQStatus>

export const IQStatusLabels: Record<IQStatus, string> = {
  [IQStatus.PENDING]: '待确认',
  [IQStatus.CONFIRMED]: '已确认',
  [IQStatus.NOT_REQUIRED]: '不需要',
}

export const IQStatusColors: Record<IQStatus, string> = {
  [IQStatus.PENDING]: 'warning',
  [IQStatus.CONFIRMED]: 'success',
  [IQStatus.NOT_REQUIRED]: 'default',
}

export type OQStatus = components['schemas']['OQStatus']

export const OQStatus = {
  PENDING: 'pending',
  CONFIRMED: 'confirmed',
  NOT_REQUIRED: 'not_required',
} as const satisfies Record<string, OQStatus>

export const OQStatusLabels: Record<OQStatus, string> = {
  [OQStatus.PENDING]: '待确认',
  [OQStatus.CONFIRMED]: '已确认',
  [OQStatus.NOT_REQUIRED]: '不需要',
}

export const OQStatusColors: Record<OQStatus, string> = {
  [OQStatus.PENDING]: 'warning',
  [OQStatus.CONFIRMED]: 'success',
  [OQStatus.NOT_REQUIRED]: 'default',
}

export type InstrumentCategory = components['schemas']['InstrumentCategory']

export const InstrumentCategory = {
  PHYSICOCHEMICAL: 'physicochemical',
  CHROMATOGRAPHY: 'chromatography',
  MICROBIOLOGY: 'microbiology',
  BALANCE: 'balance',
  OVEN: 'oven',
  OTHER: 'other',
} as const satisfies Record<string, InstrumentCategory>

export const InstrumentCategoryLabels: Record<InstrumentCategory, string> = {
  [InstrumentCategory.PHYSICOCHEMICAL]: '理化',
  [InstrumentCategory.CHROMATOGRAPHY]: '色谱',
  [InstrumentCategory.MICROBIOLOGY]: '微生物',
  [InstrumentCategory.BALANCE]: '天平',
  [InstrumentCategory.OVEN]: '烘箱',
  [InstrumentCategory.OTHER]: '其他',
}

export type CalibrationResult = components['schemas']['CalibrationResult']

export const CalibrationResult = {
  QUALIFIED: 'qualified',
  UNQUALIFIED: 'unqualified',
  LIMITED: 'limited',
} as const satisfies Record<string, CalibrationResult>

export const CalibrationResultLabels: Record<CalibrationResult, string> = {
  [CalibrationResult.QUALIFIED]: '合格',
  [CalibrationResult.UNQUALIFIED]: '不合格',
  [CalibrationResult.LIMITED]: '限用',
}

export const CalibrationResultColors: Record<CalibrationResult, string> = {
  [CalibrationResult.QUALIFIED]: 'success',
  [CalibrationResult.UNQUALIFIED]: 'error',
  [CalibrationResult.LIMITED]: 'warning',
}

export type RecordStatus = components['schemas']['RecordStatus']

export const RecordStatus = {
  ACTIVE: 'active',
  DRAFT: 'draft',
  SUBMITTED: 'submitted',
  ADMIN_APPROVED: 'admin_approved',
  QA_APPROVED: 'qa_approved',
  COMPLETED: 'completed',
} as const satisfies Record<string, RecordStatus>

export const RecordStatusLabels: Record<RecordStatus, string> = {
  [RecordStatus.ACTIVE]: '已启用',
  [RecordStatus.DRAFT]: '草稿',
  [RecordStatus.SUBMITTED]: '已提交',
  [RecordStatus.ADMIN_APPROVED]: '设备管理员已审核',
  [RecordStatus.QA_APPROVED]: 'QA已审核',
  [RecordStatus.COMPLETED]: '已完成',
}

export const RecordStatusColors: Record<RecordStatus, string> = {
  [RecordStatus.ACTIVE]: 'success',
  [RecordStatus.DRAFT]: 'default',
  [RecordStatus.SUBMITTED]: 'processing',
  [RecordStatus.ADMIN_APPROVED]: 'processing',
  [RecordStatus.QA_APPROVED]: 'processing',
  [RecordStatus.COMPLETED]: 'success',
}

// ========== API 契约类型别名（绑定 OpenAPI Generated Types） ==========

export type Instrument = components['schemas']['InstrumentResponse']
export type InstrumentListItem = components['schemas']['InstrumentListRow']
export type InstrumentListResponse = components['schemas']['InstrumentListData']
export type InstrumentCreate = components['schemas']['InstrumentCreate']
export type InstrumentUpdate = components['schemas']['InstrumentUpdate']

export type CalibrationRule = components['schemas']['CalibrationRuleResponse']
export type CalibrationRuleCreate = components['schemas']['CalibrationRuleCreate']
export type CalibrationRuleUpdate = components['schemas']['CalibrationRuleUpdate']

export type CalibrationRecord =
  components['schemas']['app__modules__quality__qms__instrument_schemas__CalibrationRecordResponse']
export type CalibrationRecordListItem = components['schemas']['CalibrationRecordListItem']
export type CalibrationRecordListResponse = components['schemas']['CalibrationRecordListResponse']
export type CalibrationRecordCreate =
  components['schemas']['app__modules__quality__qms__instrument_schemas__CalibrationRecordCreate']
export type CalibrationRecordUpdate = components['schemas']['CalibrationRecordUpdate']

export type InstrumentFilter = NonNullable<
  operations['get_api_v1_quality_instrument_get']['parameters']['query']
>
export type CalibrationRecordFilter = NonNullable<
  operations['get_api_v1_quality_instrument_records_get']['parameters']['query']
>

export type AIRecognizedInstrumentInfo = components['schemas']['InstrumentRecognizeData']
export type UpcomingCalibrationPlanItem = components['schemas']['UpcomingCalibrationPlanItem']
export type UpcomingCalibrationRecord = components['schemas']['UpcomingCalibrationRecord']
export type UpcomingCalibrationResponse = components['schemas']['UpcomingCalibrationResponse']
export type ReminderResponse = components['schemas']['ReminderResponse']
export type RecordsForReminderResponse = components['schemas']['RecordsForReminderResponse']

export type ReminderConfig = components['schemas']['ReminderConfigResponse']
export type ReminderConfigListResponse = components['schemas']['ReminderConfigListResponse']
export type ReminderConfigCreate = components['schemas']['ReminderConfigCreate']
export type ReminderConfigUpdate = components['schemas']['ReminderConfigUpdate']
export type AutoTriggerResponse = components['schemas']['AutoTriggerResponse']
export type FeishuResolveUserData = components['schemas']['FeishuResolveUserData']
