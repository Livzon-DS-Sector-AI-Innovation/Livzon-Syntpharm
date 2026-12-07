'use server'

import { revalidatePath } from 'next/cache'
import { cookies } from 'next/headers'

import type {
  MaterialMasterUpsert,
  SupplierReportConfirmPayload,
  TankerMaterialRuleUpsert,
  WarehouseFeishuConfigUpsert,
} from '@/types/warehouse'
import {
  fetchWarehouseFeishuConfig as fetchWarehouseFeishuConfigServer,
  fetchWarehouseFeishuTables as fetchWarehouseFeishuTablesServer,
  saveWarehouseFeishuConfig as saveWarehouseFeishuConfigServer,
  testWarehouseFeishuConfig as testWarehouseFeishuConfigServer,
  refreshWarehouseFeishuTables as refreshWarehouseFeishuTablesServer,
  setWarehouseFeishuTableEnabled as setWarehouseFeishuTableEnabledServer,
  setWarehouseFeishuTablesEnabled as setWarehouseFeishuTablesEnabledServer,
  syncWarehouseFeishuTable as syncWarehouseFeishuTableServer,
  restartWarehouseFeishuWs as restartWarehouseFeishuWsServer,
  uploadSupplierReportRequest,
  confirmSupplierReport as confirmSupplierReportServer,
  writeSupplierReportToExcel as writeSupplierReportToExcelServer,
  triggerExcelToFeishu,
  triggerFeishuToInbound,
  createTankerRule as createTankerRuleServer,
  updateTankerRule as updateTankerRuleServer,
  deleteTankerRule as deleteTankerRuleServer,
  createMaterialMaster as createMaterialMasterServer,
  updateMaterialMaster as updateMaterialMasterServer,
  deleteMaterialMaster as deleteMaterialMasterServer,
  recognizeMaterialDocument as recognizeMaterialDocumentServer,
} from '@/lib/api/server/warehouse'

async function getAuthToken(): Promise<string | undefined> {
  const cookieStore = await cookies()
  return cookieStore.get('auth_token')?.value
}

// 飞书配置已并入「模块配置 → 飞书配置」页签，页签为客户端组件，数据经此 action 取。
export async function getWarehouseFeishuConfig() {
  return fetchWarehouseFeishuConfigServer()
}

export async function getWarehouseFeishuTables() {
  return fetchWarehouseFeishuTablesServer()
}

export async function saveWarehouseFeishuConfig(
  data: WarehouseFeishuConfigUpsert,
) {
  const token = await getAuthToken()
  const response = await saveWarehouseFeishuConfigServer(token, data)
  revalidatePath('/warehouse/settings')
  return response
}

export async function testWarehouseFeishuConfig(
  data: WarehouseFeishuConfigUpsert,
) {
  const token = await getAuthToken()
  return testWarehouseFeishuConfigServer(token, data)
}

export async function refreshWarehouseFeishuTables() {
  const token = await getAuthToken()
  const response = await refreshWarehouseFeishuTablesServer(token)
  revalidatePath('/warehouse/settings')
  revalidatePath('/warehouse/raw-material')
  revalidatePath('/warehouse/packaging')
  revalidatePath('/warehouse/product')
  return response
}

export async function setWarehouseFeishuTableEnabled(
  tableId: string,
  isEnabled: boolean,
) {
  const token = await getAuthToken()
  const response = await setWarehouseFeishuTableEnabledServer(token, tableId, isEnabled)
  revalidatePath('/warehouse/settings')
  revalidatePath('/warehouse/raw-material')
  revalidatePath('/warehouse/packaging')
  revalidatePath('/warehouse/product')
  return response
}

export async function setWarehouseFeishuTablesEnabled(
  tableIds: string[],
  isEnabled: boolean,
) {
  const token = await getAuthToken()
  const response = await setWarehouseFeishuTablesEnabledServer(token, tableIds, isEnabled)
  revalidatePath('/warehouse/settings')
  revalidatePath('/warehouse/raw-material')
  revalidatePath('/warehouse/packaging')
  revalidatePath('/warehouse/product')
  return response
}

export async function syncWarehouseFeishuTable(tableId: string) {
  const token = await getAuthToken()
  const response = await syncWarehouseFeishuTableServer(token, tableId)
  revalidatePath('/warehouse/settings')
  revalidatePath('/warehouse/raw-material')
  revalidatePath('/warehouse/packaging')
  revalidatePath('/warehouse/product')
  return response
}

export async function restartWarehouseFeishuWs() {
  const token = await getAuthToken()
  return restartWarehouseFeishuWsServer(token)
}
// ── 原料入库自动化（一期）─────────────────────────────────────────────

export async function uploadSupplierReport(formData: FormData) {
  const token = await getAuthToken()
  const response = await uploadSupplierReportRequest(token, formData)
  revalidatePath('/warehouse/inbound/reports')
  return response
}

export async function confirmSupplierReport(
  reportId: string,
  payload: SupplierReportConfirmPayload,
) {
  const token = await getAuthToken()
  const response = await confirmSupplierReportServer(token, reportId, payload)
  revalidatePath('/warehouse/inbound/reports')
  return response
}

export async function writeSupplierReportToExcel(reportId: string, rowKey?: string) {
  const token = await getAuthToken()
  const response = await writeSupplierReportToExcelServer(
    token,
    reportId,
    rowKey ? { row_key: rowKey } : {},
  )
  revalidatePath('/warehouse/inbound/reports')
  return response
}

export async function triggerExcelToFeishuSync() {
  const token = await getAuthToken()
  const response = await triggerExcelToFeishu(token)
  revalidatePath('/warehouse/inbound/raw-materials')
  return response
}

export async function triggerFeishuToInboundSync() {
  const token = await getAuthToken()
  const response = await triggerFeishuToInbound(token)
  revalidatePath('/warehouse/inbound/raw-materials')
  revalidatePath('/warehouse/inbound/tankers')
  return response
}

export async function createTankerRule(
  payload: TankerMaterialRuleUpsert,
) {
  const token = await getAuthToken()
  const response = await createTankerRuleServer(token, payload)
  revalidatePath('/warehouse/inbound/tanker-rules')
  return response
}

export async function updateTankerRule(
  ruleId: string,
  payload: TankerMaterialRuleUpsert,
) {
  const token = await getAuthToken()
  const response = await updateTankerRuleServer(token, ruleId, payload)
  revalidatePath('/warehouse/inbound/tanker-rules')
  return response
}

export async function deleteTankerRule(ruleId: string) {
  const token = await getAuthToken()
  const response = await deleteTankerRuleServer(token, ruleId)
  revalidatePath('/warehouse/inbound/tanker-rules')
  return response
}

// ── 物料档案（物料主数据）────────────────────────────────────────────

export async function createMaterialMaster(payload: MaterialMasterUpsert) {
  const token = await getAuthToken()
  const response = await createMaterialMasterServer(token, payload)
  revalidatePath('/warehouse/inbound/materials')
  return response
}

export async function updateMaterialMaster(
  materialId: string,
  payload: MaterialMasterUpsert,
) {
  const token = await getAuthToken()
  const response = await updateMaterialMasterServer(token, materialId, payload)
  revalidatePath('/warehouse/inbound/materials')
  return response
}

export async function deleteMaterialMaster(materialId: string) {
  const token = await getAuthToken()
  const response = await deleteMaterialMasterServer(token, materialId)
  revalidatePath('/warehouse/inbound/materials')
  return response
}

export async function recognizeMaterialDocument(formData: FormData) {
  const token = await getAuthToken()
  return recognizeMaterialDocumentServer(token, formData)
}
