'use server'

import { revalidatePath } from 'next/cache'
import {
  createDeliverable as createDeliverableApi,
  updateDeliverable as updateDeliverableApi,
  deleteDeliverable as deleteDeliverableApi,
  uploadDeliverableFile as uploadDeliverableFileApi,
  createDeliverableWithUpload as createDeliverableWithUploadApi,
} from '@/lib/api/server/research'

export async function createDeliverable(data: {
  project_id: string
  stage: string
  deliverable_type: string
  title: string
  status?: string
  version?: string
  content?: string
}) {
  const result = await createDeliverableApi(data)
  revalidatePath('/research/projects')
  return result
}

export async function updateDeliverable(id: string, data: {
  title?: string
  status?: string
  version?: string
  content?: string
}) {
  const result = await updateDeliverableApi(id, data)
  revalidatePath('/research/projects')
  return result
}

export async function deleteDeliverable(id: string) {
  await deleteDeliverableApi(id)
  revalidatePath('/research/projects')
}

export async function uploadDeliverableFile(deliverableId: string, formData: FormData) {
  const result = await uploadDeliverableFileApi(deliverableId, formData)
  revalidatePath('/research/projects')
  return result
}

/**
 * 创建交付物并上传附件（一步到位）。
 * 用于交付物尚未创建的场景：用户直接上传 PDF / Word 即生成一条交付物记录。
 */
export async function createDeliverableWithUpload(formData: FormData) {
  const result = await createDeliverableWithUploadApi(formData)
  revalidatePath('/research/projects')
  return result
}