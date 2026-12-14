/**
 * 培训：响应/请求契约全部来自 @/types/generated/schema。
 * 培训类型/方式收窄为本地 enum；records 保留精确类型。
 */

import type { Schemas, QueryOf } from './schema'
import type { TrainingType, TrainingMode } from './enums'

export type TrainingRecord = Schemas['TrainingRecordResponse']

export type SafetyTraining = Omit<
  Schemas['SafetyTrainingResponse'],
  'training_type' | 'training_mode' | 'records'
> & {
  training_type: TrainingType
  training_mode: TrainingMode
  records?: TrainingRecord[]
}

export type SafetyTrainingFormData = Omit<
  Schemas['SafetyTrainingCreate'],
  'training_type' | 'training_mode'
> & {
  training_type: TrainingType
  training_mode: TrainingMode
}

export type SafetyTrainingQueryParams = QueryOf<'/api/v1/safety/trainings', 'get'>

export type TrainingRecordFormData = Omit<Schemas['TrainingRecordCreate'], 'training_id'> & {
  training_id?: string
}
