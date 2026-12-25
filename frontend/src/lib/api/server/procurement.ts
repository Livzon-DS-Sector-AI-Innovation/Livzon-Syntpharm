import type { components, operations } from '@/types/generated/schema'
import type {
  InvoiceRecognitionRecordListResponse,
  InvoiceRecognitionResponse,
  InvoiceRecognitionRecordDeleteResponse,
  PurchaseOrderListResponse,
  PurchaseRequestApiResponse,
  PurchaseRequestListResponse,
  PurchaseRequestCreate,
  PurchaseRequestUpdate,
  PurchaseApprovalRequest,
  ContractGenerateRequest,
  ContractRecordListResponse,
  SupplierListResponse,
} from '@/types/procurement'
import type { ContractGenerateActionResult } from '@/types/procurement'
import { apiFetch, apiFetchRaw, unwrapResponse } from './base'
import { formatError } from '@/lib/errors'

type ProcurementModuleInfo =
  operations['read_module_api_v1_procurement__get']['responses']['200']['content']['application/json; charset=utf-8']
type ContractRecordQuery = NonNullable<
  operations['list_contract_generation_records_api_v1_procurement_contracts_get']['parameters']['query']
>
type SupplierRecordQuery = NonNullable<
  operations['list_supplier_records_api_v1_procurement_suppliers_get']['parameters']['query']
>
type ContractRecordApiResponse = components['schemas']['ContractRecordApiResponse']
type InvoiceRecognitionRecordDeleteRequest =
  components['schemas']['InvoiceRecognitionRecordDeleteRequest']
type SupplierImportResponse = components['schemas']['SupplierImportResponse']
type InvoiceRecognitionRecordQuery =
  operations['list_invoice_records_api_v1_procurement_invoices_recognition_records_get']['parameters']['query']
type PurchaseRequestQuery =
  operations['list_purchase_request_records_api_v1_procurement_purchase_requests_get']['parameters']['query']
type PurchaseOrderQuery =
  operations['list_purchase_order_records_api_v1_procurement_purchase_orders_get']['parameters']['query']

export async function fetchModuleInfo(): Promise<ProcurementModuleInfo> {
  return apiFetch('/api/v1/procurement')
}

export async function fetchInvoiceRecognitionRecords(
  query: InvoiceRecognitionRecordQuery = {}
): Promise<InvoiceRecognitionRecordListResponse> {
  const params = new URLSearchParams()
  Object.entries(query).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return
    params.set(key, String(value))
  })

  const path = `/api/v1/procurement/invoices/recognition-records${
    params.size ? `?${params.toString()}` : ''
  }`
  
  return apiFetch(path)
}

export async function fetchPurchaseRequests(
  query: PurchaseRequestQuery = {}
): Promise<PurchaseRequestListResponse> {
  const path = `/api/v1/procurement/purchase-requests${buildQueryString(query)}`
  return apiFetch(path)
}

export async function fetchPurchaseOrders(
  query: PurchaseOrderQuery
): Promise<PurchaseOrderListResponse> {
  const path = `/api/v1/procurement/purchase-orders${buildQueryString(query)}`
  return apiFetch(path)
}

export async function exportPurchaseOrdersExcel(
  query: Omit<PurchaseOrderQuery, 'page' | 'page_size'>
): Promise<{ blob: Blob; filename: string }> {
  const path = `/api/v1/procurement/purchase-orders/export${buildQueryString(query)}`
  const response = await apiFetchRaw(path)
  const blob = await response.blob()
  const excelBlob = blob.type
    ? blob
    : new Blob([blob], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
  return {
    blob: excelBlob,
    filename: parseDownloadFilename(response.headers.get('content-disposition')),
  }
}

export async function fetchPurchaseRequest(
  requestId: string
): Promise<PurchaseRequestApiResponse> {
  return apiFetch(`/api/v1/procurement/purchase-requests/${requestId}`)
}

function buildQueryString(query: Record<string, unknown>) {
  const params = new URLSearchParams()
  Object.entries(query).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return
    params.set(key, String(value))
  })
  return params.size ? `?${params.toString()}` : ''
}

function parseDownloadFilename(contentDisposition: string | null) {
  if (!contentDisposition) return '采购订单.xlsx'

  const utf8Match = contentDisposition.match(/filename\*=utf-8''([^;]+)/i)
  if (utf8Match?.[1]) {
    return decodeURIComponent(utf8Match[1])
  }

  const asciiMatch = contentDisposition.match(/filename="?([^";]+)"?/i)
  return asciiMatch?.[1] ?? '采购订单.xlsx'
}

export async function fetchContractRecords(
  params: ContractRecordQuery = {}
): Promise<ContractRecordListResponse> {
  const searchParams = new URLSearchParams()
  if (params.keyword) searchParams.set('keyword', params.keyword)
  if (params.page) searchParams.set('page', String(params.page))
  if (params.page_size) searchParams.set('page_size', String(params.page_size))
  const qs = searchParams.toString()
  return apiFetch<ContractRecordListResponse>(
    `/api/v1/procurement/contracts${qs ? `?${qs}` : ''}`
  )
}

export async function fetchContractRecord(id: string): Promise<ContractRecordApiResponse> {
  return apiFetch<ContractRecordApiResponse>(`/api/v1/procurement/contracts/${id}`)
}

export async function fetchContractFile(id: string, filename: string): Promise<{ blob: Blob; filename: string }> {
  const response = await apiFetchRaw(`/api/v1/procurement/contracts/${id}/file`)
  const blob = await response.blob()
  return { blob, filename }
}

export async function fetchSuppliers(
  params: SupplierRecordQuery = {}
): Promise<SupplierListResponse> {
  const searchParams = new URLSearchParams()
  if (params.keyword) searchParams.set('keyword', params.keyword)
  if (params.supplier_name) searchParams.set('supplier_name', params.supplier_name)
  if (params.material_name) searchParams.set('material_name', params.material_name)
  if (params.purchase_category) searchParams.set('purchase_category', params.purchase_category)
  if (params.page) searchParams.set('page', String(params.page))
  if (params.page_size) searchParams.set('page_size', String(params.page_size))
  const qs = searchParams.toString()
  return apiFetch<SupplierListResponse>(
    `/api/v1/procurement/suppliers${qs ? `?${qs}` : ''}`
  )
}

export async function recognizeInvoicePdf(
  headers: HeadersInit,
  formData: FormData
): Promise<InvoiceRecognitionResponse> {
  const json = await apiFetch('/api/v1/procurement/invoices/recognize', {
    method: 'POST',
    headers,
    body: formData,
  })
  return unwrapResponse(json)
}

export async function deleteInvoiceRecognitionRecord(
  headers: HeadersInit,
  recordId: string
): Promise<InvoiceRecognitionRecordDeleteResponse> {
  return apiFetch(`/api/v1/procurement/invoices/recognition-records/${recordId}`, {
    method: 'DELETE',
    headers,
  })
}

export async function deleteInvoiceRecognitionRecords(
  headers: HeadersInit,
  recordIds: string[]
): Promise<InvoiceRecognitionRecordDeleteResponse> {
  const body: InvoiceRecognitionRecordDeleteRequest = { ids: recordIds }
  return apiFetch('/api/v1/procurement/invoices/recognition-records/batch-delete', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  })
}

export async function createPurchaseRequest(
  headers: HeadersInit,
  payload: PurchaseRequestCreate
): Promise<PurchaseRequestApiResponse> {
  return apiFetch('/api/v1/procurement/purchase-requests', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  })
}

export async function updatePurchaseRequest(
  headers: HeadersInit,
  requestId: string,
  payload: PurchaseRequestUpdate
): Promise<PurchaseRequestApiResponse> {
  return apiFetch(`/api/v1/procurement/purchase-requests/${requestId}`, {
    method: 'PUT',
    headers,
    body: JSON.stringify(payload),
  })
}

export async function submitPurchaseRequest(
  headers: HeadersInit,
  requestId: string
): Promise<PurchaseRequestApiResponse> {
  return apiFetch(`/api/v1/procurement/purchase-requests/${requestId}/submit`, {
    method: 'POST',
    headers,
  })
}

export async function approvePurchaseRequest(
  headers: HeadersInit,
  requestId: string,
  payload: PurchaseApprovalRequest
): Promise<PurchaseRequestApiResponse> {
  return apiFetch(`/api/v1/procurement/purchase-requests/${requestId}/approve`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  })
}

export async function rejectPurchaseRequest(
  headers: HeadersInit,
  requestId: string,
  payload: PurchaseApprovalRequest
): Promise<PurchaseRequestApiResponse> {
  return apiFetch(`/api/v1/procurement/purchase-requests/${requestId}/reject`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  })
}

export async function generateProcurementContract(
  headers: HeadersInit,
  payload: ContractGenerateRequest
): Promise<ContractGenerateActionResult> {
  let response: Response
  try {
    response = await apiFetchRaw('/api/v1/procurement/contracts/generate', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    })
  } catch (err: unknown) {
    return { ok: false, message: formatError(err, '合同生成失败') }
  }

  const contentType =
    response.headers.get('content-type') ||
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  const filename =
    parseDownloadFilename(response.headers.get('content-disposition')) || '采购合同.docx'
  const arrayBuffer = await response.arrayBuffer()

  return {
    ok: true,
    filename,
    contentType,
    base64: Buffer.from(arrayBuffer).toString('base64'),
  }
}

export async function importSupplierTable(
  headers: HeadersInit,
  formData: FormData
): Promise<SupplierImportResponse> {
  return apiFetch<SupplierImportResponse>('/api/v1/procurement/suppliers/import', {
    method: 'POST',
    headers,
    body: formData,
  })
}
