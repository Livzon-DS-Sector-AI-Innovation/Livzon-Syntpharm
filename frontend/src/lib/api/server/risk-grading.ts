import { apiFetchData, apiFetchRaw, getApiBaseUrl } from '@/lib/api/server/base'
import type { components } from '@/types/generated/schema'
import type { RiskGradingExportJobCreate } from '@/types/safety/risk-grading'

type WorkActivityHazardCreate = components['schemas']['WorkActivityHazardCreate']
type WorkActivityHazard = components['schemas']['WorkActivityHazardResponse']
type EquipmentFacilityHazardCreate = components['schemas']['EquipmentFacilityHazardCreate']
type EquipmentFacilityHazard = components['schemas']['EquipmentFacilityHazardResponse']
type AsyncJobAccepted = components['schemas']['AsyncJobAccepted']

const HAZARDS_PATH = '/api/v1/safety/work-activity-hazards'
const EQUIPMENT_HAZARDS_PATH = '/api/v1/safety/equipment-facility-hazards'
const SAFETY_JOBS_PATH = '/api/v1/safety/jobs'

export async function createWorkActivityHazard(data: WorkActivityHazardCreate): Promise<WorkActivityHazard> {
  return apiFetchData<WorkActivityHazard>(`${getApiBaseUrl()}${HAZARDS_PATH}`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateWorkActivityHazard(
  id: string,
  data: WorkActivityHazardCreate,
): Promise<WorkActivityHazard> {
  return apiFetchData<WorkActivityHazard>(`${getApiBaseUrl()}${HAZARDS_PATH}/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteWorkActivityHazard(id: string): Promise<null> {
  return apiFetchData<null>(`${getApiBaseUrl()}${HAZARDS_PATH}/${id}`, { method: 'DELETE' })
}

/** 提交作业活动危险源台账导出任务（异步），返回 job_id 供轮询。 */
export async function submitWorkActivityHazardsExport(params: RiskGradingExportJobCreate): Promise<string> {
  const accepted = await apiFetchData<AsyncJobAccepted>(`${getApiBaseUrl()}${HAZARDS_PATH}/export-jobs`, {
    method: 'POST',
    body: JSON.stringify(params),
  })
  return accepted.job_id
}

export async function createEquipmentFacilityHazard(
  data: EquipmentFacilityHazardCreate,
): Promise<EquipmentFacilityHazard> {
  return apiFetchData<EquipmentFacilityHazard>(`${getApiBaseUrl()}${EQUIPMENT_HAZARDS_PATH}`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateEquipmentFacilityHazard(
  id: string,
  data: EquipmentFacilityHazardCreate,
): Promise<EquipmentFacilityHazard> {
  return apiFetchData<EquipmentFacilityHazard>(`${getApiBaseUrl()}${EQUIPMENT_HAZARDS_PATH}/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteEquipmentFacilityHazard(id: string): Promise<null> {
  return apiFetchData<null>(`${getApiBaseUrl()}${EQUIPMENT_HAZARDS_PATH}/${id}`, { method: 'DELETE' })
}

/** 提交设备设施危险源台账导出任务（异步），返回 job_id 供轮询。 */
export async function submitEquipmentFacilityHazardsExport(params: RiskGradingExportJobCreate): Promise<string> {
  const accepted = await apiFetchData<AsyncJobAccepted>(`${getApiBaseUrl()}${EQUIPMENT_HAZARDS_PATH}/export-jobs`, {
    method: 'POST',
    body: JSON.stringify(params),
  })
  return accepted.job_id
}

/** 下载已完成的台账导出文件；文件名取自 Content-Disposition。 */
export async function downloadSafetyExportJob(jobId: string): Promise<{ blob: Blob; filename: string }> {
  const response = await apiFetchRaw(`${getApiBaseUrl()}${SAFETY_JOBS_PATH}/${jobId}/download`, {
    method: 'GET',
  })

  const disposition = response.headers.get('Content-Disposition') ?? ''
  const encodedMatch = disposition.match(/filename\*=UTF-8''([^;]+)/i)
  let filename = `危险源台账_${new Date().toISOString().slice(0, 10)}.xlsx`
  if (encodedMatch?.[1]) {
    filename = decodeURIComponent(encodedMatch[1])
  }

  return { blob: await response.blob(), filename }
}
