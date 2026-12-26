// Settings types
// API input/output types are aliased from generated schema for single-source-of-truth.

import type { components } from '@/types/generated/schema'

export type FeishuConfig = components['schemas']['FeishuConfigResponse']
export type FeishuConfigUpsert = components['schemas']['FeishuConfigUpsert']
export type FeishuDiagnosticStep = components['schemas']['FeishuDiagnosticStep']
export type FeishuDiagnosticResult = components['schemas']['FeishuDiagnosticResult']

export type LLMConfig = components['schemas']['LLMConfigResponse']
export type LLMConfigFormData = components['schemas']['LLMConfigCreate']
export type LLMConfigUpdate = components['schemas']['LLMConfigUpdate']
export type LLMProbeModelsResponse = components['schemas']['LLMProbeModelsResponse']
export type LLMConfigReferenceItem = components['schemas']['LLMConfigReferenceItem']
export type LLMConfigReferencesResponse = components['schemas']['LLMConfigReferencesResponse']

export type PlatformSetting = components['schemas']['PlatformSettingResponse']
export type PlatformSettingCreate = components['schemas']['PlatformSettingCreate']
export type PlatformSettingUpdate = components['schemas']['PlatformSettingUpdate']
export type PlatformSettingBatchItem = components['schemas']['PlatformSettingBatchItem']
export type PlatformSettingBatchUpdate = components['schemas']['PlatformSettingBatchUpdate']
export type PlatformSettingBatchResult = components['schemas']['PlatformSettingBatchResult']

// Owned by types/common.ts; re-exported so existing importers keep working.
export type { ApiResponse } from '@/types/common'
