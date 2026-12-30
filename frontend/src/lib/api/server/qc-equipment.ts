/**
 * QC 设备台账：服务端 API 封装（供 Server Actions 与 Server Component 调用）。
 */

import { apiFetch, unwrapResponse } from '@/lib/api/server/base'
import type {
  QcEquipmentActionPayload,
  QcEquipmentActionResponse,
  QcEquipmentBatchDeleteInput,
  QcEquipmentBatchDeletePayload,
  QcEquipmentBatchDeleteResponse,
  QcEquipmentCalibrationRecordInput,
  QcEquipmentCreateInput,
  QcEquipmentDetailResponse,
  QcEquipmentItem,
  QcEquipmentReactivateInput,
  QcEquipmentScheduleInput,
  QcEquipmentSettingsPayload,
  QcEquipmentSettingsResponse,
  QcEquipmentSettingsUpdateInput,
  QcEquipmentUpdateInput,
  QcExportCreateInput,
  QcExportTaskCreateResponse,
  QcExportTaskStatus,
  QcImportBatchCreateResponse,
  QcImportBatchStatus,
  QcImportBatchStatusResponse,
  QcImportConfirmInput,
  QcReminderPushInput,
  QcReminderPushResponse,
  QcReminderPushResult,
  QcReminderRecipientBatchCreateInput,
  QcReminderRecipientCreateInput,
  QcReminderRecipientItem,
  QcReminderRecipientListResponse,
  QcReminderRecipientResponse,
  QcReminderRecipientUpdateInput,
  QcUserViewItem,
  QcUserViewResponse,
  QcUserViewUpdateInput,
} from '@/types/qc-equipment'

const BASE = '/api/v1/quality/qc-equipment'

export async function createQcEquipment(input: QcEquipmentCreateInput): Promise<QcEquipmentItem> {
  const raw = await apiFetch<QcEquipmentDetailResponse>(`${BASE}/equipments`, {
    method: 'POST',
    body: JSON.stringify(input),
  })
  return unwrapResponse(raw) as QcEquipmentItem
}

export async function updateQcEquipment(
  equipmentId: string,
  input: QcEquipmentUpdateInput,
): Promise<QcEquipmentItem> {
  const raw = await apiFetch<QcEquipmentDetailResponse>(`${BASE}/equipments/${equipmentId}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  })
  return unwrapResponse(raw) as QcEquipmentItem
}

export async function deleteQcEquipment(equipmentId: string): Promise<QcEquipmentActionPayload> {
  const raw = await apiFetch<QcEquipmentActionResponse>(`${BASE}/equipments/${equipmentId}`, {
    method: 'DELETE',
  })
  return unwrapResponse(raw) as QcEquipmentActionPayload
}

export async function batchDeleteQcEquipments(
  input: QcEquipmentBatchDeleteInput,
): Promise<QcEquipmentBatchDeletePayload> {
  const raw = await apiFetch<QcEquipmentBatchDeleteResponse>(`${BASE}/equipments/batch-delete`, {
    method: 'POST',
    body: JSON.stringify(input),
  })
  return unwrapResponse(raw) as QcEquipmentBatchDeletePayload
}

export async function reactivateQcEquipment(
  equipmentId: string,
  input: QcEquipmentReactivateInput,
): Promise<QcEquipmentItem> {
  const raw = await apiFetch<QcEquipmentDetailResponse>(`${BASE}/equipments/${equipmentId}/reactivate`, {
    method: 'POST',
    body: JSON.stringify(input),
  })
  return unwrapResponse(raw) as QcEquipmentItem
}

export async function scheduleQcEquipmentCalibration(
  equipmentId: string,
  input: QcEquipmentScheduleInput,
): Promise<QcEquipmentItem> {
  const raw = await apiFetch<QcEquipmentDetailResponse>(`${BASE}/equipments/${equipmentId}/schedule`, {
    method: 'POST',
    body: JSON.stringify(input),
  })
  return unwrapResponse(raw) as QcEquipmentItem
}

export async function recordQcEquipmentCalibration(
  equipmentId: string,
  input: QcEquipmentCalibrationRecordInput,
): Promise<QcEquipmentItem> {
  const raw = await apiFetch<QcEquipmentDetailResponse>(
    `${BASE}/equipments/${equipmentId}/calibration-record`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  )
  return unwrapResponse(raw) as QcEquipmentItem
}

export async function uploadQcEquipmentImport(formData: FormData): Promise<QcImportBatchStatus> {
  const raw = await apiFetch<QcImportBatchCreateResponse>(`${BASE}/imports/upload`, {
    method: 'POST',
    body: formData,
  })
  return unwrapResponse(raw) as QcImportBatchStatus
}

export async function confirmQcEquipmentImport(
  batchId: string,
  input: QcImportConfirmInput,
): Promise<QcImportBatchStatus> {
  const raw = await apiFetch<QcImportBatchStatusResponse>(`${BASE}/imports/${batchId}/confirm`, {
    method: 'POST',
    body: JSON.stringify(input),
  })
  return unwrapResponse(raw) as QcImportBatchStatus
}

export async function createQcEquipmentExport(input: QcExportCreateInput): Promise<QcExportTaskStatus> {
  const raw = await apiFetch<QcExportTaskCreateResponse>(`${BASE}/exports`, {
    method: 'POST',
    body: JSON.stringify(input),
  })
  return unwrapResponse(raw) as QcExportTaskStatus
}

export async function pushQcEquipmentReminders(input: QcReminderPushInput): Promise<QcReminderPushResult> {
  const raw = await apiFetch<QcReminderPushResponse>(`${BASE}/reminders/push`, {
    method: 'POST',
    body: JSON.stringify(input),
  })
  return unwrapResponse(raw) as QcReminderPushResult
}

export async function saveQcEquipmentUserView(input: QcUserViewUpdateInput): Promise<QcUserViewItem> {
  const raw = await apiFetch<QcUserViewResponse>(`${BASE}/view`, {
    method: 'PUT',
    body: JSON.stringify(input),
  })
  return unwrapResponse(raw) as QcUserViewItem
}

export async function resetQcEquipmentUserView(): Promise<QcEquipmentActionPayload> {
  const raw = await apiFetch<QcEquipmentActionResponse>(`${BASE}/view`, {
    method: 'DELETE',
  })
  return unwrapResponse(raw) as QcEquipmentActionPayload
}

export async function createQcReminderRecipient(
  input: QcReminderRecipientCreateInput,
): Promise<QcReminderRecipientItem> {
  const raw = await apiFetch<QcReminderRecipientResponse>(`${BASE}/recipients`, {
    method: 'POST',
    body: JSON.stringify(input),
  })
  return unwrapResponse(raw) as QcReminderRecipientItem
}

export async function batchCreateQcReminderRecipients(
  input: QcReminderRecipientBatchCreateInput,
): Promise<QcReminderRecipientItem[]> {
  const raw = await apiFetch<QcReminderRecipientListResponse>(`${BASE}/recipients/batch`, {
    method: 'POST',
    body: JSON.stringify(input),
  })
  return unwrapResponse(raw) as QcReminderRecipientItem[]
}

export async function updateQcReminderRecipient(
  recipientId: string,
  input: QcReminderRecipientUpdateInput,
): Promise<QcReminderRecipientItem> {
  const raw = await apiFetch<QcReminderRecipientResponse>(`${BASE}/recipients/${recipientId}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  })
  return unwrapResponse(raw) as QcReminderRecipientItem
}

export async function deleteQcReminderRecipient(recipientId: string): Promise<QcEquipmentActionPayload> {
  const raw = await apiFetch<QcEquipmentActionResponse>(`${BASE}/recipients/${recipientId}`, {
    method: 'DELETE',
  })
  return unwrapResponse(raw) as QcEquipmentActionPayload
}

export async function updateQcEquipmentSettings(
  input: QcEquipmentSettingsUpdateInput,
): Promise<QcEquipmentSettingsPayload> {
  const raw = await apiFetch<QcEquipmentSettingsResponse>(`${BASE}/settings`, {
    method: 'PUT',
    body: JSON.stringify(input),
  })
  return unwrapResponse(raw) as QcEquipmentSettingsPayload
}
