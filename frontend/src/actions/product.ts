'use server'

import { revalidatePath } from 'next/cache'
import type { components } from '@/types/generated/schema'
import type { WorkshopProductCreate } from '@/types/workshop-product'
import type { ProductCreateInput, ProductUpdateInput } from '@/types/product'
import {
  createProduct as createProductApi,
  updateProduct as updateProductApi,
  deleteProduct as deleteProductApi,
  getProducts as getProductsApi,
  getProductsByWorkshop as getProductsByWorkshopApi,
  getProduct as getProductApi,
  createWorkshopProduct as createWorkshopProductApi,
} from '@/lib/api/server/product'

export async function createProduct(
  data: ProductCreateInput,
): Promise<components['schemas']['ProductApiResponse']> {
  const result = await createProductApi(data)
  revalidatePath('/production/products')
  return result
}

export async function updateProduct(
  id: string,
  data: ProductUpdateInput,
): Promise<components['schemas']['ProductApiResponse']> {
  const result = await updateProductApi(id, data)
  revalidatePath('/production/products')
  return result
}

export async function deleteProduct(
  id: string,
): Promise<components['schemas']['app__shared__schemas__MessageApiResponse']> {
  const result = await deleteProductApi(id)
  revalidatePath('/production/products')
  return result
}

export async function getProducts(): Promise<components['schemas']['ProductListApiResponse']> {
  return getProductsApi()
}

export async function getProductsByWorkshop(
  workshop: string,
): Promise<components['schemas']['ProductListApiResponse']> {
  return getProductsByWorkshopApi(workshop)
}

export async function getProduct(
  productId: string,
): Promise<components['schemas']['ProductApiResponse']> {
  return getProductApi(productId)
}

export async function createWorkshopProduct(
  data: WorkshopProductCreate,
): Promise<components['schemas']['ProductApiResponse']> {
  return createWorkshopProductApi(data)
}
