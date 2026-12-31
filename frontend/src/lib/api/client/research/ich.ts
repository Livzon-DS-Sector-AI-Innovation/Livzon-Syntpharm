import type { components } from '@/types/generated/schema'
import { apiGet, apiFetchPaginated } from '@/lib/api/client'

type IchRecord = components['schemas']['IchRecordResponse']

const API_BASE = '/api/v1/research/ich'

/** ICH Q3C/Q3D 杂质识别历史记录列表。 */
export async function fetchIchRecords(params: { page?: number; page_size?: number } = {}) {
  const search = new URLSearchParams()
  search.set('page', String(params.page ?? 1))
  search.set('page_size', String(params.page_size ?? 10))
  return apiFetchPaginated<IchRecord>(`${API_BASE}/records?${search.toString()}`)
}

/** ICH Q3C/Q3D 杂质识别记录详情。 */
export async function fetchIchRecord(recordId: string): Promise<IchRecord> {
  return apiGet<IchRecord>(`${API_BASE}/records/${encodeURIComponent(recordId)}`)
}
