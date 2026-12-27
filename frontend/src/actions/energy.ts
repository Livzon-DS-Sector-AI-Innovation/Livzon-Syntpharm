'use server'

import { revalidatePath } from 'next/cache'
import type { components, operations } from '@/types/generated/schema'
import {
  fetchEnergyDevices,
  fetchEnergyDeviceById,
  createEnergyDevice as apiCreateDevice,
  updateEnergyDevice as apiUpdateDevice,
  deleteEnergyDevice as apiDeleteDevice,
  fetchEnergyData,
  fetchEnergyOverview,
  triggerCollect as apiTriggerCollect,
  fetchCollectLogs,
  fetchAlertRules,
  fetchAlertRuleById,
  createAlertRule as apiCreateAlertRule,
  updateAlertRule as apiUpdateAlertRule,
  deleteAlertRule as apiDeleteAlertRule,
  fetchAlertRecords,
  processAlertRecord as apiProcessAlertRecord,
  deleteAlertRecord as apiDeleteAlertRecord,
  fetchWorkshops,
  fetchWorkshopById,
  createWorkshop as apiCreateWorkshop,
  updateWorkshop as apiUpdateWorkshop,
  deleteWorkshop as apiDeleteWorkshop,
  fetchMonthlyRecords,
  fetchMonthlyRecordById,
  createMonthlyRecord as apiCreateMonthlyRecord,
  deleteMonthlyRecord as apiDeleteMonthlyRecord,
  importFromFeishu as apiImportFromFeishu,
  crossImportFromBitable as apiCrossImportFromBitable,
  syncBitableDailyData as apiSyncBitableDailyData,
  checkAlerts as apiCheckAlerts,
  fetchAlertDates as apiFetchAlertDates,
  createTarget as apiCreateTarget,
  updateTarget as apiUpdateTarget,
  submitEnergyAnalysisJob as apiSubmitEnergyAnalysisJob,
} from '@/lib/api/server/energy'
import type {
  CreateDeviceInput,
  UpdateDeviceInput,
  CreateRuleInput,
  UpdateRuleInput,
  CreateWorkshopInput,
  UpdateWorkshopInput,
  CreateMonthlyRecordInput,
  FeishuImportRequest,
  BitableCrossImportRequest,
  ProcessRecordInput,
  EnergyOverviewData,
} from '@/types/energy'

// 数据源配置 Server Actions

export async function getEnergyDevices(
  params?: operations['list_device_configs_api_v1_energy_devices_get']['parameters']['query'],
) {
  return fetchEnergyDevices(params)
}

export async function getEnergyDeviceById(id: string) {
  return fetchEnergyDeviceById(id)
}

export async function createEnergyDevice(data: CreateDeviceInput) {
  const result = await apiCreateDevice(data)
  revalidatePath('/energy/devices')
  return result
}

export async function updateEnergyDevice(id: string, data: UpdateDeviceInput) {
  const result = await apiUpdateDevice(id, data)
  revalidatePath('/energy/devices')
  return result
}

export async function deleteEnergyDevice(id: string) {
  await apiDeleteDevice(id)
  revalidatePath('/energy/devices')
}

// 能耗数据 Server Actions

export async function getEnergyData(
  params: operations['list_energy_data_api_v1_energy_data_get']['parameters']['query'],
) {
  return fetchEnergyData(params)
}

export async function getEnergyOverview(
  params: operations['get_energy_overview_api_v1_energy_overview_get']['parameters']['query'],
): Promise<EnergyOverviewData> {
  return fetchEnergyOverview(params)
}

export async function triggerCollect(platformCode?: string) {
  const result = await apiTriggerCollect(platformCode)
  revalidatePath('/energy/collect-logs')
  return result
}

// 采集日志 Server Actions

export async function getCollectLogs(
  params?: operations['list_collect_logs_api_v1_energy_collect_logs_get']['parameters']['query'],
) {
  return fetchCollectLogs(params)
}

// 预警规则 Server Actions

export async function getAlertRules(
  params?: operations['list_alert_rules_api_v1_energy_alerts_rules_get']['parameters']['query'],
) {
  return fetchAlertRules(params)
}

export async function getAlertRuleById(id: string) {
  return fetchAlertRuleById(id)
}

export async function createAlertRule(data: CreateRuleInput) {
  const result = await apiCreateAlertRule(data)
  revalidatePath('/energy/alerts')
  return result
}

export async function updateAlertRule(id: string, data: UpdateRuleInput) {
  const result = await apiUpdateAlertRule(id, data)
  revalidatePath('/energy/alerts')
  return result
}

export async function deleteAlertRule(id: string) {
  await apiDeleteAlertRule(id)
  revalidatePath('/energy/alerts')
}

// 预警记录 Server Actions

export async function getAlertRecords(
  params?: operations['list_alert_records_api_v1_energy_alerts_records_get']['parameters']['query'],
) {
  return fetchAlertRecords(params)
}

export async function processAlertRecord(id: string, data: ProcessRecordInput) {
  const result = await apiProcessAlertRecord(id, data)
  revalidatePath('/energy/alerts')
  return result
}

export async function deleteAlertRecord(id: string) {
  await apiDeleteAlertRecord(id)
  revalidatePath('/energy/alerts')
}

// 车间管理 Server Actions

export async function getWorkshops(
  params?: operations['list_workshops_api_v1_energy_workshops_get']['parameters']['query'],
) {
  return fetchWorkshops(params)
}

export async function getWorkshopById(id: string) {
  return fetchWorkshopById(id)
}

export async function createWorkshopAction(data: CreateWorkshopInput) {
  const result = await apiCreateWorkshop(data)
  revalidatePath('/energy/workshops')
  return result
}

export async function updateWorkshopAction(id: string, data: UpdateWorkshopInput) {
  const result = await apiUpdateWorkshop(id, data)
  revalidatePath('/energy/workshops')
  return result
}

export async function deleteWorkshopAction(id: string) {
  await apiDeleteWorkshop(id)
  revalidatePath('/energy/workshops')
}

// 月度记录 Server Actions

export async function getMonthlyRecords(
  params?: operations['list_monthly_records_api_v1_energy_monthly_get']['parameters']['query'],
) {
  return fetchMonthlyRecords(params)
}

export async function getMonthlyRecordById(id: string) {
  return fetchMonthlyRecordById(id)
}

export async function createMonthlyRecordAction(data: CreateMonthlyRecordInput) {
  const result = await apiCreateMonthlyRecord(data)
  revalidatePath('/energy/monthly')
  return result
}

export async function deleteMonthlyRecordAction(id: string) {
  await apiDeleteMonthlyRecord(id)
  revalidatePath('/energy/monthly')
}

// ── 飞书导入 Server Action ──

export async function importFromFeishuAction(
  data: FeishuImportRequest,
): Promise<components['schemas']['AsyncJobAccepted']> {
  const accepted = await apiImportFromFeishu(data)
  if (!data.dry_run) {
    revalidatePath('/energy/monthly')
  }
  return accepted
}

// ── 飞书多维表格交叉表导入 Server Action ──

export async function crossImportFromBitableAction(data: BitableCrossImportRequest) {
  return apiCrossImportFromBitable(data)
}

// ── 数据导入和预警检查 ──

export async function syncBitableDailyDataAction() {
  return apiSyncBitableDailyData()
}

export async function checkAlertsAction(checkDate: string) {
  const result = await apiCheckAlerts(checkDate)
  revalidatePath('/energy/alerts')
  return result
}

export async function fetchAlertDatesAction() {
  return apiFetchAlertDates()
}

// ── 单耗目标管理 Server Actions ──

export async function createTarget(
  data: components['schemas']['UnitConsumptionTargetCreate'],
): Promise<components['schemas']['UnitConsumptionTargetResponse']> {
  const result = await apiCreateTarget(data)
  revalidatePath('/energy/ai-analysis')
  return result
}

export async function updateTarget(
  targetId: string,
  data: components['schemas']['UnitConsumptionTargetUpdate'],
): Promise<components['schemas']['UnitConsumptionTargetResponse']> {
  const result = await apiUpdateTarget(targetId, data)
  revalidatePath('/energy/ai-analysis')
  return result
}

/** 提交 AI 能耗分析后台任务，返回 job_id（结果轮询 fetchEnergyAiJob）。 */
export async function submitEnergyAnalysisJob(
  data: components['schemas']['AIAnalysisRequest'],
): Promise<string> {
  const result = await apiSubmitEnergyAnalysisJob(data)
  revalidatePath('/energy/ai-analysis')
  return result.job_id
}
