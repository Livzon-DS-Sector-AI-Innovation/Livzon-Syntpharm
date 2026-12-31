import { apiFetch, getApiBaseUrl } from '@/lib/api/server/base'
import type { components } from '@/types/generated/schema'
import type { WorkshopProductCreate } from '@/types/workshop-product'
import type { ProductCreateInput, ProductUpdateInput } from '@/types/product'

type S = components['schemas']

export async function createProduct(data: ProductCreateInput): Promise<S['ProductApiResponse']> {
  return apiFetch<S['ProductApiResponse']>(`${getApiBaseUrl()}/api/v1/production/products`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateProduct(id: string, data: ProductUpdateInput): Promise<S['ProductApiResponse']> {
  return apiFetch<S['ProductApiResponse']>(`${getApiBaseUrl()}/api/v1/production/products/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteProduct(id: string): Promise<S['app__shared__schemas__MessageApiResponse']> {
  return apiFetch<S['app__shared__schemas__MessageApiResponse']>(
    `${getApiBaseUrl()}/api/v1/production/products/${id}`,
    {
      method: 'DELETE',
    },
  )
}

export async function getProducts(): Promise<S['ProductListApiResponse']> {
  return apiFetch<S['ProductListApiResponse']>(`${getApiBaseUrl()}/api/v1/production/products`, {
    cache: 'no-store',
  })
}

export async function getProductsByWorkshop(workshop: string): Promise<S['ProductListApiResponse']> {
  return apiFetch<S['ProductListApiResponse']>(
    `${getApiBaseUrl()}/api/v1/production/products/workshop/${encodeURIComponent(workshop)}`,
    { cache: 'no-store' },
  )
}

export async function getProduct(productId: string): Promise<S['ProductApiResponse']> {
  return apiFetch<S['ProductApiResponse']>(`${getApiBaseUrl()}/api/v1/production/products/${productId}`, {
    cache: 'no-store',
  })
}

export async function createWorkshopProduct(data: WorkshopProductCreate): Promise<S['ProductApiResponse']> {
  return apiFetch<S['ProductApiResponse']>(`${getApiBaseUrl()}/api/v1/production/products`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}