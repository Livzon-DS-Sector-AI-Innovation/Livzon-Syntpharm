// 上传写操作已迁至 Server Action（@/actions/quality-doc-check），本文件仅保留兼容转发入口。
// 浏览器端不再直接发起 POST 写请求，见 frontend/AGENTS.md「写操作必须用 Server Actions」。

import { uploadDocCheckFileAction } from '@/actions/quality-doc-check'
import { apiGet } from '@/lib/api/client'
import type { ApiResponse } from '@/types/common'
import type { components } from '@/types/generated/schema'

type DocCheckDetail = components['schemas']['DocCheckDetailResponse']
type DocCheckProgress = components['schemas']['DocCheckProgressResponse']
type DocCheckExport = components['schemas']['DocCheckExportResponse']

/** 上传待校验文档并登记元数据（经 Server Action 转发）。 */
export async function uploadDocCheckFile<
  T = components['schemas']['DocCheckUploadResponse'],
>(formData: FormData): Promise<ApiResponse<T>> {
  const response = await uploadDocCheckFileAction(formData)
  return response as unknown as ApiResponse<T>
}

/** 校验记录详情（含问题明细）。 */
export async function fetchDocCheckDetail(id: string): Promise<DocCheckDetail | null> {
  return apiGet<DocCheckDetail | null>(`/api/v1/quality/records/${encodeURIComponent(id)}`)
}

/** 校验任务进度轮询。 */
export async function fetchDocCheckProgress(checkId: string): Promise<DocCheckProgress> {
  return apiGet<DocCheckProgress>(`/api/v1/quality/check/${encodeURIComponent(checkId)}/progress`)
}

/** 导出校验报告（后端当前只支持 html）。 */
export async function fetchDocCheckExportUrl(id: string, format = 'html'): Promise<DocCheckExport> {
  return apiGet<DocCheckExport>(
    `/api/v1/quality/export/${encodeURIComponent(id)}?format=${encodeURIComponent(format)}`,
  )
}
