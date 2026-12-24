import { fetchApi } from '@/lib/api/client'
import type {
  ProductListResponse,
  ProductDetailResponse,
  SyncStatusResponse,
} from '@/types/product'

export async function fetchProducts(
  params?: {
    name?: string
    category?: string
    product_type?: string
    keyword?: string
    page?: number
    page_size?: number
  },
): Promise<ProductListResponse> {
  const searchParams = new URLSearchParams()
  if (params?.name) searchParams.set('name', params.name)
  if (params?.category) searchParams.set('category', params.category)
  if (params?.product_type) searchParams.set('product_type', params.product_type)
  if (params?.keyword) searchParams.set('keyword', params.keyword)
  searchParams.set('page', String(params?.page || 1))
  searchParams.set('page_size', String(params?.page_size || 20))

  const url = `/api/v1/product/products?${searchParams.toString()}`
  return fetchApi<ProductListResponse>(url, { cache: 'no-store' })
}

export async function fetchProductById(id: string): Promise<ProductDetailResponse> {
  return fetchApi<ProductDetailResponse>(`/api/v1/product/products/${id}`, {
    cache: 'no-store',
  })
}

export async function fetchProductSyncStatus(): Promise<SyncStatusResponse> {
  return fetchApi<SyncStatusResponse>('/api/v1/product/products/sync-status', {
    cache: 'no-store',
  })
}


