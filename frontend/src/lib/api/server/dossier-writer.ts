import { apiFetch, apiFetchData, getApiBaseUrl } from '@/lib/api/server/base'
import type { components } from '@/types/generated/schema'
import type {
  ProductDossierCreate,
  ProductDossierUpdate,
  AIConfirmRequest,
} from '@/types/dossier-writer'

type TemplateUploadData = components['schemas']['TemplateUploadData']
type AssetUploadBatchData = components['schemas']['AssetUploadBatchData']
type SplitConfirmSplits = components['schemas']['SplitConfirmRequest']['splits']
type AssetCategoryUpdateData = components['schemas']['AssetCategoryUpdateData']

export async function createProductDossierApi(data: ProductDossierCreate) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/registration/dossier-writer/products`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateProductDossierApi(id: string, data: ProductDossierUpdate) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/registration/dossier-writer/products/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteProductDossierApi(id: string) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/registration/dossier-writer/products/${id}`, {
    method: 'DELETE',
  })
}

export async function uploadTemplatesApi(dossierId: string, formData: FormData): Promise<TemplateUploadData> {
  return apiFetchData<TemplateUploadData>(
    `${getApiBaseUrl()}/api/v1/registration/dossier-writer/products/${dossierId}/templates`,
    {
      method: 'POST',
      body: formData,
    },
  )
}

export async function parseTemplatesApi(dossierId: string) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/registration/dossier-writer/products/${dossierId}/parse`, {
    method: 'POST',
  })
}

export async function uploadChapterAssetApi(chapterId: string, formData: FormData): Promise<AssetUploadBatchData> {
  return apiFetchData<AssetUploadBatchData>(
    `${getApiBaseUrl()}/api/v1/registration/dossier-writer/chapters/${chapterId}/assets`,
    {
      method: 'POST',
      body: formData,
    },
  )
}

export async function deleteChapterAssetApi(assetId: string) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/registration/dossier-writer/assets/${assetId}`, {
    method: 'DELETE',
  })
}

export async function exportDossierApi(dossierId: string, chapterIds?: string[]) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/registration/dossier-writer/products/${dossierId}/export`, {
    method: 'POST',
    body: JSON.stringify({ chapter_ids: chapterIds || null, format: 'docx' }),
  })
}

export async function matchAssetsToChaptersApi(dossierId: string) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/registration/dossier-writer/products/${dossierId}/match-assets`, {
    method: 'POST',
  })
}

export async function fillChapterFieldsApi(chapterId: string) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/registration/dossier-writer/chapters/${chapterId}/fill-fields`, {
    method: 'POST',
  })
}

export async function aiPreviewSubmitApi(chapterId: string) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/registration/dossier-writer/chapters/${chapterId}/ai-preview`, {
    method: 'POST',
  })
}

export async function aiPreviewJobApi(jobId: string) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/registration/dossier-writer/jobs/${jobId}`)
}

export async function aiConfirmAndFillApi(chapterId: string, data: AIConfirmRequest) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/registration/dossier-writer/chapters/${chapterId}/ai-confirm`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function splitPreviewApi(assetId: string, availableAppendixSlots: string[]) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/registration/dossier-writer/assets/${assetId}/split-preview`, {
    method: 'POST',
    body: JSON.stringify({ available_appendix_slots: availableAppendixSlots }),
  })
}

export async function splitConfirmAndInsertApi(
  chapterId: string,
  splits: SplitConfirmSplits,
) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/registration/dossier-writer/chapters/${chapterId}/split-confirm`, {
    method: 'POST',
    body: JSON.stringify({ splits }),
  })
}

export async function updateAssetCategoryApi(
  assetId: string,
  categoryId: string | null,
): Promise<AssetCategoryUpdateData> {
  return apiFetchData<AssetCategoryUpdateData>(
    `${getApiBaseUrl()}/api/v1/registration/dossier-writer/assets/${assetId}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ category_id: categoryId }),
    },
  )
}