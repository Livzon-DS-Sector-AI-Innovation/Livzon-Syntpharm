import { apiFetch, getApiBaseUrl } from '@/lib/api/server/base'
import type { components, operations } from '@/types/generated/schema'

type S = components['schemas']
type MsgResp = S['app__shared__schemas__MessageApiResponse']
type OptionListResp = S['StaticDataOptionListApiResponse']
type StorageConditionListQuery = NonNullable<
  operations['get_api_v1_quality_static_data_storage_condition_get']['parameters']['query']
>
type ChromColumnListQuery = NonNullable<
  operations['get_api_v1_quality_static_data_chrom_column_get']['parameters']['query']
>
type MediumListQuery = NonNullable<
  operations['get_api_v1_quality_static_data_medium_get']['parameters']['query']
>
type HplcReferenceUseBody = S['Body_post_api_v1_quality_static_data_hplc_reference__id__use_post']

const PREFIX = '/quality/static-data'

async function uploadFetch<T>(url: string, formData: FormData): Promise<T> {
  return apiFetch<T>(url, {
    method: 'POST',
    body: formData,
  })
}

export async function batchImportChromColumn(
  formData: FormData,
): Promise<S['BatchImportJobApiResponse']> {
  return uploadFetch<S['BatchImportJobApiResponse']>(
    `${getApiBaseUrl()}/api/v1${PREFIX}/chrom-column/batch-import`,
    formData,
  )
}

export async function batchImportHplcReference(
  formData: FormData,
): Promise<S['BatchImportJobApiResponse']> {
  return uploadFetch<S['BatchImportJobApiResponse']>(
    `${getApiBaseUrl()}/api/v1${PREFIX}/hplc-reference/batch-import`,
    formData,
  )
}

// ===== 字典接口 =====

export async function getDictEquipmentCategory(): Promise<OptionListResp> {
  return apiFetch<OptionListResp>(`${getApiBaseUrl()}/api/v1${PREFIX}/dict/equipment-category`)
}

export async function getDictEquipmentStatus(): Promise<OptionListResp> {
  return apiFetch<OptionListResp>(`${getApiBaseUrl()}/api/v1${PREFIX}/dict/equipment-status`)
}

export async function getDictVerifyStatus(): Promise<OptionListResp> {
  return apiFetch<OptionListResp>(`${getApiBaseUrl()}/api/v1${PREFIX}/dict/verify-status`)
}

export async function getDictChromColumnStatus(): Promise<OptionListResp> {
  return apiFetch<OptionListResp>(`${getApiBaseUrl()}/api/v1${PREFIX}/dict/chrom-column-status`)
}

export async function getDictMediumType(): Promise<OptionListResp> {
  return apiFetch<OptionListResp>(`${getApiBaseUrl()}/api/v1${PREFIX}/dict/medium-type`)
}

export async function getDictReagentPurity(): Promise<OptionListResp> {
  return apiFetch<OptionListResp>(`${getApiBaseUrl()}/api/v1${PREFIX}/dict/reagent-purity`)
}

export async function getDictDangerType(): Promise<OptionListResp> {
  return apiFetch<OptionListResp>(`${getApiBaseUrl()}/api/v1${PREFIX}/dict/danger-type`)
}

export async function getDictStdType(): Promise<OptionListResp> {
  return apiFetch<OptionListResp>(`${getApiBaseUrl()}/api/v1${PREFIX}/dict/std-type`)
}

export async function getDictMaterialType(): Promise<OptionListResp> {
  return apiFetch<OptionListResp>(`${getApiBaseUrl()}/api/v1${PREFIX}/dict/material-type`)
}

export async function getDictStandardSource(): Promise<OptionListResp> {
  return apiFetch<OptionListResp>(`${getApiBaseUrl()}/api/v1${PREFIX}/dict/standard-source`)
}

export async function getDictLimitType(): Promise<OptionListResp> {
  return apiFetch<OptionListResp>(`${getApiBaseUrl()}/api/v1${PREFIX}/dict/limit-type`)
}

export async function getDictTestItemCategory(): Promise<OptionListResp> {
  return apiFetch<OptionListResp>(`${getApiBaseUrl()}/api/v1${PREFIX}/dict/test-item-category`)
}

export async function getDictUnitType(): Promise<OptionListResp> {
  return apiFetch<OptionListResp>(`${getApiBaseUrl()}/api/v1${PREFIX}/dict/unit-type`)
}

export async function getDictLab(): Promise<OptionListResp> {
  return apiFetch<OptionListResp>(`${getApiBaseUrl()}/api/v1${PREFIX}/dict/lab`)
}

export async function getUnitOptions(): Promise<OptionListResp> {
  return apiFetch<OptionListResp>(`${getApiBaseUrl()}/api/v1${PREFIX}/unit/options`)
}

// ===== 贮存条件字典 =====

export async function listStorageCondition(
  params: StorageConditionListQuery = {},
): Promise<S['StorageConditionListApiResponse']> {
  const qs = new URLSearchParams()
  if (params.page) qs.set('page', String(params.page))
  if (params.page_size) qs.set('page_size', String(params.page_size))
  if (params.cond_code) qs.set('cond_code', String(params.cond_code))
  if (params.cond_name) qs.set('cond_name', String(params.cond_name))
  if (params.status !== undefined && params.status !== null) qs.set('status', String(params.status))
  return apiFetch<S['StorageConditionListApiResponse']>(
    `${getApiBaseUrl()}/api/v1${PREFIX}/storage-condition?${qs}`,
  )
}

export async function getStorageConditionOptions(): Promise<OptionListResp> {
  return apiFetch<OptionListResp>(`${getApiBaseUrl()}/api/v1${PREFIX}/storage-condition/options`)
}

export async function getStorageCondition(
  id: string | number,
): Promise<S['StorageConditionApiResponse']> {
  return apiFetch<S['StorageConditionApiResponse']>(
    `${getApiBaseUrl()}/api/v1${PREFIX}/storage-condition/${id}`,
  )
}

export async function createStorageCondition(
  data: S['StorageConditionCreate'],
): Promise<S['StorageConditionApiResponse']> {
  return apiFetch<S['StorageConditionApiResponse']>(
    `${getApiBaseUrl()}/api/v1${PREFIX}/storage-condition`,
    {
      method: 'POST',
      body: JSON.stringify(data),
    },
  )
}

export async function updateStorageCondition(
  id: string | number,
  data: S['StorageConditionUpdate'],
): Promise<S['StorageConditionApiResponse']> {
  return apiFetch<S['StorageConditionApiResponse']>(
    `${getApiBaseUrl()}/api/v1${PREFIX}/storage-condition/${id}`,
    {
      method: 'PUT',
      body: JSON.stringify(data),
    },
  )
}

export async function deleteStorageCondition(id: string | number): Promise<MsgResp> {
  return apiFetch<MsgResp>(`${getApiBaseUrl()}/api/v1${PREFIX}/storage-condition/${id}`, {
    method: 'DELETE',
  })
}

export async function toggleStorageConditionStatus(
  id: string | number,
): Promise<S['StorageConditionApiResponse']> {
  return apiFetch<S['StorageConditionApiResponse']>(
    `${getApiBaseUrl()}/api/v1${PREFIX}/storage-condition/${id}/toggle-status`,
    {
      method: 'POST',
    },
  )
}

// ===== 色谱柱 =====

export async function listChromColumn(
  params: ChromColumnListQuery = {},
): Promise<S['ChromColumnListApiResponse']> {
  const qs = new URLSearchParams()
  if (params.page) qs.set('page', String(params.page))
  if (params.page_size) qs.set('page_size', String(params.page_size))
  if (params.col_code) qs.set('col_code', String(params.col_code))
  if (params.col_type) qs.set('col_type', String(params.col_type))
  if (params.col_status !== undefined && params.col_status !== null) {
    qs.set('col_status', String(params.col_status))
  }
  return apiFetch<S['ChromColumnListApiResponse']>(
    `${getApiBaseUrl()}/api/v1${PREFIX}/chrom-column?${qs}`,
  )
}

export async function getChromColumn(id: string | number): Promise<S['ChromColumnApiResponse']> {
  return apiFetch<S['ChromColumnApiResponse']>(
    `${getApiBaseUrl()}/api/v1${PREFIX}/chrom-column/${id}`,
  )
}

export async function createChromColumn(
  data: S['ChromColumnCreate'],
): Promise<S['ChromColumnApiResponse']> {
  return apiFetch<S['ChromColumnApiResponse']>(
    `${getApiBaseUrl()}/api/v1${PREFIX}/chrom-column`,
    {
      method: 'POST',
      body: JSON.stringify(data),
    },
  )
}

export async function updateChromColumn(
  id: string | number,
  data: S['ChromColumnUpdate'],
): Promise<S['ChromColumnApiResponse']> {
  return apiFetch<S['ChromColumnApiResponse']>(
    `${getApiBaseUrl()}/api/v1${PREFIX}/chrom-column/${id}`,
    {
      method: 'PUT',
      body: JSON.stringify(data),
    },
  )
}

export async function deleteChromColumn(id: string | number): Promise<MsgResp> {
  return apiFetch<MsgResp>(`${getApiBaseUrl()}/api/v1${PREFIX}/chrom-column/${id}`, {
    method: 'DELETE',
  })
}

export async function incrementChromColumnUsage(
  id: string | number,
  increment = 1,
): Promise<S['ChromColumnApiResponse']> {
  return apiFetch<S['ChromColumnApiResponse']>(
    `${getApiBaseUrl()}/api/v1${PREFIX}/chrom-column/${id}/increment-usage?increment=${increment}`,
    { method: 'POST' },
  )
}

// ===== 培养基 =====

export async function listMedium(
  params: MediumListQuery = {},
): Promise<S['MediumListApiResponse']> {
  const qs = new URLSearchParams()
  if (params.page) qs.set('page', String(params.page))
  if (params.page_size) qs.set('page_size', String(params.page_size))
  if (params.medium_code) qs.set('medium_code', String(params.medium_code))
  if (params.medium_name) qs.set('medium_name', String(params.medium_name))
  if (params.medium_type) qs.set('medium_type', String(params.medium_type))
  if (params.verify_status) qs.set('verify_status', String(params.verify_status))
  if (params.status !== undefined && params.status !== null) qs.set('status', String(params.status))
  return apiFetch<S['MediumListApiResponse']>(
    `${getApiBaseUrl()}/api/v1${PREFIX}/medium?${qs}`,
  )
}

export async function getMedium(id: string | number): Promise<S['MediumApiResponse']> {
  return apiFetch<S['MediumApiResponse']>(`${getApiBaseUrl()}/api/v1${PREFIX}/medium/${id}`)
}

export async function createMedium(data: S['MediumCreate']): Promise<S['MediumApiResponse']> {
  return apiFetch<S['MediumApiResponse']>(`${getApiBaseUrl()}/api/v1${PREFIX}/medium`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateMedium(
  id: string | number,
  data: S['MediumUpdate'],
): Promise<S['MediumApiResponse']> {
  return apiFetch<S['MediumApiResponse']>(`${getApiBaseUrl()}/api/v1${PREFIX}/medium/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteMedium(id: string | number): Promise<MsgResp> {
  return apiFetch<MsgResp>(`${getApiBaseUrl()}/api/v1${PREFIX}/medium/${id}`, {
    method: 'DELETE',
  })
}

export async function adjustMediumStock(
  id: string | number,
  quantity: number,
): Promise<S['MediumApiResponse']> {
  return apiFetch<S['MediumApiResponse']>(
    `${getApiBaseUrl()}/api/v1${PREFIX}/medium/${id}/adjust-stock`,
    {
      method: 'POST',
      body: JSON.stringify({ quantity }),
    },
  )
}

// ===== 标准品 =====

export async function createStandard(
  data: S['StandardCreate'],
): Promise<S['StandardApiResponse']> {
  return apiFetch<S['StandardApiResponse']>(`${getApiBaseUrl()}/api/v1${PREFIX}/standard`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateStandard(
  id: string | number,
  data: S['StandardUpdate'],
): Promise<S['StandardApiResponse']> {
  return apiFetch<S['StandardApiResponse']>(`${getApiBaseUrl()}/api/v1${PREFIX}/standard/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteStandard(id: string | number): Promise<MsgResp> {
  return apiFetch<MsgResp>(`${getApiBaseUrl()}/api/v1${PREFIX}/standard/${id}`, {
    method: 'DELETE',
  })
}

export async function adjustStandardQuantity(
  id: string | number,
  quantity: number,
): Promise<S['StandardApiResponse']> {
  return apiFetch<S['StandardApiResponse']>(
    `${getApiBaseUrl()}/api/v1${PREFIX}/standard/${id}/adjust-quantity`,
    {
      method: 'POST',
      body: JSON.stringify({ quantity }),
    },
  )
}

// ===== 液相色谱对照品 =====

export async function getHplcReference(
  id: string | number,
): Promise<S['HplcReferenceApiResponse']> {
  return apiFetch<S['HplcReferenceApiResponse']>(
    `${getApiBaseUrl()}/api/v1${PREFIX}/hplc-reference/${id}`,
  )
}

export async function createHplcReference(
  data: S['HplcReferenceCreate'],
): Promise<S['HplcReferenceApiResponse']> {
  return apiFetch<S['HplcReferenceApiResponse']>(
    `${getApiBaseUrl()}/api/v1${PREFIX}/hplc-reference`,
    {
      method: 'POST',
      body: JSON.stringify(data),
    },
  )
}

export async function updateHplcReference(
  id: string | number,
  data: S['HplcReferenceUpdate'],
): Promise<S['HplcReferenceApiResponse']> {
  return apiFetch<S['HplcReferenceApiResponse']>(
    `${getApiBaseUrl()}/api/v1${PREFIX}/hplc-reference/${id}`,
    {
      method: 'PUT',
      body: JSON.stringify(data),
    },
  )
}

export async function deleteHplcReference(id: string | number): Promise<MsgResp> {
  return apiFetch<MsgResp>(`${getApiBaseUrl()}/api/v1${PREFIX}/hplc-reference/${id}`, {
    method: 'DELETE',
  })
}

export async function adjustHplcReferenceQuantity(
  id: string | number,
  quantity_change: number,
): Promise<S['HplcReferenceApiResponse']> {
  return apiFetch<S['HplcReferenceApiResponse']>(
    `${getApiBaseUrl()}/api/v1${PREFIX}/hplc-reference/${id}/adjust-quantity`,
    {
      method: 'POST',
      body: JSON.stringify({ quantity_change }),
    },
  )
}

export async function consumeHplcReference(
  id: string | number,
  data: HplcReferenceUseBody,
): Promise<S['HplcReferenceUseApiResponse']> {
  return apiFetch<S['HplcReferenceUseApiResponse']>(
    `${getApiBaseUrl()}/api/v1${PREFIX}/hplc-reference/${id}/use`,
    {
      method: 'POST',
      body: JSON.stringify(data),
    },
  )
}
