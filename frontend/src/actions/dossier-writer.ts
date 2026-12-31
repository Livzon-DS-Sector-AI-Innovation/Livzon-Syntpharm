'use server'

import { revalidatePath } from 'next/cache'
import type {
  ProductDossier,
  ProductDossierCreate,
  ProductDossierUpdate,
  ParseResult,
  ExportResult,
  AIConfirmRequest,
} from '@/types/dossier-writer'
import type {
  UploadResponse,
  MatchResult,
} from '@/types/dossier-writer'
import type { ApiResponse } from '@/types/common'
import type { components } from '@/types/generated/schema'
import { apiFetch, unwrapResponse } from '@/lib/api/server/base'

type AssetUploadBatchData = components['schemas']['AssetUploadBatchData']
type SplitConfirmRequest = components['schemas']['SplitConfirmRequest']
type SplitConfirmData = components['schemas']['SplitConfirmData']
type AssetCategoryUpdateData = components['schemas']['AssetCategoryUpdateData']
type AssetUsageToggleData = components['schemas']['AssetUsageToggleData']
type AsyncJobAccepted = components['schemas']['AsyncJobAccepted']
import {
  uploadTemplatesApi,
  uploadChapterAssetApi,
  updateAssetCategoryApi,
} from '@/lib/api/server/dossier-writer'

// ====== Product Dossier ======
export async function createProductDossier(data: ProductDossierCreate): Promise<ProductDossier> {
  const result = unwrapResponse(await apiFetch<ApiResponse<ProductDossier>>('/api/v1/registration/dossier-writer/products', {
    method: 'POST',
    body: JSON.stringify(data),
  }))
  revalidatePath('/registration/dossier-writer')
  return result
}

export async function updateProductDossier(id: string, data: ProductDossierUpdate): Promise<ProductDossier> {
  const result = unwrapResponse(await apiFetch<ApiResponse<ProductDossier>>(`/api/v1/registration/dossier-writer/products/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  }))
  revalidatePath('/registration/dossier-writer')
  return result
}

export async function deleteProductDossier(id: string): Promise<void> {
  unwrapResponse(await apiFetch<ApiResponse<void>>(`/api/v1/registration/dossier-writer/products/${id}`, {
    method: 'DELETE',
  }))
  revalidatePath('/registration/dossier-writer')
}

// ====== Template Upload & Parsing ======
export async function uploadTemplates(dossierId: string, files: FileList | File[]): Promise<UploadResponse> {
  const formData = new FormData()
  if (files instanceof FileList) {
    Array.from(files).forEach((file: File) => formData.append('files', file))
  } else {
    files.forEach((file: File) => formData.append('files', file))
  }

  const result = await uploadTemplatesApi(dossierId, formData)
  revalidatePath('/registration/dossier-writer')
  return result
}

export async function parseTemplates(dossierId: string): Promise<ParseResult> {
  const result = unwrapResponse(await apiFetch<ApiResponse<ParseResult>>(`/api/v1/registration/dossier-writer/products/${dossierId}/parse`, {
    method: 'POST',
  }))
  revalidatePath('/registration/dossier-writer')
  return result
}

// ====== Chapter Asset ======
export async function uploadChapterAsset(
  chapterId: string,
  files: FileList | File[]
): Promise<AssetUploadBatchData> {
  const formData = new FormData()
  if (files instanceof FileList) {
    Array.from(files).forEach((file: File) => formData.append('files', file))
  } else {
    files.forEach((file: File) => formData.append('files', file))
  }

  const result = await uploadChapterAssetApi(chapterId, formData)
  revalidatePath('/registration/dossier-writer')
  return result
}

export async function deleteChapterAsset(assetId: string): Promise<void> {
  unwrapResponse(await apiFetch<ApiResponse<void>>(`/api/v1/registration/dossier-writer/assets/${assetId}`, {
    method: 'DELETE',
  }))
  revalidatePath('/registration/dossier-writer')
}

// ====== Export ======
export async function exportDossier(dossierId: string, chapterIds?: string[]): Promise<ExportResult> {
  const result = unwrapResponse(await apiFetch<ApiResponse<ExportResult>>(`/api/v1/registration/dossier-writer/products/${dossierId}/export`, {
    method: 'POST',
    body: JSON.stringify({ chapter_ids: chapterIds || null, format: 'docx' }),
  }))
  revalidatePath('/registration/dossier-writer')
  return result
}

// ====== Asset Matching ======
export async function matchAssetsToChapters(dossierId: string): Promise<MatchResult> {
  const result = unwrapResponse(await apiFetch<ApiResponse<MatchResult>>(`/api/v1/registration/dossier-writer/products/${dossierId}/match-assets`, {
    method: 'POST',
  }))
  revalidatePath('/registration/dossier-writer')
  return result
}

// ====== Field Filling & Async Jobs ======
type DossierAsyncJobState = components['schemas']['AsyncJobState']

export async function fetchDossierAsyncJob(jobId: string): Promise<DossierAsyncJobState> {
  return unwrapResponse(
    await apiFetch<ApiResponse<DossierAsyncJobState>>(
      `/api/v1/registration/dossier-writer/async-jobs/${encodeURIComponent(jobId)}`,
    ),
  )
}

/** 提交章节字段填充后台任务，返回 job_id（轮询 fetchDossierAsyncJob 获取结果）。 */
export async function fillChapterFields(chapterId: string): Promise<string> {
  const data = unwrapResponse(
    await apiFetch<ApiResponse<AsyncJobAccepted>>(
      `/api/v1/registration/dossier-writer/chapters/${chapterId}/fill-fields`,
      { method: 'POST' },
    ),
  )
  revalidatePath('/registration/dossier-writer')
  return data.job_id
}

// ====== AI Fill ======
type DossierJobState = components['schemas']['DossierAiPreviewJobState']

/** 提交 AI 智能解析预览后台任务，返回 job_id（结果轮询 aiPreviewJob）。 */
export async function aiPreviewSubmit(chapterId: string): Promise<string> {
  const data = unwrapResponse(
    await apiFetch<ApiResponse<AsyncJobAccepted>>(
      `/api/v1/registration/dossier-writer/chapters/${chapterId}/ai-preview`,
      { method: 'POST' },
    ),
  )
  revalidatePath('/registration/dossier-writer')
  return data.job_id
}

export async function aiPreviewJob(jobId: string): Promise<DossierJobState> {
  return unwrapResponse(
    await apiFetch<ApiResponse<DossierJobState>>(
      `/api/v1/registration/dossier-writer/jobs/${jobId}`,
    ),
  )
}

/** 提交 AI 填充确认后台任务，返回 job_id（轮询 fetchDossierAsyncJob 获取结果）。 */
export async function aiConfirmAndFill(chapterId: string, data: AIConfirmRequest): Promise<string> {
  const accepted = unwrapResponse(
    await apiFetch<ApiResponse<AsyncJobAccepted>>(
      `/api/v1/registration/dossier-writer/chapters/${chapterId}/ai-confirm`,
      {
        method: 'POST',
        body: JSON.stringify(data),
      },
    ),
  )
  revalidatePath('/registration/dossier-writer')
  return accepted.job_id
}

/** 提交多页 PDF 拆分预览后台任务，返回 job_id（轮询 fetchDossierAsyncJob 获取结果）。 */
export async function splitPreview(
  assetId: string,
  availableAppendixSlots: string[],
): Promise<string> {
  const accepted = unwrapResponse(
    await apiFetch<ApiResponse<AsyncJobAccepted>>(
      `/api/v1/registration/dossier-writer/assets/${assetId}/split-preview`,
      {
        method: 'POST',
        body: JSON.stringify({ available_appendix_slots: availableAppendixSlots }),
      },
    ),
  )
  return accepted.job_id
}

export async function splitConfirmAndInsert(
  chapterId: string,
  splits: SplitConfirmRequest['splits']
): Promise<SplitConfirmData> {
  const result = unwrapResponse(await apiFetch<ApiResponse<SplitConfirmData>>(
    `/api/v1/registration/dossier-writer/chapters/${chapterId}/split-confirm`,
    {
      method: 'POST',
      body: JSON.stringify({ splits }),
    }
  ))
  revalidatePath('/registration/dossier-writer')
  return result
}

// ====== Asset Category ======
export async function updateAssetCategory(
  assetId: string,
  categoryId: string | null
): Promise<AssetCategoryUpdateData> {
  const result = await updateAssetCategoryApi(assetId, categoryId)
  revalidatePath('/registration/dossier-writer')
  return result
}

// ====== Asset Usage (素材使用管理) ======
export async function toggleAssetUsage(
  chapterId: string,
  assetId: string,
  isSelected: boolean
): Promise<AssetUsageToggleData> {
  const result = unwrapResponse(await apiFetch<ApiResponse<AssetUsageToggleData>>(
    `/api/v1/registration/dossier-writer/chapters/${chapterId}/asset-usages/${assetId}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ is_selected: isSelected }),
    }
  ))
  revalidatePath('/registration/dossier-writer')
  return result
}
