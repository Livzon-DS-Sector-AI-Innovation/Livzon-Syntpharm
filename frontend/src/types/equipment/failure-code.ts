import type { components } from '@/types/generated/schema'
import type { FailureCode as GeneratedFailureCode } from './generated-bridge'

export type CreateFailureCodeInput = components['schemas']['FailureCodeCreate']
export type UpdateFailureCodeInput = components['schemas']['FailureCodeUpdate']

// ==================== 故障代码 ====================
export type FailureCodeType = 'symptom' | 'cause' | 'action'
export type FailureCode = GeneratedFailureCode
