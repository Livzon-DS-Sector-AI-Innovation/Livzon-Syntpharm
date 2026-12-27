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
  fetchBatchUpdatePlatformSettings,
  fetchCreateLLMConfig,
  fetchDeleteLLMConfig,
  fetchLLMConfig,
  fetchLLMConfigReferences,
  fetchLLMConfigs,
  fetchLivzonFeishuConfig,
  fetchPlatformSettings,
  fetchProbeLLMModels,
  fetchSaveLivzonFeishuConfig,
  fetchSyncLivzonFeishuContacts,
  fetchTestLivzonFeishuConfig,
  fetchUpdateLLMConfig,
  fetchUpdatePlatformSetting,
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
  return wrap<LLMConfig[]>(await fetchLLMConfigs(configType, token))
}

export async function getLLMConfig(id: string) {
  const token = await getAuthToken()
  return wrap<LLMConfig>(await fetchLLMConfig(id, token))
}

export async function createLLMConfig(data: LLMConfigFormData) {
  const token = await getAuthToken()
  return wrap<LLMConfig>(await fetchCreateLLMConfig(data, token))
}

export async function updateLLMConfig(id: string, data: LLMConfigUpdate) {
  const token = await getAuthToken()
  return wrap<LLMConfig>(await fetchUpdateLLMConfig(id, data, token))
}

export async function deleteLLMConfig(id: string) {
  const token = await getAuthToken()
  return wrap<null>(await fetchDeleteLLMConfig(id, token))
}

export async function probeLLMModels(id: string) {
  const token = await getAuthToken()
  return wrap<LLMProbeModelsResponse>(await fetchProbeLLMModels(id, token))
}

export async function getLLMConfigReferences(id: string) {
  const token = await getAuthToken()
  return wrap<LLMConfigReferencesResponse>(await fetchLLMConfigReferences(id, token))
}

export async function getPlatformSettings(domain?: string): Promise<PlatformSetting[]> {
  const token = await getAuthToken()
  return fetchPlatformSettings(domain, token)
}

export async function updatePlatformSetting(
  domain: string,
  key: string,
  data: PlatformSettingUpdate,
): Promise<PlatformSetting> {
  const token = await getAuthToken()
  return fetchUpdatePlatformSetting(domain, key, data, token)
}

export async function batchUpdatePlatformSettings(
  data: PlatformSettingBatchUpdate,
): Promise<PlatformSettingBatchResult> {
  const token = await getAuthToken()
  return fetchBatchUpdatePlatformSettings(data, token)
}

export async function getLivzonFeishuConfig() {
  const token = await getAuthToken()
  return fetchLivzonFeishuConfig(token)
}

export async function saveLivzonFeishuConfig(data: FeishuConfigUpsert) {
  const token = await getAuthToken()
  return fetchSaveLivzonFeishuConfig(data, token)
}

export async function testLivzonFeishuConfig(data?: FeishuConfigUpsert) {
  const token = await getAuthToken()
  return fetchTestLivzonFeishuConfig(data, token)
}

export async function syncLivzonFeishuContacts() {
  const token = await getAuthToken()
  return fetchSyncLivzonFeishuContacts(token)
}
