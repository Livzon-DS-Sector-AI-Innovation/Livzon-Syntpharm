import { apiFetch, getApiBaseUrl } from '@/lib/api/server/base'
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
  EnvOverviewData,
  EnvReportType,
} from '@/types/environment'

export async function fetchModuleInfo() {
  return apiFetch(`${getApiBaseUrl()}/api/v1/environment`)
}

export async function fetchEnvironmentOverviewServer() {
  return apiFetch<{ code: number; message: string; data: EnvOverviewData }>(
    `${getApiBaseUrl()}/api/v1/environment/overview`,
  )
}

// ── 报告上传与重试 ─────────────────────────────────────────────────────────────

export async function uploadReportBatchServer(reportType: EnvReportType, formData: FormData) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/environment/${reportType}/upload`, {
    method: 'POST',
    body: formData,
  })
}

export async function retryReportDocumentServer(docId: string) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/environment/reports/documents/${docId}/retry`, {
    method: 'POST',
  })
}

// ── 废气 / 废水检测记录 ────────────────────────────────────────────────────────

export async function updateMonitoringRecordServer(
  reportType: 'gas' | 'water',
  recordId: string,
  payload: EnvMonitoringRecordUpdate,
) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/environment/${reportType}/records/${recordId}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
}

export async function confirmMonitoringRecordServer(reportType: 'gas' | 'water', recordId: string) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/environment/${reportType}/records/${recordId}/confirm`, {
    method: 'POST',
  })
}

export async function batchConfirmMonitoringRecordsServer(reportType: 'gas' | 'water', ids: string[]) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/environment/${reportType}/records/batch-confirm`, {
    method: 'POST',
    body: JSON.stringify({ ids }),
  })
}

export async function voidMonitoringRecordServer(reportType: 'gas' | 'water', recordId: string, voidReason: string) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/environment/${reportType}/records/${recordId}/void`, {
    method: 'POST',
    body: JSON.stringify({ void_reason: voidReason }),
  })
}

// ── LDAR 季度台账 ─────────────────────────────────────────────────────────────

export async function updateLdarRecordServer(recordId: string, payload: EnvLdarRecordUpdate) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/environment/ldar/records/${recordId}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
}

export async function confirmLdarRecordServer(recordId: string) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/environment/ldar/records/${recordId}/confirm`, {
    method: 'POST',
  })
}

export async function voidLdarRecordServer(recordId: string, voidReason: string) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/environment/ldar/records/${recordId}/void`, {
    method: 'POST',
    body: JSON.stringify({ void_reason: voidReason }),
  })
}

// ── 统一别名标准字典 ───────────────────────────────────────────────────────────

export async function createDictionaryAliasServer(payload: EnvDictionaryAliasCreate) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/environment/dictionaries`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function updateDictionaryAliasServer(aliasId: string, payload: EnvDictionaryAliasUpdate) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/environment/dictionaries/${aliasId}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
}

export async function deleteDictionaryAliasServer(aliasId: string) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/environment/dictionaries/${aliasId}`, {
    method: 'DELETE',
  })
}

// ── 危废入库台账 ───────────────────────────────────────────────────────────────

export async function createWasteRecordServer(payload: EnvHazardousWasteCreate) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/environment/hazardous-waste/records`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function updateWasteRecordServer(recordId: string, payload: EnvHazardousWasteUpdate) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/environment/hazardous-waste/records/${recordId}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
}

export async function confirmWasteRecordServer(recordId: string) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/environment/hazardous-waste/records/${recordId}/confirm`, {
    method: 'POST',
  })
}

export async function voidWasteRecordServer(recordId: string, voidReason: string) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/environment/hazardous-waste/records/${recordId}/void`, {
    method: 'POST',
    body: JSON.stringify({ void_reason: voidReason }),
  })
}

export async function triggerWasteSyncServer() {
  return apiFetch(`${getApiBaseUrl()}/api/v1/environment/hazardous-waste/sync-trigger`, {
    method: 'POST',
  })
}

// ── 活性炭换炭台账 ─────────────────────────────────────────────────────────────

export async function createCarbonRecordServer(payload: EnvActivatedCarbonCreate) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/environment/activated-carbon/records`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function updateCarbonRecordServer(recordId: string, payload: EnvActivatedCarbonUpdate) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/environment/activated-carbon/records/${recordId}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
}

export async function replaceCarbonRecordServer(recordId: string, payload: EnvActivatedCarbonReplaceRequest) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/environment/activated-carbon/records/${recordId}/replace`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function voidCarbonRecordServer(recordId: string, voidReason: string) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/environment/activated-carbon/records/${recordId}/void`, {
    method: 'POST',
    body: JSON.stringify({ void_reason: voidReason }),
  })
}

export async function runCarbonRemindersServer() {
  return apiFetch(`${getApiBaseUrl()}/api/v1/environment/activated-carbon/reminders/run`, {
    method: 'POST',
  })
}

// ── 自行监测计划 ───────────────────────────────────────────────────────────────

export async function uploadMonitoringPlanServer(formData: FormData) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/environment/monitoring-plan/upload`, {
    method: 'POST',
    body: formData,
  })
}
