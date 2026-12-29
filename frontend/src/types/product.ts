import type { components } from '@/types/generated/schema'

/**
 * Product module TypeScript types（绑定 OpenAPI Generated Types）
 */

export type Product = components['schemas']['ProductResponse']
export type ProductCreateInput = components['schemas']['ProductCreate']
export type ProductUpdateInput = components['schemas']['ProductUpdate']
export type ProductListResponse = components['schemas']['ProductListApiResponse']
export type ProductDetailResponse = components['schemas']['ProductApiResponse']
export type SyncStatusResponse = components['schemas']['DataResponse_SyncStatusResponse_']
