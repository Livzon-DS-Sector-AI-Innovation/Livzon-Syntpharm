// 上传写操作已迁至 Server Action（@/actions/quality-doc-check），本文件仅保留兼容转发入口。
// 浏览器端不再直接发起 POST 写请求，见 frontend/AGENTS.md「写操作必须用 Server Actions」。

import { uploadDocCheckFileAction } from '@/actions/quality-doc-check'
import type { ApiResponse } from '@/types/common'
import type { components } from '@/types/generated/schema'

/** 上传待校验文档并登记元数据（经 Server Action 转发）。 */
export async function uploadDocCheckFile<
  T = components['schemas']['DocCheckUploadResponse'],
>(formData: FormData): Promise<ApiResponse<T>> {
  const response = await uploadDocCheckFileAction(formData)
  return response as unknown as ApiResponse<T>
}
