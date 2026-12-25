import { apiFetchData, apiFetchRaw } from '@/lib/api/server/base'
import type { components, operations } from '@/types/generated/schema'

export type ExamJobState = components['schemas']['AsyncJobState']
type AsyncJobAccepted = components['schemas']['AsyncJobAccepted']
type ExamExportRequest =
  operations['api_export_exam_api_v1_hr_ai_exam_export_post']['requestBody']['content']['application/json']

/** 提交 AI 出题后台任务，返回 job_id（结果轮询 fetchExamJob）。 */
export async function submitExamJob(formData: FormData): Promise<string> {
  const data = await apiFetchData<AsyncJobAccepted>('/api/v1/hr/ai-exam/generate', {
    method: 'POST',
    body: formData,
  })
  if (!data?.job_id) {
    throw new Error('出题任务提交失败：响应缺少 job_id')
  }
  return data.job_id
}

/** 轮询出题任务状态；任务不存在（服务重启）时抛错。 */
export async function fetchExamJob(jobId: string): Promise<ExamJobState> {
  const data = await apiFetchData<ExamJobState>(`/api/v1/hr/jobs/${jobId}`)
  if (!data) {
    throw new Error('查询出题任务失败：响应缺少 data')
  }
  return data
}

export async function exportExam(data: ExamExportRequest): Promise<Response> {
  return apiFetchRaw('/api/v1/hr/ai-exam/export', {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function parseExperimentRecord(formData: FormData): Promise<Record<string, unknown>> {
  return apiFetchData<Record<string, unknown>>('/api/v1/ai/parse-experiment', {
    method: 'POST',
    body: formData,
  })
}

export async function parseProcessParameters(content: string, type: string): Promise<Record<string, unknown>> {
  return apiFetchData<Record<string, unknown>>('/api/v1/ai/parse-parameters', {
    method: 'POST',
    body: JSON.stringify({ content, parse_type: type }),
  })
}
