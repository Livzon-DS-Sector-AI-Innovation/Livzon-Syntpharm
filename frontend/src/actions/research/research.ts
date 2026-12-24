'use server'

import { revalidatePath } from 'next/cache'
import { unwrapPaginated, unwrapResponse } from '@/lib/api/envelope'
import type { components, paths } from '@/types/generated/schema'
import type { EDBOOptimizeResponse, ResearchProjectCreate, ResearchProjectUpdate } from '@/types/research'
import {
  createResearchProject as createResearchProjectApi,
  updateResearchProject as updateResearchProjectApi,
  deleteResearchProject as deleteResearchProjectApi,
  createPilotWorkflow as createPilotWorkflowApi,
  uploadPilotWorkflowDocument as uploadPilotWorkflowDocumentApi,
  deletePilotWorkflow as deletePilotWorkflowApi,
  fetchResearchProjects as fetchResearchProjectsApi,
  fetchRoutes as fetchRoutesApi,
  fetchPilotWorkflows as fetchPilotWorkflowsApi,
  deleteICHRecord as deleteICHRecordApi,
  fetchResearchProject as fetchResearchProjectApi,
  analyzeLiterature as analyzeLiteratureApi,
} from '@/lib/api/server/research'
import {
  fetchPilotWorkflowEnveloped,
  fetchResearchEdboJob,
  fetchResearchIchJob,
  fetchResearchPilotJob,
  submitAnalyzeIchFile,
  submitApprovePilotWorkflowStep,
  submitEdboGenerateScope,
  submitEdboOptimize,
  submitStartPilotWorkflow,
} from '@/lib/api/server/research/async-jobs'

type S = components['schemas']

async function waitForAsyncJob<TResult>(
  fetchState: () => Promise<{ status: 'running' | 'done' | 'failed'; result?: TResult | null; error?: string | null }>,
  timeoutMs = 300_000,
  errorFallback = '后台任务执行失败',
): Promise<TResult> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const state = await fetchState()
    if (state.status === 'done') {
      return state.result as TResult
    }
    if (state.status === 'failed') {
      throw new Error(state.error || errorFallback)
    }
    if (Date.now() > deadline) {
      throw new Error('后台任务执行超时，请稍后重试')
    }
    await new Promise((resolve) => setTimeout(resolve, 1500))
  }
}

export async function createResearchProject(data: ResearchProjectCreate) {
  const result = await createResearchProjectApi(data)
  revalidatePath('/research')
  return result
}

export async function updateResearchProject(projectId: string, data: ResearchProjectUpdate) {
  const result = await updateResearchProjectApi(projectId, data)
  revalidatePath('/research')
  return result
}

export async function deleteResearchProject(projectId: string) {
  await deleteResearchProjectApi(projectId)
  revalidatePath('/research')
}

// ===== Pilot Workflow Server Actions =====

export async function createPilotWorkflow(data: S['PilotWorkflowCreate']) {
  const result = await createPilotWorkflowApi(data)
  revalidatePath('/research/pilot-workflow')
  return result
}

export async function startPilotWorkflow(workflowId: string): Promise<S['PilotWorkflowStartResult']> {
  const accepted = await submitStartPilotWorkflow(workflowId)
  const result = await waitForAsyncJob(
    () => fetchResearchPilotJob(accepted.job_id),
    300_000,
    '启动工作流失败',
  )
  revalidatePath(`/research/pilot-workflow/${workflowId}`)
  revalidatePath('/research/pilot-workflow')
  return result as S['PilotWorkflowStartResult']
}

export async function approvePilotWorkflowStep(
  workflowId: string,
): Promise<S['PilotWorkflowApproveResult']> {
  const accepted = await submitApprovePilotWorkflowStep(workflowId)
  const result = await waitForAsyncJob(
    () => fetchResearchPilotJob(accepted.job_id),
    300_000,
    '推进工作流步骤失败',
  )
  revalidatePath(`/research/pilot-workflow/${workflowId}`)
  revalidatePath('/research/pilot-workflow')
  return result as S['PilotWorkflowApproveResult']
}

export async function uploadPilotWorkflowDocument(workflowId: string, file: File) {
  const formData = new FormData()
  formData.append('file', file)
  const result = await uploadPilotWorkflowDocumentApi(workflowId, formData)
  revalidatePath(`/research/pilot-workflow/${workflowId}`)
  return result
}

export async function deletePilotWorkflow(workflowId: string) {
  await deletePilotWorkflowApi(workflowId)
  revalidatePath('/research/pilot-workflow')
}

// ─── Server-side fetch functions (for Server Components) ───

export async function fetchResearchProjects(
  params: NonNullable<paths['/api/v1/research/projects']['get']['parameters']['query']> = {},
): Promise<unknown> {
  return fetchResearchProjectsApi(params) as unknown
}

export async function fetchRoutes(
  params: NonNullable<paths['/api/v1/research/routes']['get']['parameters']['query']> = {},
): Promise<unknown> {
  return fetchRoutesApi(params) as unknown
}

export async function fetchPilotWorkflows(
  params: NonNullable<paths['/api/v1/research/pilot/workflow']['get']['parameters']['query']> = {},
): Promise<unknown> {
  const json = await fetchPilotWorkflowsApi(params)
  return unwrapPaginated(json)
}

export async function fetchPilotWorkflow(
  workflowId: string,
): Promise<S['PilotWorkflowResponse'] | null | undefined> {
  const json = await fetchPilotWorkflowEnveloped(workflowId)
  return unwrapResponse(json)
}

// ICH Analysis Actions
export async function analyzeICHFile(file: File): Promise<unknown> {
  const formData = new FormData()
  formData.append('file', file)
  const accepted = await submitAnalyzeIchFile(formData)
  const record = await waitForAsyncJob(
    () => fetchResearchIchJob(accepted.job_id),
    300_000,
    'ICH 分析失败',
  )
  revalidatePath('/research')
  return { code: 200, message: 'success', data: record }
}

export async function deleteICHRecord(recordId: string): Promise<unknown> {
  const result = await deleteICHRecordApi(recordId)
  revalidatePath('/research')
  return result
}

// ── EDBO+ 贝叶斯优化 ──

export async function runEDBOOptimize(
  file: File,
  objectives: string[],
  objectiveModes: ('max' | 'min')[],
  batchSize: number,
  savePrediction: boolean = false,
): Promise<EDBOOptimizeResponse> {
  const formData = new FormData()
  formData.append('file', file)
  formData.append('objectives', objectives.join(','))
  formData.append('objective_modes', objectiveModes.join(','))
  formData.append('batch_size', String(batchSize))
  formData.append('save_prediction', String(savePrediction))
  const accepted = await submitEdboOptimize(formData)
  const result = await waitForAsyncJob(
    () => fetchResearchEdboJob(accepted.job_id),
    300_000,
    'EDBO+ 优化失败',
  )
  return result as EDBOOptimizeResponse
}

export async function generateReactionScope(
  componentsMap: S['ScopeGenerateRequest']['components'],
  objectives: string[] = [],
  batchSize: number = 5,
): Promise<S['ScopeGenerateResponse']> {
  const accepted = await submitEdboGenerateScope({
    components: componentsMap,
    objectives,
    batch_size: batchSize,
  })
  const result = await waitForAsyncJob(
    () => fetchResearchEdboJob(accepted.job_id),
    300_000,
    '生成反应范围失败',
  )
  return result as S['ScopeGenerateResponse']
}

export async function fetchResearchProject(projectId: string): Promise<unknown> {
  return fetchResearchProjectApi(projectId) as unknown
}

// ─── Literature Analysis Actions ───

export async function analyzeLiterature(file: File): Promise<unknown> {
  const formData = new FormData()
  formData.append('file', file)
  const result = await analyzeLiteratureApi(formData)
  revalidatePath('/research')
  return result
}
