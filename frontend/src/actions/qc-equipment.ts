'use server'

import { revalidatePath } from 'next/cache'

import {
  batchCreateQcReminderRecipients,
  batchDeleteQcEquipments,
  confirmQcEquipmentImport,
  createQcEquipment,
  createQcEquipmentExport,
  createQcReminderRecipient,
  deleteQcEquipment,
  deleteQcReminderRecipient,
  pushQcEquipmentReminders,
  reactivateQcEquipment,
  recordQcEquipmentCalibration,
  resetQcEquipmentUserView,
  saveQcEquipmentUserView,
  scheduleQcEquipmentCalibration,
  updateQcEquipment,
  updateQcEquipmentSettings,
  updateQcReminderRecipient,
  uploadQcEquipmentImport,
} from '@/lib/api/server/qc-equipment'
import type {
  QcEquipmentActionPayload,
  QcEquipmentBatchDeleteInput,
  QcEquipmentBatchDeletePayload,
  QcEquipmentCalibrationRecordInput,
  QcEquipmentCreateInput,
  QcEquipmentItem,
  QcEquipmentReactivateInput,
  QcEquipmentScheduleInput,
  QcEquipmentSettingsPayload,
  QcEquipmentSettingsUpdateInput,
  QcEquipmentUpdateInput,
  QcExportCreateInput,
  QcExportTaskStatus,
  QcImportBatchStatus,
  QcImportConfirmInput,
  QcReminderPushInput,
  QcReminderPushResult,
  QcReminderRecipientBatchCreateInput,
  QcReminderRecipientCreateInput,
  QcReminderRecipientItem,
  QcReminderRecipientUpdateInput,
  QcUserViewItem,
  QcUserViewUpdateInput,
} from '@/types/qc-equipment'

const PAGE_PATH = '/quality/qc-equipment'

export async function createQcEquipmentAction(input: QcEquipmentCreateInput): Promise<QcEquipmentItem> {
  const item = await createQcEquipment(input)
  revalidatePath(PAGE_PATH)
  return item
}

export async function updateQcEquipmentAction(
  equipmentId: string,
  input: QcEquipmentUpdateInput,
): Promise<QcEquipmentItem> {
  const item = await updateQcEquipment(equipmentId, input)
  revalidatePath(PAGE_PATH)
  return item
}

export async function deleteQcEquipmentAction(equipmentId: string): Promise<QcEquipmentActionPayload> {
  const res = await deleteQcEquipment(equipmentId)
  revalidatePath(PAGE_PATH)
  return res
}

export async function batchDeleteQcEquipmentsAction(
  input: QcEquipmentBatchDeleteInput,
): Promise<QcEquipmentBatchDeletePayload> {
  const res = await batchDeleteQcEquipments(input)
  revalidatePath(PAGE_PATH)
  return res
}

export async function reactivateQcEquipmentAction(
  equipmentId: string,
  input: QcEquipmentReactivateInput,
): Promise<QcEquipmentItem> {
  const item = await reactivateQcEquipment(equipmentId, input)
  revalidatePath(PAGE_PATH)
  return item
}

export async function scheduleQcEquipmentCalibrationAction(
  equipmentId: string,
  input: QcEquipmentScheduleInput,
): Promise<QcEquipmentItem> {
  const item = await scheduleQcEquipmentCalibration(equipmentId, input)
  revalidatePath(PAGE_PATH)
  return item
}

export async function recordQcEquipmentCalibrationAction(
  equipmentId: string,
  input: QcEquipmentCalibrationRecordInput,
): Promise<QcEquipmentItem> {
  const item = await recordQcEquipmentCalibration(equipmentId, input)
  revalidatePath(PAGE_PATH)
  return item
}

export async function uploadQcEquipmentImportAction(formData: FormData): Promise<QcImportBatchStatus> {
  return uploadQcEquipmentImport(formData)
}

export async function confirmQcEquipmentImportAction(
  batchId: string,
  input: QcImportConfirmInput,
): Promise<QcImportBatchStatus> {
  const res = await confirmQcEquipmentImport(batchId, input)
  revalidatePath(PAGE_PATH)
  return res
}

export async function createQcEquipmentExportAction(input: QcExportCreateInput): Promise<QcExportTaskStatus> {
  return createQcEquipmentExport(input)
}

export async function pushQcEquipmentRemindersAction(
  input: QcReminderPushInput,
): Promise<QcReminderPushResult> {
  return pushQcEquipmentReminders(input)
}

export async function saveQcEquipmentUserViewAction(input: QcUserViewUpdateInput): Promise<QcUserViewItem> {
  return saveQcEquipmentUserView(input)
}

export async function resetQcEquipmentUserViewAction(): Promise<QcEquipmentActionPayload> {
  return resetQcEquipmentUserView()
}

export async function createQcReminderRecipientAction(
  input: QcReminderRecipientCreateInput,
): Promise<QcReminderRecipientItem> {
  return createQcReminderRecipient(input)
}

export async function batchCreateQcReminderRecipientsAction(
  input: QcReminderRecipientBatchCreateInput,
): Promise<QcReminderRecipientItem[]> {
  return batchCreateQcReminderRecipients(input)
}

export async function updateQcReminderRecipientAction(
  recipientId: string,
  input: QcReminderRecipientUpdateInput,
): Promise<QcReminderRecipientItem> {
  return updateQcReminderRecipient(recipientId, input)
}

export async function deleteQcReminderRecipientAction(
  recipientId: string,
): Promise<QcEquipmentActionPayload> {
  return deleteQcReminderRecipient(recipientId)
}

export async function updateQcEquipmentSettingsAction(
  input: QcEquipmentSettingsUpdateInput,
): Promise<QcEquipmentSettingsPayload> {
  const res = await updateQcEquipmentSettings(input)
  revalidatePath(PAGE_PATH)
  return res
}
