'use server'

import { revalidatePath } from 'next/cache'
import type {
  InstrumentCreate,
  InstrumentUpdate,
  InstrumentFilter,
  CalibrationRuleCreate,
  CalibrationRuleUpdate,
  CalibrationRecordCreate,
  CalibrationRecordUpdate,
  CalibrationRecordFilter,
  AIRecognizedInstrumentInfo,
  ReminderConfigCreate,
  ReminderConfigUpdate,
} from '@/types/instrument'
import {
  getInstruments as fetchInstruments,
  getInstrument as fetchInstrument,
  createInstrument as apiCreateInstrument,
  updateInstrument as apiUpdateInstrument,
  deleteInstrument as apiDeleteInstrument,
  deactivateInstrument as apiDeactivateInstrument,
  getUpcomingCalibrations as apiGetUpcomingCalibrations,
  getCalibrationRules as apiGetCalibrationRules,
  getCalibrationRule as apiGetCalibrationRule,
  createCalibrationRule as apiCreateCalibrationRule,
  updateCalibrationRule as apiUpdateCalibrationRule,
  deleteCalibrationRule as apiDeleteCalibrationRule,
  getCalibrationRecords as apiGetCalibrationRecords,
  getCalibrationRecord as apiGetCalibrationRecord,
  createCalibrationRecord as apiCreateCalibrationRecord,
  updateCalibrationRecord as apiUpdateCalibrationRecord,
  deleteCalibrationRecord as apiDeleteCalibrationRecord,
  submitCalibrationRecord as apiSubmitCalibrationRecord,
  approveCalibrationRecordByAdmin as apiApproveCalibrationRecordByAdmin,
  approveCalibrationRecordByQA as apiApproveCalibrationRecordByQA,
  rejectCalibrationRecord as apiRejectCalibrationRecord,
  submitRecognizeInstrumentLabel as apiSubmitRecognizeInstrumentLabel,
  getUpcomingCalibrationRecords as apiGetUpcomingCalibrationRecords,
  getRecordsForReminder as apiGetRecordsForReminder,
  sendCalibrationReminder as apiSendCalibrationReminder,
  getReminderConfigs as apiGetReminderConfigs,
  createReminderConfig as apiCreateReminderConfig,
  updateReminderConfig as apiUpdateReminderConfig,
  deleteReminderConfig as apiDeleteReminderConfig,
  autoTriggerReminders as apiAutoTriggerReminders,
  fetchInstrumentJob as apiFetchInstrumentJob,
  resolveFeishuUser as apiResolveFeishuUser,
} from '@/lib/api/server/instrument'

export async function getInstruments(params: InstrumentFilter = {}) {
  return fetchInstruments(params)
}

export async function getInstrument(id: string) {
  return fetchInstrument(id)
}

export async function createInstrument(data: InstrumentCreate) {
  const response = await apiCreateInstrument(data)
  //: 仪器提醒已迁至模块配置页签；客户端缓存请用 invalidateQueries 失效
  revalidatePath('/quality/settings')
  return response
}

export async function updateInstrument(id: string, data: InstrumentUpdate) {
  const response = await apiUpdateInstrument(id, data)
  revalidatePath('/quality/settings')
  return response
}

export async function deleteInstrument(id: string) {
  const response = await apiDeleteInstrument(id)
  revalidatePath('/quality/settings')
  return response
}

export async function deactivateInstrument(id: string, reason: string) {
  const response = await apiDeactivateInstrument(id, reason)
  revalidatePath('/quality/settings')
  return response
}

export async function getUpcomingCalibrations(days: number = 30) {
  return apiGetUpcomingCalibrations(days)
}

export async function getCalibrationRules(instrumentId?: string) {
  return apiGetCalibrationRules(instrumentId)
}

export async function getCalibrationRule(id: string) {
  return apiGetCalibrationRule(id)
}

export async function createCalibrationRule(data: CalibrationRuleCreate) {
  const response = await apiCreateCalibrationRule(data)
  revalidatePath('/quality/settings')
  return response
}

export async function updateCalibrationRule(id: string, data: CalibrationRuleUpdate) {
  const response = await apiUpdateCalibrationRule(id, data)
  revalidatePath('/quality/settings')
  return response
}

export async function deleteCalibrationRule(id: string) {
  const response = await apiDeleteCalibrationRule(id)
  revalidatePath('/quality/settings')
  return response
}

export async function getCalibrationRecords(params: CalibrationRecordFilter = {}) {
  return apiGetCalibrationRecords(params)
}

export async function getCalibrationRecord(id: string) {
  return apiGetCalibrationRecord(id)
}

export async function createCalibrationRecord(data: CalibrationRecordCreate) {
  const response = await apiCreateCalibrationRecord(data)
  revalidatePath('/quality/settings')
  return response
}

export async function updateCalibrationRecord(id: string, data: CalibrationRecordUpdate) {
  const response = await apiUpdateCalibrationRecord(id, data)
  revalidatePath('/quality/settings')
  return response
}

export async function deleteCalibrationRecord(id: string) {
  const response = await apiDeleteCalibrationRecord(id)
  revalidatePath('/quality/settings')
  return response
}

export async function submitCalibrationRecord(id: string) {
  const response = await apiSubmitCalibrationRecord(id)
  revalidatePath('/quality/settings')
  return response
}

export async function approveCalibrationRecordByAdmin(id: string) {
  const response = await apiApproveCalibrationRecordByAdmin(id)
  revalidatePath('/quality/settings')
  return response
}

export async function approveCalibrationRecordByQA(id: string) {
  const response = await apiApproveCalibrationRecordByQA(id)
  revalidatePath('/quality/settings')
  return response
}

export async function rejectCalibrationRecord(id: string, comments: string) {
  const response = await apiRejectCalibrationRecord(id, comments)
  revalidatePath('/quality/settings')
  return response
}

export async function submitRecognizeInstrumentLabel(file: File) {
  return apiSubmitRecognizeInstrumentLabel(file)
}

export async function recognizeInstrumentLabel(file: File): Promise<AIRecognizedInstrumentInfo> {
  const accepted = await apiSubmitRecognizeInstrumentLabel(file)
  const deadline = Date.now() + 120_000
  for (;;) {
    const state = await apiFetchInstrumentJob(accepted.job_id)
    if (state.status === 'done') {
      return (state.result ?? {}) as AIRecognizedInstrumentInfo
    }
    if (state.status === 'failed') {
      throw new Error(state.error || '仪器标签识别失败')
    }
    if (Date.now() > deadline) {
      throw new Error('识别任务超时，请稍后重试')
    }
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
}

export async function getUpcomingCalibrationRecords(days: number = 30) {
  return apiGetUpcomingCalibrationRecords(days)
}

export async function getRecordsForReminder(days: number = 30) {
  return apiGetRecordsForReminder(days)
}

export async function sendCalibrationReminder(configId: string, days: number = 30) {
  return apiSendCalibrationReminder(configId, days)
}

export async function getReminderConfigs() {
  return apiGetReminderConfigs()
}

export async function createReminderConfig(data: ReminderConfigCreate) {
  return apiCreateReminderConfig(data)
}

export async function updateReminderConfig(id: string, data: ReminderConfigUpdate) {
  return apiUpdateReminderConfig(id, data)
}

export async function deleteReminderConfig(id: string) {
  return apiDeleteReminderConfig(id)
}

export async function autoTriggerReminders() {
  return apiAutoTriggerReminders()
}

export async function fetchInstrumentJob(jobId: string) {
  return apiFetchInstrumentJob(jobId)
}

export async function resolveFeishuUser(mobile?: string, email?: string) {
  return apiResolveFeishuUser(mobile, email)
}