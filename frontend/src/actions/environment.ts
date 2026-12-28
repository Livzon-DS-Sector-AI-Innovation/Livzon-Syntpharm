'use server'

import { revalidatePath } from 'next/cache'
import {
  batchConfirmMonitoringRecordsServer,
  confirmLdarRecordServer,
  confirmMonitoringRecordServer,
  confirmWasteRecordServer,
  createCarbonRecordServer,
  createDictionaryAliasServer,
  createWasteRecordServer,
  deleteDictionaryAliasServer,
  fetchModuleInfo,
  replaceCarbonRecordServer,
  retryReportDocumentServer,
  runCarbonRemindersServer,
  triggerWasteSyncServer,
  updateCarbonRecordServer,
  updateDictionaryAliasServer,
  updateLdarRecordServer,
  updateMonitoringRecordServer,
  updateWasteRecordServer,
  uploadMonitoringPlanServer,
  uploadReportBatchServer,
  voidCarbonRecordServer,
  voidLdarRecordServer,
  voidMonitoringRecordServer,
  voidWasteRecordServer,
} from '@/lib/api/server/environment'
import type {
  EnvActivatedCarbonCreate,
  EnvActivatedCarbonReplaceRequest,
  EnvActivatedCarbonUpdate,
  EnvDictionaryAliasCreate,
  EnvDictionaryAliasUpdate,
  EnvHazardousWasteCreate,
  EnvHazardousWasteUpdate,
  EnvLdarRecordUpdate,
  EnvMonitoringRecordUpdate,
  EnvReportType,
} from '@/types/environment'

export async function fetchModuleInfoAction() {
  return fetchModuleInfo()
}

export async function uploadReportBatchAction(reportType: EnvReportType, formData: FormData) {
  const res = await uploadReportBatchServer(reportType, formData)
  revalidatePath(`/environment/${reportType}`)
  revalidatePath('/environment')
  return res
}

export async function retryReportDocumentAction(docId: string, reportType: EnvReportType) {
  const res = await retryReportDocumentServer(docId)
  revalidatePath(`/environment/${reportType}`)
  return res
}

export async function updateMonitoringRecordAction(
  reportType: 'gas' | 'water',
  recordId: string,
  payload: EnvMonitoringRecordUpdate,
) {
  const res = await updateMonitoringRecordServer(reportType, recordId, payload)
  revalidatePath(`/environment/${reportType}`)
  return res
}

export async function confirmMonitoringRecordAction(reportType: 'gas' | 'water', recordId: string) {
  const res = await confirmMonitoringRecordServer(reportType, recordId)
  revalidatePath(`/environment/${reportType}`)
  revalidatePath('/environment/monitoring-plan')
  revalidatePath('/environment')
  return res
}

export async function batchConfirmMonitoringRecordsAction(reportType: 'gas' | 'water', ids: string[]) {
  const res = await batchConfirmMonitoringRecordsServer(reportType, ids)
  revalidatePath(`/environment/${reportType}`)
  revalidatePath('/environment/monitoring-plan')
  revalidatePath('/environment')
  return res
}

export async function voidMonitoringRecordAction(
  reportType: 'gas' | 'water',
  recordId: string,
  voidReason: string,
) {
  const res = await voidMonitoringRecordServer(reportType, recordId, voidReason)
  revalidatePath(`/environment/${reportType}`)
  revalidatePath('/environment/monitoring-plan')
  revalidatePath('/environment')
  return res
}

export async function updateLdarRecordAction(recordId: string, payload: EnvLdarRecordUpdate) {
  const res = await updateLdarRecordServer(recordId, payload)
  revalidatePath('/environment/ldar')
  return res
}

export async function confirmLdarRecordAction(recordId: string) {
  const res = await confirmLdarRecordServer(recordId)
  revalidatePath('/environment/ldar')
  revalidatePath('/environment')
  return res
}

export async function voidLdarRecordAction(recordId: string, voidReason: string) {
  const res = await voidLdarRecordServer(recordId, voidReason)
  revalidatePath('/environment/ldar')
  revalidatePath('/environment')
  return res
}

export async function createDictionaryAliasAction(payload: EnvDictionaryAliasCreate) {
  const res = await createDictionaryAliasServer(payload)
  revalidatePath('/environment/hazardous-waste')
  revalidatePath('/environment/settings')
  return res
}

export async function updateDictionaryAliasAction(aliasId: string, payload: EnvDictionaryAliasUpdate) {
  const res = await updateDictionaryAliasServer(aliasId, payload)
  revalidatePath('/environment/hazardous-waste')
  revalidatePath('/environment/settings')
  return res
}

export async function deleteDictionaryAliasAction(aliasId: string) {
  const res = await deleteDictionaryAliasServer(aliasId)
  revalidatePath('/environment/hazardous-waste')
  revalidatePath('/environment/settings')
  return res
}

export async function createWasteRecordAction(payload: EnvHazardousWasteCreate) {
  const res = await createWasteRecordServer(payload)
  revalidatePath('/environment/hazardous-waste')
  revalidatePath('/environment')
  return res
}

export async function updateWasteRecordAction(recordId: string, payload: EnvHazardousWasteUpdate) {
  const res = await updateWasteRecordServer(recordId, payload)
  revalidatePath('/environment/hazardous-waste')
  return res
}

export async function confirmWasteRecordAction(recordId: string) {
  const res = await confirmWasteRecordServer(recordId)
  revalidatePath('/environment/hazardous-waste')
  revalidatePath('/environment')
  return res
}

export async function voidWasteRecordAction(recordId: string, voidReason: string) {
  const res = await voidWasteRecordServer(recordId, voidReason)
  revalidatePath('/environment/hazardous-waste')
  revalidatePath('/environment')
  return res
}

export async function triggerWasteSyncAction() {
  const res = await triggerWasteSyncServer()
  revalidatePath('/environment/hazardous-waste')
  revalidatePath('/environment/settings')
  revalidatePath('/environment')
  return res
}

export async function createCarbonRecordAction(payload: EnvActivatedCarbonCreate) {
  const res = await createCarbonRecordServer(payload)
  revalidatePath('/environment/activated-carbon')
  revalidatePath('/environment')
  return res
}

export async function updateCarbonRecordAction(recordId: string, payload: EnvActivatedCarbonUpdate) {
  const res = await updateCarbonRecordServer(recordId, payload)
  revalidatePath('/environment/activated-carbon')
  return res
}

export async function replaceCarbonRecordAction(recordId: string, payload: EnvActivatedCarbonReplaceRequest) {
  const res = await replaceCarbonRecordServer(recordId, payload)
  revalidatePath('/environment/activated-carbon')
  revalidatePath('/environment')
  return res
}

export async function voidCarbonRecordAction(recordId: string, voidReason: string) {
  const res = await voidCarbonRecordServer(recordId, voidReason)
  revalidatePath('/environment/activated-carbon')
  revalidatePath('/environment')
  return res
}

export async function runCarbonRemindersAction() {
  const res = await runCarbonRemindersServer()
  revalidatePath('/environment/activated-carbon')
  revalidatePath('/environment')
  return res
}

export async function uploadMonitoringPlanAction(formData: FormData) {
  const res = await uploadMonitoringPlanServer(formData)
  revalidatePath('/environment/monitoring-plan')
  revalidatePath('/environment')
  return res
}
