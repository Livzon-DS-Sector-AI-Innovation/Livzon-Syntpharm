import type { components } from '@/types/generated/schema'
import type { MaterialRecord as GeneratedMaterialRecord } from './generated-bridge'

// ==================== 物料领用 ====================
export type MaterialConsumeItem = components['schemas']['MaterialConsumeItem'] & {
  remark?: string
}

export type MaterialConsumeInput = components['schemas']['MaterialConsumeRequest']

export type MaterialRecord = GeneratedMaterialRecord
