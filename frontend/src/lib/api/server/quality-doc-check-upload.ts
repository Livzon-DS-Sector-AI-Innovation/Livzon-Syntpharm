import type { components } from '@/types/generated/schema'
import { apiFetch, getApiBaseUrl } from './base'

/** 上传待校验文档并登记元数据（服务端通道，自动注入会话认证与来源页面上下文）。 */
export async function uploadDocCheckFile(
  formData: FormData,
): Promise<components['schemas']['DocCheckUploadApiResponse']> {
  return apiFetch<components['schemas']['DocCheckUploadApiResponse']>(
    `${getApiBaseUrl()}/api/v1/quality/upload`,
    {
      method: 'POST',
      body: formData,
    },
  )
}
