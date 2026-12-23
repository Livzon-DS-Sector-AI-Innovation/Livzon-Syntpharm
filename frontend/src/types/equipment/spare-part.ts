import type { components } from '@/types/generated/schema'
import type {
  SparePart as GeneratedSparePart,
  SparePartFilters as GeneratedSparePartFilters,
  SparePartListResponse as GeneratedSparePartListResponse,
  StockWarning as GeneratedStockWarning,
  SparePartStockResponse as GeneratedSparePartStockResponse,
} from './generated-bridge'

export type CreateSparePartInput = components['schemas']['SparePartCreate']
export type UpdateSparePartInput = components['schemas']['SparePartUpdate']
export type StockInboundInput = components['schemas']['StockInboundRequest']
export type StockAdjustInput = components['schemas']['StockAdjustRequest']

// ==================== 备件管理 ====================
export type SparePart = GeneratedSparePart
export type SparePartFilters = GeneratedSparePartFilters
export type SparePartListResponse = GeneratedSparePartListResponse
export type StockWarning = GeneratedStockWarning
export type SparePartStockResponse = GeneratedSparePartStockResponse
