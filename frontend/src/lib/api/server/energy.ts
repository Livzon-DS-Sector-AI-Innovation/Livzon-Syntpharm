import type { components, operations } from '@/types/generated/schema'
import type {
  EnergyData,
  EnergyDeviceConfig,
  CollectLog,
  AlertRule,
  AlertRecord,
  EnergyWorkshop,
  EnergyMonthlyRecord,
  EnergyOverviewData,
  FeishuImportRequest,
  CreateDeviceInput,
  UpdateDeviceInput,
  CreateRuleInput,
  UpdateRuleInput,
  CreateWorkshopInput,
  UpdateWorkshopInput,
  CreateMonthlyRecordInput,
  ProcessRecordInput,
  SyncJobStatus,
  BitableCrossImportRequest,
  PlatformCollectResult,
  PaginatedResponse,
} from '@/types/energy'
import { apiFetchData, apiFetchPaginated, buildQueryString, getApiBaseUrl } from './base'

type EnergyModuleInfo =
  operations['read_module_api_v1_energy__get']['responses'][200]['content']['application/json; charset=utf-8']
type EnergyDeviceListQuery =
  operations['list_device_configs_api_v1_energy_devices_get']['parameters']['query']
type EnergyDataListQuery =
  operations['list_energy_data_api_v1_energy_data_get']['parameters']['query']
type EnergyOverviewQuery =
  operations['get_energy_overview_api_v1_energy_overview_get']['parameters']['query']
type CollectLogListQuery =
  operations['list_collect_logs_api_v1_energy_collect_logs_get']['parameters']['query']
type AlertRuleListQuery =
  operations['list_alert_rules_api_v1_energy_alerts_rules_get']['parameters']['query']
type AlertRecordListQuery =
  operations['list_alert_records_api_v1_energy_alerts_records_get']['parameters']['query']
type WorkshopListQuery =
  operations['list_workshops_api_v1_energy_workshops_get']['parameters']['query']
type MonthlyRecordListQuery =
  operations['list_monthly_records_api_v1_energy_monthly_get']['parameters']['query']

export async function fetchModuleInfo(): Promise<EnergyModuleInfo> {
  return apiFetchData(`${getApiBaseUrl()}/api/v1/energy`)
}

// ── 设备配置 ──

export async function fetchEnergyDevices(
  params?: EnergyDeviceListQuery,
): Promise<PaginatedResponse<EnergyDeviceConfig>> {
  return apiFetchPaginated<EnergyDeviceConfig>(
    `${getApiBaseUrl()}/api/v1/energy/devices${buildQueryString(params ?? {})}`,
  )
}

export async function fetchEnergyDeviceById(id: string): Promise<EnergyDeviceConfig> {
  return apiFetchData(`${getApiBaseUrl()}/api/v1/energy/devices/${id}`)
}

// ── 能耗数据 ──

export async function fetchEnergyData(
  params: EnergyDataListQuery,
): Promise<PaginatedResponse<EnergyData>> {
  return apiFetchPaginated<EnergyData>(
    `${getApiBaseUrl()}/api/v1/energy/data${buildQueryString(params)}`,
  )
}

export async function fetchEnergyOverview(
  params: EnergyOverviewQuery,
): Promise<EnergyOverviewData> {
  return apiFetchData(`${getApiBaseUrl()}/api/v1/energy/overview${buildQueryString(params)}`)
}

// ── 采集管理 ──

export async function fetchCollectLogs(
  params?: CollectLogListQuery,
): Promise<PaginatedResponse<CollectLog>> {
  return apiFetchPaginated<CollectLog>(
    `${getApiBaseUrl()}/api/v1/energy/collect/logs${buildQueryString(params ?? {})}`,
  )
}

// ── 预警规则 ──

export async function fetchAlertRules(
  params?: AlertRuleListQuery,
): Promise<PaginatedResponse<AlertRule>> {
  return apiFetchPaginated<AlertRule>(
    `${getApiBaseUrl()}/api/v1/energy/alerts/rules${buildQueryString(params ?? {})}`,
  )
}

export async function fetchAlertRuleById(id: string): Promise<AlertRule> {
  return apiFetchData(`${getApiBaseUrl()}/api/v1/energy/alerts/rules/${id}`)
}

// ── 预警记录 ──

export async function fetchAlertRecords(
  params?: AlertRecordListQuery,
): Promise<PaginatedResponse<AlertRecord>> {
  return apiFetchPaginated<AlertRecord>(
    `${getApiBaseUrl()}/api/v1/energy/alerts/records${buildQueryString(params ?? {})}`,
  )
}

// ── 设备写操作 ──

export async function createEnergyDevice(data: CreateDeviceInput) {
  return apiFetchData(`${getApiBaseUrl()}/api/v1/energy/devices`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateEnergyDevice(id: string, data: UpdateDeviceInput) {
  return apiFetchData(`${getApiBaseUrl()}/api/v1/energy/devices/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteEnergyDevice(id: string) {
  return apiFetchData(`${getApiBaseUrl()}/api/v1/energy/devices/${id}`, {
    method: 'DELETE',
  })
}

// ── 采集写操作 ──

export async function triggerCollect(platformCode?: string): Promise<Record<string, PlatformCollectResult>> {
  return apiFetchData(`${getApiBaseUrl()}/api/v1/energy/collect/trigger`, {
    method: 'POST',
    body: JSON.stringify(platformCode ? { platform_code: platformCode } : {}),
  })
}

// ── 预警规则写操作 ──

export async function createAlertRule(data: CreateRuleInput) {
  return apiFetchData(`${getApiBaseUrl()}/api/v1/energy/alerts/rules`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateAlertRule(id: string, data: UpdateRuleInput) {
  return apiFetchData(`${getApiBaseUrl()}/api/v1/energy/alerts/rules/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteAlertRule(id: string) {
  return apiFetchData(`${getApiBaseUrl()}/api/v1/energy/alerts/rules/${id}`, {
    method: 'DELETE',
  })
}

export async function deleteAlertRecord(id: string): Promise<void> {
  return apiFetchData(`${getApiBaseUrl()}/api/v1/energy/alerts/records/${id}`, {
    method: 'DELETE',
  })
}

// ── 预警记录写操作 ──

export async function processAlertRecord(id: string, data: ProcessRecordInput) {
  return apiFetchData(`${getApiBaseUrl()}/api/v1/energy/alerts/records/${id}/process`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

// ─── Workshop ───

export async function fetchWorkshops(
  params?: WorkshopListQuery,
): Promise<PaginatedResponse<EnergyWorkshop>> {
  return apiFetchPaginated<EnergyWorkshop>(
    `${getApiBaseUrl()}/api/v1/energy/workshops${buildQueryString(params ?? {})}`,
  )
}

export async function fetchWorkshopById(id: string): Promise<EnergyWorkshop> {
  return apiFetchData(`${getApiBaseUrl()}/api/v1/energy/workshops/${id}`)
}

export async function createWorkshop(data: CreateWorkshopInput): Promise<EnergyWorkshop> {
  return apiFetchData(`${getApiBaseUrl()}/api/v1/energy/workshops`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateWorkshop(
  id: string,
  data: UpdateWorkshopInput,
): Promise<EnergyWorkshop> {
  return apiFetchData(`${getApiBaseUrl()}/api/v1/energy/workshops/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteWorkshop(id: string): Promise<void> {
  return apiFetchData(`${getApiBaseUrl()}/api/v1/energy/workshops/${id}`, {
    method: 'DELETE',
  })
}

// ─── Monthly Records ───

export async function fetchMonthlyRecords(
  params?: MonthlyRecordListQuery,
): Promise<PaginatedResponse<EnergyMonthlyRecord>> {
  return apiFetchPaginated<EnergyMonthlyRecord>(
    `${getApiBaseUrl()}/api/v1/energy/monthly${buildQueryString(params ?? {})}`,
  )
}

export async function fetchMonthlyRecordById(id: string): Promise<EnergyMonthlyRecord> {
  return apiFetchData(`${getApiBaseUrl()}/api/v1/energy/monthly/${id}`)
}

export async function createMonthlyRecord(
  data: CreateMonthlyRecordInput,
): Promise<EnergyMonthlyRecord> {
  return apiFetchData(`${getApiBaseUrl()}/api/v1/energy/monthly`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function deleteMonthlyRecord(id: string): Promise<void> {
  return apiFetchData(`${getApiBaseUrl()}/api/v1/energy/monthly/${id}`, {
    method: 'DELETE',
  })
}

// ─── Feishu Import ───

export async function importFromFeishu(
  data: FeishuImportRequest,
): Promise<components['schemas']['AsyncJobAccepted']> {
  return apiFetchData<components['schemas']['AsyncJobAccepted']>(
    `${getApiBaseUrl()}/api/v1/energy/monthly/import/feishu`,
    {
      method: 'POST',
      body: JSON.stringify(data),
    },
  )
}

export async function crossImportFromBitable(
  data: BitableCrossImportRequest,
): Promise<SyncJobStatus> {
  return apiFetchData(`${getApiBaseUrl()}/api/v1/energy/sync/bitable/cross-import`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function syncBitableDailyData(): Promise<SyncJobStatus> {
  return apiFetchData(`${getApiBaseUrl()}/api/v1/energy/sync/bitable/daily-import`, {
    method: 'POST',
  })
}

// ─── Alerts ───

export async function checkAlerts(checkDate: string): Promise<{ alerts: AlertRecord[]; count: number }> {
  return apiFetchData(`${getApiBaseUrl()}/api/v1/energy/alerts/check`, {
    method: 'POST',
    body: JSON.stringify({ check_date: checkDate }),
  })
}

export async function fetchAlertDates(): Promise<string[]> {
  return apiFetchData(`${getApiBaseUrl()}/api/v1/energy/alerts/dates`)
}

// ─── 单耗目标与 AI 分析 ───

export async function createTarget(
  data: components['schemas']['UnitConsumptionTargetCreate'],
): Promise<components['schemas']['UnitConsumptionTargetResponse']> {
  return apiFetchData<components['schemas']['UnitConsumptionTargetResponse']>(
    `${getApiBaseUrl()}/api/v1/energy/targets`,
    {
      method: 'POST',
      body: JSON.stringify(data),
    },
  )
}

export async function updateTarget(
  targetId: string,
  data: components['schemas']['UnitConsumptionTargetUpdate'],
): Promise<components['schemas']['UnitConsumptionTargetResponse']> {
  return apiFetchData<components['schemas']['UnitConsumptionTargetResponse']>(
    `${getApiBaseUrl()}/api/v1/energy/targets/${targetId}`,
    {
      method: 'PUT',
      body: JSON.stringify(data),
    },
  )
}

export async function submitEnergyAnalysisJob(
  data: components['schemas']['AIAnalysisRequest'],
): Promise<components['schemas']['AsyncJobAccepted']> {
  return apiFetchData<components['schemas']['AsyncJobAccepted']>(
    `${getApiBaseUrl()}/api/v1/energy/ai-analysis-v2`,
    {
      method: 'POST',
      body: JSON.stringify(data),
    },
  )
}
