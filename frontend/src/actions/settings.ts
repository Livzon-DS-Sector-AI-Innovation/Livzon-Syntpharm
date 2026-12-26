'use server'

import { cookies } from 'next/headers'
import type {
  FeishuConfigUpsert,
  LLMConfig,
  LLMConfigFormData,
  LLMConfigReferencesResponse,
  LLMConfigUpdate,
  LLMProbeModelsResponse,
  PlatformSetting,
  PlatformSettingBatchResult,
  PlatformSettingBatchUpdate,
  PlatformSettingUpdate,
} from '@/types/settings'
import type { ApiResponse } from '@/types/common'
import {
  batchUpdatePlatformSettings as batchUpdatePlatformSettingsServer,
  createLLMConfig as createLLMConfigServer,
  deleteLLMConfig as deleteLLMConfigServer,
  getLLMConfig as getLLMConfigServer,
  getLLMConfigReferences as getLLMConfigReferencesServer,
  getLLMConfigs as getLLMConfigsServer,
  getLivzonFeishuConfig as getLivzonFeishuConfigServer,
  getPlatformSettings as getPlatformSettingsServer,
  probeLLMModels as probeLLMModelsServer,
  saveLivzonFeishuConfig as saveLivzonFeishuConfigServer,
  syncLivzonFeishuContacts as syncLivzonFeishuContactsServer,
  testLivzonFeishuConfig as testLivzonFeishuConfigServer,
  updateLLMConfig as updateLLMConfigServer,
  updatePlatformSetting as updatePlatformSettingServer,
} from '@/lib/api/server/settings'

async function getAuthToken(): Promise<string | undefined> {
  const cookieStore = await cookies()
  return cookieStore.get('auth_token')?.value
}

function wrap<T>(data: unknown): ApiResponse<T> {
  return { code: 0, message: 'success', data: data as T }
}

export async function getLLMConfigs(configType?: string) {
  const token = await getAuthToken()
  return wrap<LLMConfig[]>(await getLLMConfigsServer(configType, token))
}

export async function getLLMConfig(id: string) {
  const token = await getAuthToken()
  return wrap<LLMConfig>(await getLLMConfigServer(id, token))
}

export async function createLLMConfig(data: LLMConfigFormData) {
  const token = await getAuthToken()
  return wrap<LLMConfig>(await createLLMConfigServer(data, token))
}

export async function updateLLMConfig(id: string, data: LLMConfigUpdate) {
  const token = await getAuthToken()
  return wrap<LLMConfig>(await updateLLMConfigServer(id, data, token))
}

export async function deleteLLMConfig(id: string) {
  const token = await getAuthToken()
  return wrap<null>(await deleteLLMConfigServer(id, token))
}

export async function probeLLMModels(id: string) {
  const token = await getAuthToken()
  return wrap<LLMProbeModelsResponse>(await probeLLMModelsServer(id, token))
}

export async function getLLMConfigReferences(id: string) {
  const token = await getAuthToken()
  return wrap<LLMConfigReferencesResponse>(await getLLMConfigReferencesServer(id, token))
}

export async function getPlatformSettings(domain?: string): Promise<PlatformSetting[]> {
  const token = await getAuthToken()
  return getPlatformSettingsServer(domain, token)
}

export async function updatePlatformSetting(
  domain: string,
  key: string,
  data: PlatformSettingUpdate,
): Promise<PlatformSetting> {
  const token = await getAuthToken()
  return updatePlatformSettingServer(domain, key, data, token)
}

export async function batchUpdatePlatformSettings(
  data: PlatformSettingBatchUpdate,
): Promise<PlatformSettingBatchResult> {
  const token = await getAuthToken()
  return batchUpdatePlatformSettingsServer(data, token)
}

export async function getLivzonFeishuConfig() {
  const token = await getAuthToken()
  return getLivzonFeishuConfigServer(token)
}

export async function saveLivzonFeishuConfig(data: FeishuConfigUpsert) {
  const token = await getAuthToken()
  return saveLivzonFeishuConfigServer(data, token)
}

export async function testLivzonFeishuConfig(data?: FeishuConfigUpsert) {
  const token = await getAuthToken()
  return testLivzonFeishuConfigServer(data, token)
}

export async function syncLivzonFeishuContacts() {
  const token = await getAuthToken()
  return syncLivzonFeishuContactsServer(token)
}
