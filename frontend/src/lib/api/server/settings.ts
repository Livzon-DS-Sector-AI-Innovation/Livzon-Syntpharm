import { apiFetch, apiFetchData, getApiBaseUrl, unwrapResponse } from '@/lib/api/server/base'
import type { components } from '@/types/generated/schema'
import type {
  PlatformSetting,
  PlatformSettingBatchResult,
  PlatformSettingBatchUpdate,
  PlatformSettingUpdate,
} from '@/types/settings'

// LLM 配置接口统一返回 `{code, data, message, meta}` 信封，这里按生成 schema
// 标注信封类型并统一解包，避免把信封当数据用。

export async function getLLMConfigs(configType?: string, token?: string) {
  const searchParams = new URLSearchParams()
  if (configType) searchParams.set('config_type', configType)
  const queryString = searchParams.toString()
  const endpoint = `/llm/configs${queryString ? `?${queryString}` : ''}`
  const envelope = await apiFetch<components['schemas']['DataResponse_list_LLMConfigResponse__']>(
    `${getApiBaseUrl()}/api/v1${endpoint}`,
    { headers: token ? { Authorization: `Bearer ${token}` } : undefined },
  )
  return unwrapResponse(envelope) ?? []
}

export async function getLLMConfig(id: string, token?: string) {
  const envelope = await apiFetch<components['schemas']['DataResponse_LLMConfigResponse_']>(
    `${getApiBaseUrl()}/api/v1/llm/configs/${id}`,
    { headers: token ? { Authorization: `Bearer ${token}` } : undefined },
  )
  return unwrapResponse(envelope)
}

export async function createLLMConfig(
  data: components['schemas']['LLMConfigCreate'],
  token?: string,
) {
  const envelope = await apiFetch<components['schemas']['DataResponse_LLMConfigResponse_']>(
    `${getApiBaseUrl()}/api/v1/llm/configs`,
    {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      body: JSON.stringify(data),
    },
  )
  return unwrapResponse(envelope)
}

export async function updateLLMConfig(
  id: string,
  data: components['schemas']['LLMConfigUpdate'],
  token?: string,
) {
  const envelope = await apiFetch<components['schemas']['DataResponse_LLMConfigResponse_']>(
    `${getApiBaseUrl()}/api/v1/llm/configs/${id}`,
    {
      method: 'PUT',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      body: JSON.stringify(data),
    },
  )
  return unwrapResponse(envelope)
}

export async function deleteLLMConfig(id: string, token?: string) {
  return apiFetch<void>(`${getApiBaseUrl()}/api/v1/llm/configs/${id}`, {
    method: 'DELETE',
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  })
}

export async function probeLLMModels(id: string, token?: string) {
  const envelope = await apiFetch<components['schemas']['DataResponse_LLMProbeModelsResponse_']>(
    `${getApiBaseUrl()}/api/v1/llm/configs/${id}/probe-models`,
    {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    },
  )
  return unwrapResponse(envelope)
}

export async function getLLMConfigReferences(id: string, token?: string) {
  const envelope = await apiFetch<components['schemas']['DataResponse_LLMConfigReferencesResponse_']>(
    `${getApiBaseUrl()}/api/v1/llm/configs/${id}/references`,
    {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    },
  )
  return unwrapResponse(envelope)
}

// 平台级运行配置（core.platform_settings）

export async function getPlatformSettings(domain?: string, token?: string): Promise<PlatformSetting[]> {
  const params = domain ? `?module=${encodeURIComponent(domain)}` : ''
  return apiFetchData<PlatformSetting[]>(
    `${getApiBaseUrl()}/api/v1/platform-settings${params}`,
    { headers: token ? { Authorization: `Bearer ${token}` } : undefined },
  )
}

export async function updatePlatformSetting(
  domain: string,
  key: string,
  data: PlatformSettingUpdate,
  token?: string,
): Promise<PlatformSetting> {
  return apiFetchData<PlatformSetting>(
    `${getApiBaseUrl()}/api/v1/platform-settings/${encodeURIComponent(domain)}/${encodeURIComponent(key)}`,
    {
      method: 'PUT',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      body: JSON.stringify(data),
    },
  )
}

export async function batchUpdatePlatformSettings(
  data: PlatformSettingBatchUpdate,
  token?: string,
): Promise<PlatformSettingBatchResult> {
  return apiFetchData<PlatformSettingBatchResult>(
    `${getApiBaseUrl()}/api/v1/platform-settings/batch`,
    {
      method: 'PUT',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      body: JSON.stringify(data),
    },
  )
}

// 飞书（Livzon 助手）配置

export async function getLivzonFeishuConfig(token?: string) {
  const envelope = await apiFetch<components['schemas']['FeishuConfigApiResponse']>(
    `${getApiBaseUrl()}/api/v1/identity/feishu-config`,
    { headers: token ? { Authorization: `Bearer ${token}` } : undefined },
  )
  return unwrapResponse(envelope)
}

export async function saveLivzonFeishuConfig(
  data: components['schemas']['FeishuConfigUpsert'],
  token?: string,
) {
  const envelope = await apiFetch<components['schemas']['FeishuConfigApiResponse']>(
    `${getApiBaseUrl()}/api/v1/identity/feishu-config`,
    {
      method: 'PUT',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      body: JSON.stringify(data),
    },
  )
  return unwrapResponse(envelope)
}

export async function testLivzonFeishuConfig(
  data: components['schemas']['FeishuConfigUpsert'] | undefined,
  token?: string,
) {
  const envelope = await apiFetch<components['schemas']['FeishuDiagnosticApiResponse']>(
    `${getApiBaseUrl()}/api/v1/identity/feishu-config/test`,
    {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      body: JSON.stringify(data || null),
    },
  )
  return unwrapResponse(envelope)
}

export async function syncLivzonFeishuContacts(token?: string) {
  const envelope = await apiFetch<components['schemas']['SyncAllTriggerApiResponse']>(
    `${getApiBaseUrl()}/api/v1/identity/sync/all`,
    {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    },
  )
  return unwrapResponse(envelope)
}
