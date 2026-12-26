import { apiFetchData, getApiBaseUrl } from '@/lib/api/server/base'
import type {
  LLMCatalogItem,
  ModuleSetting,
  ModuleSettingBatchResult,
  ModuleSettingBatchUpdate,
  ModuleSettingUpdate,
} from '@/types/module-settings'

const moduleBase = (moduleCode: string, path = '') =>
  `${getApiBaseUrl()}/api/v1/${encodeURIComponent(moduleCode)}/settings${path}`

export async function getModuleSettings(
  headers: Record<string, string>,
  moduleCode: string,
): Promise<ModuleSetting[]> {
  return apiFetchData<ModuleSetting[]>(moduleBase(moduleCode), { headers })
}

export async function getModuleLLMCatalog(
  headers: Record<string, string>,
  moduleCode: string,
  configType?: string,
): Promise<LLMCatalogItem[]> {
  const params = configType ? `?config_type=${encodeURIComponent(configType)}` : ''
  return apiFetchData<LLMCatalogItem[]>(moduleBase(moduleCode, `/llm-catalog${params}`), { headers })
}

export async function updateModuleSetting(
  headers: Record<string, string>,
  moduleCode: string,
  key: string,
  data: ModuleSettingUpdate,
): Promise<ModuleSetting> {
  return apiFetchData<ModuleSetting>(moduleBase(moduleCode, `/${encodeURIComponent(key)}`), {
    method: 'PUT',
    headers,
    body: JSON.stringify(data),
  })
}

/** 批量更新当前业务模块配置（布尔项批量启停 / 导入），失败项逐条返回原因。 */
export async function batchUpdateModuleSettings(
  headers: Record<string, string>,
  moduleCode: string,
  data: ModuleSettingBatchUpdate,
): Promise<ModuleSettingBatchResult> {
  return apiFetchData<ModuleSettingBatchResult>(moduleBase(moduleCode, '/batch'), {
    method: 'PUT',
    headers,
    body: JSON.stringify(data),
  })
}
