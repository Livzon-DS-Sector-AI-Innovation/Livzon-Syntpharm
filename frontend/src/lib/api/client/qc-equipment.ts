/**
 * QC 设备台账：浏览器只读 API（严格仅含 GET 请求，写操作统一走 Server Actions）。
 */

import { apiGet, apiGetWithMeta, fetchBlob } from '@/lib/api/client'
import type {
  QcAuditLogItem,
  QcCalibrationDashboardPayload,
  QcDashboardQuery,
  QcEquipmentItem,
  QcEquipmentListPayload,
  QcEquipmentListQuery,
  QcEquipmentSettingsPayload,
  QcExportTaskStatus,
  QcImportBatchStatus,
  QcImportRowItem,
  QcLocationNode,
  QcPaginationMeta,
  QcReminderLogItem,
  QcReminderRecipientItem,
  QcUserViewItem,
} from '@/types/qc-equipment'

const BASE = '/api/v1/quality/qc-equipment'

function toQueryString(params: Record<string, unknown>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item !== undefined && item !== null && item !== '') {
          search.append(key, String(item))
        }
      }
    } else {
      search.set(key, String(value))
    }
  }
  const str = search.toString()
  return str ? `?${str}` : ''
}

export async function fetchQcEquipmentsClient(
  params: QcEquipmentListQuery,
): Promise<{ data: QcEquipmentListPayload; meta?: QcPaginationMeta }> {
  const qs = toQueryString(params as Record<string, unknown>)
  const res = await apiGetWithMeta<QcEquipmentListPayload>(`${BASE}/equipments${qs}`)
  return {
    data: res.data,
    meta: res.meta as QcPaginationMeta | undefined,
  }
}

export async function fetchQcEquipmentDetailClient(equipmentId: string): Promise<QcEquipmentItem> {
  return apiGet<QcEquipmentItem>(`${BASE}/equipments/${equipmentId}`)
}

export async function fetchQcEquipmentDashboardClient(
  params: QcDashboardQuery,
): Promise<{ data: QcCalibrationDashboardPayload; meta?: QcPaginationMeta }> {
  const qs = toQueryString(params as unknown as Record<string, unknown>)
  const res = await apiGetWithMeta<QcCalibrationDashboardPayload>(`${BASE}/dashboard${qs}`)
  return {
    data: res.data,
    meta: res.meta as QcPaginationMeta | undefined,
  }
}

export async function fetchQcEquipmentViewClient(): Promise<QcUserViewItem> {
  return apiGet<QcUserViewItem>(`${BASE}/view`)
}

export async function fetchQcEquipmentLocationsClient(): Promise<QcLocationNode[]> {
  return apiGet<QcLocationNode[]>(`${BASE}/locations`)
}

export async function fetchQcEquipmentSettingsClient(): Promise<QcEquipmentSettingsPayload> {
  return apiGet<QcEquipmentSettingsPayload>(`${BASE}/settings`)
}

export async function fetchQcEquipmentAuditLogsClient(params: {
  equipment_id?: string
  action?: string
  keyword?: string
  page?: number
  page_size?: number
}): Promise<{ data: QcAuditLogItem[]; meta?: QcPaginationMeta }> {
  const qs = toQueryString(params)
  const res = await apiGetWithMeta<QcAuditLogItem[]>(`${BASE}/audit-logs${qs}`)
  return { data: res.data, meta: res.meta as QcPaginationMeta | undefined }
}

export async function fetchQcEquipmentReminderLogsClient(params: {
  equipment_id?: string
  cal_type?: string
  trigger_type?: string
  status?: string
  keyword?: string
  page?: number
  page_size?: number
}): Promise<{ data: QcReminderLogItem[]; meta?: QcPaginationMeta }> {
  const qs = toQueryString(params)
  const res = await apiGetWithMeta<QcReminderLogItem[]>(`${BASE}/reminders/logs${qs}`)
  return { data: res.data, meta: res.meta as QcPaginationMeta | undefined }
}

export async function fetchQcEquipmentRecipientsClient(params?: {
  scope_type?: string
  team_dept_id?: string
}): Promise<QcReminderRecipientItem[]> {
  const qs = toQueryString((params ?? {}) as Record<string, unknown>)
  return apiGet<QcReminderRecipientItem[]>(`${BASE}/recipients${qs}`)
}

export async function fetchQcImportBatchClient(batchId: string): Promise<QcImportBatchStatus> {
  return apiGet<QcImportBatchStatus>(`${BASE}/imports/${batchId}`)
}

export async function fetchQcImportRowsClient(
  batchId: string,
  params: { status?: string; page?: number; page_size?: number },
): Promise<{ data: QcImportRowItem[]; meta?: QcPaginationMeta }> {
  const qs = toQueryString(params)
  const res = await apiGetWithMeta<QcImportRowItem[]>(`${BASE}/imports/${batchId}/rows${qs}`)
  return { data: res.data, meta: res.meta as QcPaginationMeta | undefined }
}

export async function fetchQcExportTaskClient(exportId: string): Promise<QcExportTaskStatus> {
  return apiGet<QcExportTaskStatus>(`${BASE}/exports/${exportId}`)
}

export function getQcTemplateDownloadUrl(): string {
  return `${BASE}/template`
}

export function getQcImportFailedExportUrl(batchId: string): string {
  return `${BASE}/imports/${batchId}/failed-export`
}

export function getQcExportDownloadUrl(exportId: string): string {
  return `${BASE}/exports/${exportId}/download`
}

export async function downloadQcTemplateBlobClient(): Promise<Blob> {
  return fetchBlob(getQcTemplateDownloadUrl(), { cache: 'no-store' })
}

export async function downloadQcImportFailedBlobClient(batchId: string): Promise<Blob> {
  return fetchBlob(getQcImportFailedExportUrl(batchId), { cache: 'no-store' })
}

export async function downloadQcExportBlobClient(exportId: string): Promise<Blob> {
  return fetchBlob(getQcExportDownloadUrl(exportId), { cache: 'no-store' })
}
