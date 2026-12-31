import type { components } from '@/types/generated/schema'
import type {
  WorkOrder as GeneratedWorkOrder,
  WorkOrderFilters as GeneratedWorkOrderFilters,
  WorkOrderListResponse as GeneratedWorkOrderListResponse,
  WorkOrderStatistics as GeneratedWorkOrderStatistics,
} from './generated-bridge'

export type CreateWorkOrderInput = components['schemas']['WorkOrderCreate']
export type UpdateWorkOrderInput = components['schemas']['WorkOrderUpdate']
export type AssignWorkOrderInput = components['schemas']['WorkOrderAssign']
export type CompleteWorkOrderInput = components['schemas']['WorkOrderComplete']
export type VerifyWorkOrderInput = components['schemas']['WorkOrderVerify']

// ==================== 维修工单 ====================
export type WorkOrderType = components['schemas']['WorkOrderResponse']['order_type']
export type WorkOrderPriority = components['schemas']['WorkOrderResponse']['priority']
export type WorkOrderStatus = components['schemas']['WorkOrderResponse']['status']
export type VerificationResult = NonNullable<components['schemas']['WorkOrderResponse']['verification_result']>

export type WorkOrder = GeneratedWorkOrder
export type WorkOrderFilters = GeneratedWorkOrderFilters
export type WorkOrderListResponse = GeneratedWorkOrderListResponse
export type WorkOrderStatistics = GeneratedWorkOrderStatistics
