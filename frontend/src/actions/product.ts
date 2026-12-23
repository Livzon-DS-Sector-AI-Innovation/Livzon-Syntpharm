'use server'

import { revalidatePath } from 'next/cache'
import type { components } from '@/types/generated/schema'
import type { WorkshopProductCreate } from '@/types/workshop-product'
import { ProductCreateInput, ProductUpdateInput } from '@/types/product'
import type { Product } from '@/types/product'
import {
  createProduct as createProductApi,
  updateProduct as updateProductApi,
  deleteProduct as deleteProductApi,
  getProducts as getProductsApi,
  getProductsByWorkshop as getProductsByWorkshopApi,
  getProduct as getProductApi,
  createWorkshopProduct as createWorkshopProductApi,
  syncProductsFromFeishu as syncProductsFromFeishuApi,
  syncProductToFeishu as syncProductToFeishuApi,
} from '@/lib/api/server/product'

export async function createProduct(data: ProductCreateInput): Promise<Record<string, unknown>> {
  const result = await createProductApi(data)
  revalidatePath('/production/products')
  return result as Record<string, unknown>
}

export async function updateProduct(id: string, data: ProductUpdateInput): Promise<Record<string, unknown>> {
  const result = await updateProductApi(id, data)
  revalidatePath('/production/products')
  return result as Record<string, unknown>
}

export async function deleteProduct(id: string): Promise<components['schemas']['app__shared__schemas__MessageApiResponse']> {
  const result = await deleteProductApi(id)
  revalidatePath('/production/products')
  return result
}

export async function getProducts(): Promise<components['schemas']['ProductListApiResponse']> {
  return getProductsApi()
}

export async function getProductsByWorkshop(workshop: string): Promise<components['schemas']['ProductListApiResponse']> {
  return getProductsByWorkshopApi(workshop)
}

export async function getProduct(
  productId: string,
): Promise<{ code: number; data?: Product | null; message?: string }> {
  // 信封字段由后端契约固定；这里只声明类型，调用点用 unwrapResponse 取 data
  return getProductApi(productId) as Promise<{ code: number; data?: Product | null; message?: string }>
}

export async function createWorkshopProduct(
  data: WorkshopProductCreate,
): Promise<components['schemas']['ProductApiResponse'] | components['schemas']['app__shared__schemas__MessageApiResponse']> {
  return createWorkshopProductApi(data)
}

export async function syncProductsFromFeishu(): Promise<{
  code: number
  message: string
  data: { created: number; updated: number; failed: number; total: number }
}> {
  const result = await syncProductsFromFeishuApi()
  revalidatePath('/product')
  return result as {
    code: number
    message: string
    data: { created: number; updated: number; failed: number; total: number }
  }
}

export async function syncProductToFeishu(id: string): Promise<{
  code: number
  message: string
  data: { feishu_record_id: string }
}> {
  const result = await syncProductToFeishuApi(id)
  revalidatePath('/product')
  return result as {
    code: number
    message: string
    data: { feishu_record_id: string }
  }
}
