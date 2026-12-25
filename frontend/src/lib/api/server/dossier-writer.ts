import { apiFetch, apiFetchData, getApiBaseUrl } from '@/lib/api/server/base'
import type { components } from '@/types/generated/schema'
import type {
  ProductDossierCreate,
  ProductDossierUpdate,
  AIConfirmRequest,
} from '@/types/dossier-writer'

type TemplateUploadData = components['schemas']['TemplateUploadData']
type AssetUploadBatchData = components['schemas']['AssetUploadBatchData']
type ExportRequestBody = components['schemas']['ExportRequest']
type ExportApiResponse = components['schemas']['ExportApiResponse']
type SplitPreviewRequestBody = components['schemas']['SplitPreviewRequest']
type AsyncJobAcceptedResponse = components['schemas']['AsyncJobAcceptedResponse']
type SplitConfirmRequestBody = components['schemas']['SplitConfirmRequest']
type SplitConfirmSplits = SplitConfirmRequestBody['splits']
type SplitConfirmResponse = components['schemas']['SplitConfirmResponse']
type AssetCategoryUpdateRequestBody = components['schemas']['AssetCategoryUpdateRequest']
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

export async function exportDossierApi(
  dossierId: string,
  chapterIds?: string[],
): Promise<ExportApiResponse> {
  const body: ExportRequestBody = { chapter_ids: chapterIds || null, format: 'docx' }
  return apiFetch<ExportApiResponse>(
    `${getApiBaseUrl()}/api/v1/registration/dossier-writer/products/${dossierId}/export`,
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
  )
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

export async function splitPreviewApi(
  assetId: string,
  availableAppendixSlots: string[],
): Promise<AsyncJobAcceptedResponse> {
  const body: SplitPreviewRequestBody = { available_appendix_slots: availableAppendixSlots }
  return apiFetch<AsyncJobAcceptedResponse>(
    `${getApiBaseUrl()}/api/v1/registration/dossier-writer/assets/${assetId}/split-preview`,
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
  )
}

export async function splitConfirmAndInsertApi(
  chapterId: string,
  splits: SplitConfirmSplits,
): Promise<SplitConfirmResponse> {
  const body: SplitConfirmRequestBody = { splits }
  return apiFetch<SplitConfirmResponse>(
    `${getApiBaseUrl()}/api/v1/registration/dossier-writer/chapters/${chapterId}/split-confirm`,
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
  )
}

export async function updateAssetCategoryApi(
  assetId: string,
  categoryId: string | null,
): Promise<AssetCategoryUpdateData> {
  const body: AssetCategoryUpdateRequestBody = { category_id: categoryId }
  return apiFetchData<AssetCategoryUpdateData>(
    `${getApiBaseUrl()}/api/v1/registration/dossier-writer/assets/${assetId}`,
    {
      method: 'PATCH',
      body: JSON.stringify(body),
    },
  )
}