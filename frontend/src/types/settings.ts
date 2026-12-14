// Settings types
// API input types are aliased from generated schema for single-source-of-truth.

import type { components } from '@/types/generated/schema'

// Type aliases for generated types
export type FeishuConfig = components['schemas']['FeishuConfigResponse']
export type FeishuConfigUpsert = components['schemas']['FeishuConfigUpsert']
export type FeishuDiagnosticStep = components['schemas']['FeishuDiagnosticStep']
export type FeishuDiagnosticResult = components['schemas']['FeishuDiagnosticResult']

export type LLMConfig = components['schemas']['LLMConfigResponse']

export type LLMConfigFormData = components['schemas']['LLMConfigCreate']

export type LLMConfigUpdate = components['schemas']['LLMConfigUpdate']

// FeishuConfig (use generated type)

// FeishuConfigUpsert (use generated type)

// FeishuDiagnosticStep (use generated type)

// FeishuDiagnosticResult (use generated type)

// Owned by types/common.ts; re-exported so existing importers keep working.
export type { ApiResponse } from '@/types/common'
