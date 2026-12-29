import type { components } from '@/types/generated/schema'
import type {
  InspectionTemplate as GeneratedInspectionTemplate,
  InspectionTemplateItem as GeneratedInspectionTemplateItem,
  InspectionTemplateFilters as GeneratedInspectionTemplateFilters,
  InspectionTemplateListResponse as GeneratedInspectionTemplateListResponse,
  InspectionRecordItem as GeneratedInspectionRecordItem,
  InspectionCompleteInput as GeneratedInspectionCompleteInput,
} from './generated-bridge'

export type CreateInspectionTemplateInput = components['schemas']['InspectionTemplateCreate']
export type UpdateInspectionTemplateInput = components['schemas']['InspectionTemplateUpdate']
export type CreateInspectionTemplateItemInput = components['schemas']['InspectionTemplateItemCreate']
export type UpdateInspectionTemplateItemInput = components['schemas']['InspectionTemplateItemUpdate']

// ==================== 巡检模板 ====================
export type InspectionTemplate = GeneratedInspectionTemplate
export type InspectionTemplateItem = GeneratedInspectionTemplateItem
export type InspectionTemplateFilters = GeneratedInspectionTemplateFilters
export type InspectionTemplateListResponse = GeneratedInspectionTemplateListResponse
export type InspectionRecordItem = GeneratedInspectionRecordItem
export type InspectionCompleteInput = GeneratedInspectionCompleteInput
