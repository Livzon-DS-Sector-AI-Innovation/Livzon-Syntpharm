/**
 * Safety module domain model types (ViewModels).
 * API 契约字段一律从 OpenAPI 生成类型派生（@/types/generated/schema），禁止手写，
 * 避免后端新增字段后前端静默丢失。仅枚举展示类型、查询参数、统计等前端私有结构手写。
 */

// ============ HazardReport Types ============

import type { components } from "@/types/generated/schema"
import type { QueryOf } from "./schema"
import { HazardType, HazardLevel } from "./enums"

type HazardReportApi = components["schemas"]["HazardReportResponse"]

/** 隐患详情（响应契约来自 OpenAPI；枚举字段收窄为本地 enum 以便选项渲染） */
export type {
  HazardReport,
  HazardReportFormData,
  HazardReportQueryParams,
  HazardStats,
  RectificationReplyRequest,
  VerifyLevelRequest,
  ConfirmCheckRequest,
} from './contracts'
