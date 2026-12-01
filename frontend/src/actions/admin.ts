'use server'

import { revalidatePath } from 'next/cache'
import type { components } from '@/types/generated/schema'
import { updateSystemSettings as updateSystemSettingsApi } from '@/lib/api/server/admin'

export async function updateSystemSettings(data: components['schemas']['HrSystemSettingsUpdate']) {
  const res = await updateSystemSettingsApi(data)
  //: HR 系统设置已迁至模块配置页签；客户端缓存请用 invalidateQueries 失效
  revalidatePath('/hr/settings')
  return res
}
