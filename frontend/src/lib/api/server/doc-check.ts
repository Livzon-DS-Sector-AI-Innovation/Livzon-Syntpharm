import { apiFetch, getApiBaseUrl } from '@/lib/api/server/base'
import type { components, operations } from '@/types/generated/schema'

type S = components['schemas']
export type SopAiRecordsQuery = NonNullable<
  operations['list_records_api_v1_quality_sop_ai_records_get']['parameters']['query']
>

export async function startCheckApi(
  payload: S['SingleCheckRequest'],
): Promise<S['DataResponse_SingleCheckResponse_']> {
  return apiFetch<S['DataResponse_SingleCheckResponse_']>(
    `${getApiBaseUrl()}/api/v1/quality/sop-ai/check/single`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  )
}

export async function getCheckProgressApi(
  taskId: string,
): Promise<S['DataResponse_CheckRecordDetail_']> {
  return apiFetch<S['DataResponse_CheckRecordDetail_']>(
    `${getApiBaseUrl()}/api/v1/quality/sop-ai/records/${taskId}`,
  )
}

export async function batchCheckApi(
  payload: S['BatchCheckRequest'],
): Promise<S['DataResponse_BatchCheckResponse_']> {
  return apiFetch<S['DataResponse_BatchCheckResponse_']>(
    `${getApiBaseUrl()}/api/v1/quality/sop-ai/check/batch`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  )
}

export async function getCheckRecordsApi(
  filter?: SopAiRecordsQuery,
): Promise<S['DataResponse_CheckRecordPage_']> {
  const searchParams = new URLSearchParams()
  if (filter?.status) searchParams.set('status', filter.status)
  if (filter?.file_code) searchParams.set('file_code', filter.file_code)
  if (filter?.start_date) searchParams.set('start_date', filter.start_date)
  if (filter?.end_date) searchParams.set('end_date', filter.end_date)
  if (filter?.page) searchParams.set('page', String(filter.page))
  if (filter?.page_size) searchParams.set('page_size', String(filter.page_size))
  const query = searchParams.toString() ? `?${searchParams.toString()}` : ''
  return apiFetch<S['DataResponse_CheckRecordPage_']>(
    `${getApiBaseUrl()}/api/v1/quality/sop-ai/records${query}`,
  )
}

export async function getCheckRecordDetailApi(
  id: string,
): Promise<S['DataResponse_CheckRecordDetail_']> {
  return apiFetch<S['DataResponse_CheckRecordDetail_']>(
    `${getApiBaseUrl()}/api/v1/quality/sop-ai/records/${id}`,
  )
}

export async function handleProblemApi(
  problemId: string,
  payload: S['ProblemHandleRequest'],
): Promise<S['DataResponse_ProblemHandleResult_']> {
  return apiFetch<S['DataResponse_ProblemHandleResult_']>(
    `${getApiBaseUrl()}/api/v1/quality/sop-ai/problems/${problemId}`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
  )
}

export async function exportCheckReportApi(
  id: string,
  format: 'pdf' | 'excel' = 'pdf',
): Promise<S['DataResponse_ExportReportResult_']> {
  return apiFetch<S['DataResponse_ExportReportResult_']>(
    `${getApiBaseUrl()}/api/v1/quality/sop-ai/export/${id}?format=${format}`,
  )
}

export async function getCheckConfigApi(): Promise<S['DataResponse_list_SopAiConfigResponse__']> {
  return apiFetch<S['DataResponse_list_SopAiConfigResponse__']>(
    `${getApiBaseUrl()}/api/v1/quality/sop-ai/config`,
  )
}

export async function updateCheckConfigApi(
  key: string,
  payload: S['SopAiConfigUpdate'],
): Promise<S['DataResponse_SopAiConfigUpdateResult_']> {
  return apiFetch<S['DataResponse_SopAiConfigUpdateResult_']>(
    `${getApiBaseUrl()}/api/v1/quality/sop-ai/config/${key}`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
  )
}
