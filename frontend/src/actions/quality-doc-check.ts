'use server'

import { uploadDocCheckFile as apiUploadDocCheckFile } from '@/lib/api/server/quality-doc-check-upload'
import type { components } from '@/types/generated/schema'

/** 上传待校验文档并登记元数据（文档预审用，经 Server Action 转发，满足 20MB 限制）。 */
export async function uploadDocCheckFileAction(
  formData: FormData,
): Promise<components['schemas']['DocCheckUploadApiResponse']> {
  return apiUploadDocCheckFile(formData)
}
