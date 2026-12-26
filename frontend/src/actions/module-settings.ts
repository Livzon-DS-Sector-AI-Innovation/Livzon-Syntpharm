'use server'

import { cookies } from 'next/headers'
import {
  batchUpdateModuleSettings as apiBatchUpdateModuleSettings,
  getModuleLLMCatalog as apiGetModuleLLMCatalog,
  getModuleSettings as apiGetModuleSettings,
  updateModuleSetting as apiUpdateModuleSetting,
} from '@/lib/api/server/module-settings'
import type {
  LLMCatalogItem,
  ModuleSetting,
  ModuleSettingBatchResult,
  ModuleSettingBatchUpdate,
  ModuleSettingUpdate,
} from '@/types/module-settings'

async function getAuthHeaders(): Promise<Record<string, string>> {
  const cookieStore = await cookies()
  const token = cookieStore.get('auth_token')
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  }
  if (token?.value) {
    headers['Authorization'] = `Bearer ${token.value}`
  }
  return headers
}

export async function getModuleSettings(moduleCode: string): Promise<ModuleSetting[]> {
  const headers = await getAuthHeaders()
  return apiGetModuleSettings(headers, moduleCode)
}

export async function getModuleLLMCatalog(
  moduleCode: string,
  configType?: string,
): Promise<LLMCatalogItem[]> {
  const headers = await getAuthHeaders()
  return apiGetModuleLLMCatalog(headers, moduleCode, configType)
}

export async function updateModuleSetting(
  moduleCode: string,
  key: string,
  data: ModuleSettingUpdate,
): Promise<ModuleSetting> {
  const headers = await getAuthHeaders()
  return apiUpdateModuleSetting(headers, moduleCode, key, data)
}

export async function batchUpdateModuleSettings(
  moduleCode: string,
  data: ModuleSettingBatchUpdate,
): Promise<ModuleSettingBatchResult> {
  const headers = await getAuthHeaders()
  return apiBatchUpdateModuleSettings(headers, moduleCode, data)
}
