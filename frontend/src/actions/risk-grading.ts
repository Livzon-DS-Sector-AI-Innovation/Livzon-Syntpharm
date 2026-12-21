'use server'

import { revalidatePath } from 'next/cache'

import {
  createEquipmentFacilityHazard as apiCreateEquipmentFacilityHazard,
  createWorkActivityHazard as apiCreateWorkActivityHazard,
  deleteEquipmentFacilityHazard as apiDeleteEquipmentFacilityHazard,
  deleteWorkActivityHazard as apiDeleteWorkActivityHazard,
  downloadSafetyExportJob as apiDownloadSafetyExportJob,
  submitEquipmentFacilityHazardsExport as apiSubmitEquipmentFacilityHazardsExport,
  submitWorkActivityHazardsExport as apiSubmitWorkActivityHazardsExport,
  updateEquipmentFacilityHazard as apiUpdateEquipmentFacilityHazard,
  updateWorkActivityHazard as apiUpdateWorkActivityHazard,
} from '@/lib/api/server/risk-grading'
import type {
  EquipmentFacilityHazardCreate,
  RiskGradingExportJobCreate,
  WorkActivityHazardCreate,
} from '@/types/safety/risk-grading'

const LEDGER_PATH = '/safety/risk-grading/work-activity-ledger'
const EQUIPMENT_LEDGER_PATH = '/safety/risk-grading/equipment-ledger'

export async function createWorkActivityHazardAction(data: WorkActivityHazardCreate) {
  const result = await apiCreateWorkActivityHazard(data)
  revalidatePath(LEDGER_PATH)
  return result
}

export async function updateWorkActivityHazardAction(id: string, data: WorkActivityHazardCreate) {
  const result = await apiUpdateWorkActivityHazard(id, data)
  revalidatePath(LEDGER_PATH)
  return result
}

export async function deleteWorkActivityHazardAction(id: string) {
  const result = await apiDeleteWorkActivityHazard(id)
  revalidatePath(LEDGER_PATH)
  return result
}

/** 提交作业活动危险源台账导出任务，返回 job_id 供客户端轮询。 */
export async function submitWorkActivityHazardsExportAction(params: RiskGradingExportJobCreate) {
  return apiSubmitWorkActivityHazardsExport(params)
}

export async function createEquipmentFacilityHazardAction(data: EquipmentFacilityHazardCreate) {
  const result = await apiCreateEquipmentFacilityHazard(data)
  revalidatePath(EQUIPMENT_LEDGER_PATH)
  return result
}

export async function updateEquipmentFacilityHazardAction(id: string, data: EquipmentFacilityHazardCreate) {
  const result = await apiUpdateEquipmentFacilityHazard(id, data)
  revalidatePath(EQUIPMENT_LEDGER_PATH)
  return result
}

export async function deleteEquipmentFacilityHazardAction(id: string) {
  const result = await apiDeleteEquipmentFacilityHazard(id)
  revalidatePath(EQUIPMENT_LEDGER_PATH)
  return result
}

/** 提交设备设施危险源台账导出任务，返回 job_id 供客户端轮询。 */
export async function submitEquipmentFacilityHazardsExportAction(params: RiskGradingExportJobCreate) {
  return apiSubmitEquipmentFacilityHazardsExport(params)
}

/** 下载已完成的导出文件（后端代理 MinIO 产物）。 */
export async function downloadSafetyExportJobAction(jobId: string) {
  return apiDownloadSafetyExportJob(jobId)
}
