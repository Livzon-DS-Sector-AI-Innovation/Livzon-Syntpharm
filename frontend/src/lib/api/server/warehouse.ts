import type { ApiResponse } from '@/types/common'
import type {
  PackagingMaterial,
  PackagingMaterialListResponse,
  ProductInventory,
  ProductInventoryListResponse,
  RawMaterial,
  RawMaterialListResponse,
  WarehouseFeishuBusinessDomain,
  WarehouseFeishuConfig,
  WarehouseFeishuConfigUpsert,
  WarehouseFeishuConnectivityResult,
  WarehouseFeishuRawRecordData,
  WarehouseFeishuTable,
  WarehouseFeishuTableBatchEnablePayload,
  WarehouseFeishuTableSyncResult,
  WarehouseFeishuWsStatus,
  ExcelWriteRequest,
  InboundRecord,
  InboundRecordListResponse,
  InboundSyncLog,
  MaterialMaster,
  MaterialMasterListResponse,
  MaterialMasterUpsert,
  MaterialOcrAccepted,
  InboundSyncLogListResponse,
  InboundSyncTrigger,
  SupplierReportConfirmPayload,
  SupplierReportExtraction,
  SupplierReportExtractionListResponse,
  TankerInboundRecord,
  TankerMaterialRule,
  TankerMaterialRuleUpsert,
  TankerRecordListResponse,
} from '@/types/warehouse'
import { apiFetch, unwrapResponse } from './base'

const BASE = '/api/v1/warehouse'

export async function fetchModuleInfo(): Promise<{
  code: string
  name: string
  description: string
}> {
  return unwrapResponse(await apiFetch<{
    code: number
    data: { code: string; name: string; description: string }
    message?: string
    meta?: unknown
  }>(BASE))
}

export async function fetchRawMaterials(): Promise<RawMaterial[]> {
  return unwrapResponse(await apiFetch<RawMaterialListResponse>(`${BASE}/raw-materials`)) || []
}

export async function fetchPackagingMaterials(): Promise<PackagingMaterial[]> {
  return unwrapResponse(await apiFetch<PackagingMaterialListResponse>(`${BASE}/packaging-materials`)) || []
}

export async function fetchProducts(): Promise<ProductInventory[]> {
  return unwrapResponse(await apiFetch<ProductInventoryListResponse>(`${BASE}/products`)) || []
}

export async function fetchWarehouseFeishuConfig(): Promise<WarehouseFeishuConfig> {
  return unwrapResponse(await apiFetch<{ code: number; data: WarehouseFeishuConfig; message?: string; meta?: unknown }>(`${BASE}/feishu-config`))
}

export async function fetchWarehouseFeishuTables(): Promise<WarehouseFeishuTable[]> {
  return fetchWarehouseFeishuTablesByParams()
}

export async function fetchWarehouseFeishuTablesByParams(params?: {
  business_domain?: WarehouseFeishuBusinessDomain
  keyword?: string
  enabled?: boolean
}): Promise<WarehouseFeishuTable[]> {
  const search = new URLSearchParams()
  if (params?.business_domain) search.set('business_domain', params.business_domain)
  if (params?.keyword) search.set('keyword', params.keyword)
  if (params?.enabled !== undefined) search.set('enabled', String(params.enabled))
  const suffix = search.toString() ? `?${search.toString()}` : ''
  return unwrapResponse(await apiFetch<{ code: number; data: WarehouseFeishuTable[]; message?: string; meta?: unknown }>(`${BASE}/feishu/tables${suffix}`)) || []
}

export async function fetchWarehouseFeishuDomainRecords(
  businessDomain: WarehouseFeishuBusinessDomain,
  params?: {
    table_id?: string
    keyword?: string
    field?: string
    field_operator?: string
    field_value?: string
    page?: number
    page_size?: number
  },
): Promise<WarehouseFeishuRawRecordData> {
  const search = new URLSearchParams()
  if (params?.table_id) search.set('table_id', params.table_id)
  if (params?.keyword) search.set('keyword', params.keyword)
  if (params?.field) search.set('field', params.field)
  if (params?.field_operator) search.set('field_operator', params.field_operator)
  if (params?.field_value) search.set('field_value', params.field_value)
  if (params?.page) search.set('page', String(params.page))
  if (params?.page_size) search.set('page_size', String(params.page_size))
  const suffix = search.toString() ? `?${search.toString()}` : ''
  return unwrapResponse(await apiFetch<{ code: number; data: WarehouseFeishuRawRecordData; message?: string; meta?: unknown }>(`${BASE}/feishu/domains/${businessDomain}/records${suffix}`))
}

export async function fetchWarehouseFeishuTableRecords(
  tableId: string,
  params?: {
    keyword?: string
    field?: string
    field_operator?: string
    field_value?: string
    page?: number
    page_size?: number
  },
): Promise<WarehouseFeishuRawRecordData> {
  const search = new URLSearchParams()
  if (params?.keyword) search.set('keyword', params.keyword)
  if (params?.field) search.set('field', params.field)
  if (params?.field_operator) search.set('field_operator', params.field_operator)
  if (params?.field_value) search.set('field_value', params.field_value)
  if (params?.page) search.set('page', String(params.page))
  if (params?.page_size) search.set('page_size', String(params.page_size))
  const suffix = search.toString() ? `?${search.toString()}` : ''
  return unwrapResponse(await apiFetch<{ code: number; data: WarehouseFeishuRawRecordData; message?: string; meta?: unknown }>(`${BASE}/feishu/tables/${tableId}/records${suffix}`))
}

export async function fetchWarehouseFeishuWsStatus(): Promise<WarehouseFeishuWsStatus> {
  return unwrapResponse(await apiFetch<{ code: number; data: WarehouseFeishuWsStatus; message?: string; meta?: unknown }>(`${BASE}/feishu/ws/status`))
}

export async function saveWarehouseFeishuConfig(
  authToken: string | undefined,
  data: WarehouseFeishuConfigUpsert,
): Promise<ApiResponse<WarehouseFeishuConfig>> {
  return apiFetch<ApiResponse<WarehouseFeishuConfig>>(`${BASE}/feishu-config`, {
    method: 'PUT',
    body: JSON.stringify(data),
    headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
  })
}

export async function testWarehouseFeishuConfig(
  authToken: string | undefined,
  data: WarehouseFeishuConfigUpsert,
): Promise<ApiResponse<WarehouseFeishuConnectivityResult>> {
  return apiFetch<ApiResponse<WarehouseFeishuConnectivityResult>>(`${BASE}/feishu-config/test`, {
    method: 'POST',
    body: JSON.stringify(data),
    headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
  })
}

export async function refreshWarehouseFeishuTables(
  authToken: string | undefined,
): Promise<ApiResponse<WarehouseFeishuTable[]>> {
  return apiFetch<ApiResponse<WarehouseFeishuTable[]>>(`${BASE}/feishu/tables/refresh`, {
    method: 'POST',
    headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
  })
}

export async function setWarehouseFeishuTableEnabled(
  authToken: string | undefined,
  tableId: string,
  isEnabled: boolean,
): Promise<ApiResponse<WarehouseFeishuTable>> {
  return apiFetch<ApiResponse<WarehouseFeishuTable>>(`${BASE}/feishu/tables/${tableId}/enabled`, {
    method: 'PATCH',
    body: JSON.stringify({ is_enabled: isEnabled }),
    headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
  })
}

export async function setWarehouseFeishuTablesEnabled(
  authToken: string | undefined,
  tableIds: string[],
  isEnabled: boolean,
): Promise<ApiResponse<WarehouseFeishuTable[]>> {
  const body: WarehouseFeishuTableBatchEnablePayload = {
    table_ids: tableIds,
    is_enabled: isEnabled,
  }
  return apiFetch<ApiResponse<WarehouseFeishuTable[]>>(`${BASE}/feishu/tables/enabled/batch`, {
    method: 'POST',
    body: JSON.stringify(body),
    headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
  })
}

export async function syncWarehouseFeishuTable(
  authToken: string | undefined,
  tableId: string,
): Promise<ApiResponse<WarehouseFeishuTableSyncResult>> {
  return apiFetch<ApiResponse<WarehouseFeishuTableSyncResult>>(`${BASE}/feishu/tables/${tableId}/sync`, {
    method: 'POST',
    headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
  })
}

export async function restartWarehouseFeishuWs(
  authToken: string | undefined,
): Promise<ApiResponse<WarehouseFeishuWsStatus>> {
  return apiFetch<ApiResponse<WarehouseFeishuWsStatus>>(`${BASE}/feishu/ws/restart`, {
    method: 'POST',
    headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
  })
}
// ── 原料入库自动化（一期）─────────────────────────────────────────────


export interface InboundRecordQuery {
  keyword?: string
  batch_no?: string
  material_name?: string
  vehicle_no?: string
  start_date?: string
  end_date?: string
  page?: number
  page_size?: number
}

function buildInboundQuery(params?: InboundRecordQuery): string {
  const search = new URLSearchParams()
  Object.entries(params ?? {}).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      search.set(key, String(value))
    }
  })
  const suffix = search.toString()
  return suffix ? `?${suffix}` : ''
}

export async function fetchInboundRawMaterials(
  params?: InboundRecordQuery,
): Promise<{ items: InboundRecord[]; total: number }> {
  const response = await apiFetch<InboundRecordListResponse>(
    `${BASE}/inbound/raw-materials${buildInboundQuery(params)}`,
  )
  return {
    items: (unwrapResponse(response) as InboundRecord[] | null) ?? [],
    total: Number(response.meta?.total ?? 0),
  }
}

export async function fetchInboundTankers(
  params?: InboundRecordQuery,
): Promise<{ items: TankerInboundRecord[]; total: number }> {
  const response = await apiFetch<TankerRecordListResponse>(
    `${BASE}/inbound/tankers${buildInboundQuery(params)}`,
  )
  return {
    items: (unwrapResponse(response) as TankerInboundRecord[] | null) ?? [],
    total: Number(response.meta?.total ?? 0),
  }
}

export async function fetchSupplierReports(params?: {
  status?: string
  keyword?: string
  page?: number
  page_size?: number
}): Promise<{ items: SupplierReportExtraction[]; total: number }> {
  const search = new URLSearchParams()
  Object.entries(params ?? {}).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      search.set(key, String(value))
    }
  })
  const suffix = search.toString() ? `?${search.toString()}` : ''
  const response = await apiFetch<SupplierReportExtractionListResponse>(
    `${BASE}/inbound/reports${suffix}`,
  )
  return {
    items: (unwrapResponse(response) as SupplierReportExtraction[] | null) ?? [],
    total: Number(response.meta?.total ?? 0),
  }
}

export async function fetchSupplierReport(
  reportId: string,
): Promise<SupplierReportExtraction> {
  return unwrapResponse(
    await apiFetch<{ code: number; data: SupplierReportExtraction; message?: string; meta?: unknown }>(
      `${BASE}/inbound/reports/${reportId}`,
    ),
  )
}

export async function fetchInboundSyncLogs(params?: {
  direction?: string
  limit?: number
}): Promise<InboundSyncLog[]> {
  const search = new URLSearchParams()
  if (params?.direction) search.set('direction', params.direction)
  if (params?.limit) search.set('limit', String(params.limit))
  const suffix = search.toString() ? `?${search.toString()}` : ''
  const response = await apiFetch<InboundSyncLogListResponse>(
    `${BASE}/inbound/sync/logs${suffix}`,
  )
  return (unwrapResponse(response) as InboundSyncLog[] | null) ?? []
}

export async function uploadSupplierReportRequest(
  authToken: string | undefined,
  formData: FormData,
): Promise<ApiResponse<SupplierReportExtraction>> {
  return apiFetch<ApiResponse<SupplierReportExtraction>>(`${BASE}/inbound/reports/upload`, {
    method: 'POST',
    body: formData,
    headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
  })
}

export async function confirmSupplierReport(
  authToken: string | undefined,
  reportId: string,
  payload: SupplierReportConfirmPayload,
): Promise<ApiResponse<SupplierReportExtraction>> {
  return apiFetch<ApiResponse<SupplierReportExtraction>>(
    `${BASE}/inbound/reports/${reportId}`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
      headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
    },
  )
}

export async function writeSupplierReportToExcel(
  authToken: string | undefined,
  reportId: string,
  payload?: ExcelWriteRequest,
): Promise<ApiResponse<InboundSyncTrigger>> {
  return apiFetch<ApiResponse<InboundSyncTrigger>>(
    `${BASE}/inbound/reports/${reportId}/write-excel`,
    {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
      headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
    },
  )
}

export async function triggerExcelToFeishu(
  authToken: string | undefined,
): Promise<ApiResponse<InboundSyncTrigger>> {
  return apiFetch<ApiResponse<InboundSyncTrigger>>(
    `${BASE}/inbound/sync/excel-to-feishu`,
    { method: 'POST', headers: authToken ? { Authorization: `Bearer ${authToken}` } : {} },
  )
}

export async function triggerFeishuToInbound(
  authToken: string | undefined,
): Promise<ApiResponse<InboundSyncTrigger>> {
  return apiFetch<ApiResponse<InboundSyncTrigger>>(
    `${BASE}/inbound/sync/feishu-to-inbound`,
    { method: 'POST', headers: authToken ? { Authorization: `Bearer ${authToken}` } : {} },
  )
}

export async function fetchTankerRules(): Promise<TankerMaterialRule[]> {
  return (
    unwrapResponse(
      await apiFetch<{ code: number; data: TankerMaterialRule[]; message?: string; meta?: unknown }>(
        `${BASE}/inbound/tanker-rules`,
      ),
    ) ?? []
  )
}

export async function createTankerRule(
  authToken: string | undefined,
  payload: TankerMaterialRuleUpsert,
): Promise<ApiResponse<TankerMaterialRule>> {
  return apiFetch<ApiResponse<TankerMaterialRule>>(`${BASE}/inbound/tanker-rules`, {
    method: 'POST',
    body: JSON.stringify(payload),
    headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
  })
}

export async function updateTankerRule(
  authToken: string | undefined,
  ruleId: string,
  payload: TankerMaterialRuleUpsert,
): Promise<ApiResponse<TankerMaterialRule>> {
  return apiFetch<ApiResponse<TankerMaterialRule>>(`${BASE}/inbound/tanker-rules/${ruleId}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
    headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
  })
}

export async function deleteTankerRule(
  authToken: string | undefined,
  ruleId: string,
): Promise<ApiResponse<TankerMaterialRule>> {
  return apiFetch<ApiResponse<TankerMaterialRule>>(`${BASE}/inbound/tanker-rules/${ruleId}`, {
    method: 'DELETE',
    headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
  })
}

// ── 物料档案（物料主数据）────────────────────────────────────────────

export async function fetchMaterialMasters(params?: {
  keyword?: string
  page?: number
  page_size?: number
}): Promise<{ items: MaterialMaster[]; total: number }> {
  const search = new URLSearchParams()
  Object.entries(params ?? {}).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      search.set(key, String(value))
    }
  })
  const suffix = search.toString() ? `?${search.toString()}` : ''
  const response = await apiFetch<MaterialMasterListResponse>(
    `${BASE}/inbound/materials${suffix}`,
  )
  return {
    items: (unwrapResponse(response) as MaterialMaster[] | null) ?? [],
    total: Number(response.meta?.total ?? 0),
  }
}

export async function createMaterialMaster(
  authToken: string | undefined,
  payload: MaterialMasterUpsert,
): Promise<ApiResponse<MaterialMaster>> {
  return apiFetch<ApiResponse<MaterialMaster>>(`${BASE}/inbound/materials`, {
    method: 'POST',
    body: JSON.stringify(payload),
    headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
  })
}

export async function updateMaterialMaster(
  authToken: string | undefined,
  materialId: string,
  payload: MaterialMasterUpsert,
): Promise<ApiResponse<MaterialMaster>> {
  return apiFetch<ApiResponse<MaterialMaster>>(`${BASE}/inbound/materials/${materialId}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
    headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
  })
}

export async function deleteMaterialMaster(
  authToken: string | undefined,
  materialId: string,
): Promise<ApiResponse<MaterialMaster>> {
  return apiFetch<ApiResponse<MaterialMaster>>(`${BASE}/inbound/materials/${materialId}`, {
    method: 'DELETE',
    headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
  })
}

export async function recognizeMaterialDocument(
  authToken: string | undefined,
  formData: FormData,
): Promise<ApiResponse<MaterialOcrAccepted>> {
  return apiFetch<ApiResponse<MaterialOcrAccepted>>(`${BASE}/inbound/materials/ocr`, {
    method: 'POST',
    body: formData,
    headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
  })
}
