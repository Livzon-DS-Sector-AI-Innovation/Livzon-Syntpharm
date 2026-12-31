import type { components } from '@/types/generated/schema'

// ==================== 工单图片 ====================
export type WorkOrderImage = components['schemas']['WorkOrderImageResponse']

// ==================== 抢单超时配置 ====================
export type ClaimTimeoutConfig = components['schemas']['ClaimTimeoutConfig']
export type UpdateClaimTimeoutInput = components['schemas']['ClaimTimeoutUpdateRequest']

// ==================== 维修人员 ====================
export type Maintainer = components['schemas']['MaintainerBrief']

// ==================== 部门（供下拉选择） ====================
export type DepartmentOption = components['schemas']['EquipmentDepartmentOption']
