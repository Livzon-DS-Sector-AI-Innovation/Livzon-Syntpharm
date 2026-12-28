import type { components } from '@/types/generated/schema'
import type { ApiResponse, PaginatedResponse } from '@/types/common'

export type { ApiResponse, PaginatedResponse }

// ====== Product Dossier & Chapters ======

export type ProductDossier = components['schemas']['ProductDossierResponse']
export type ProductDossierCreate = components['schemas']['ProductDossierCreate']
export type ProductDossierUpdate = components['schemas']['ProductDossierUpdate']

export type Chapter = components['schemas']['ChapterResponse']
export type ChapterDetail = components['schemas']['ChapterDetailResponse']
export type ChapterAsset = components['schemas']['AssetResponse']
export type ParseResult = components['schemas']['ParseResultResponse']
export type ExportResult = components['schemas']['ExportResponse']

// ====== AI Fill Types ======

export type AssetCategory = components['schemas']['AssetCategoryItem']
export type AIFieldResult = components['schemas']['AiPreviewFieldItem']
export type AIPreviewResult = components['schemas']['AiPreviewData']
export type AIConfirmRequest = components['schemas']['AIConfirmRequest']
export type AIFillResult = components['schemas']['AIConfirmData']

export type PageSplitInfo = components['schemas']['PageSplitItem']
export type PageSplitPreviewResult = components['schemas']['SplitPreviewData']

// ====== Upload, Matching & Field Filling ======

export type UploadResponse = components['schemas']['TemplateUploadData']
export type MatchResult = components['schemas']['AssetMatchData']
export type FieldFillResult = components['schemas']['FieldFillData']
export type ChapterPreview = components['schemas']['ChapterPreviewData']

// ====== Asset Usage Types ======

export type AvailableAsset = components['schemas']['AvailableAssetItem']
