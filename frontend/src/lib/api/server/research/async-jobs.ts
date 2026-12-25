import { apiFetch, apiFetchData, getApiBaseUrl } from '@/lib/api/server/base'
import type { components } from '@/types/generated/schema'

type S = components['schemas']

export async function submitStartPilotWorkflow(
  workflowId: string,
): Promise<S['AsyncJobAccepted']> {
  return apiFetchData<S['AsyncJobAccepted']>(
    `${getApiBaseUrl()}/api/v1/research/pilot/workflow/${workflowId}/start`,
    { method: 'POST' },
  )
}

export async function submitApprovePilotWorkflowStep(
  workflowId: string,
): Promise<S['AsyncJobAccepted']> {
  return apiFetchData<S['AsyncJobAccepted']>(
    `${getApiBaseUrl()}/api/v1/research/pilot/workflow/${workflowId}/approve`,
    { method: 'POST' },
  )
}

export async function fetchResearchPilotJob(
  jobId: string,
): Promise<S['ResearchPilotJobState']> {
  return apiFetchData<S['ResearchPilotJobState']>(
    `${getApiBaseUrl()}/api/v1/research/pilot/jobs/${jobId}`,
  )
}

export async function submitAnalyzeIchFile(
  formData: FormData,
): Promise<S['AsyncJobAccepted']> {
  return apiFetchData<S['AsyncJobAccepted']>(
    `${getApiBaseUrl()}/api/v1/research/ich/analyze?use_llm=true`,
    {
      method: 'POST',
      body: formData,
    },
  )
}

export async function fetchResearchIchJob(
  jobId: string,
): Promise<S['ResearchIchJobState']> {
  return apiFetchData<S['ResearchIchJobState']>(
    `${getApiBaseUrl()}/api/v1/research/ich/jobs/${jobId}`,
  )
}

export async function submitEdboOptimize(
  formData: FormData,
): Promise<S['AsyncJobAccepted']> {
  return apiFetchData<S['AsyncJobAccepted']>(
    `${getApiBaseUrl()}/api/v1/research/edbo/optimize`,
    {
      method: 'POST',
      body: formData,
    },
  )
}

export async function submitEdboGenerateScope(
  payload: S['ScopeGenerateRequest'],
): Promise<S['AsyncJobAccepted']> {
  return apiFetchData<S['AsyncJobAccepted']>(
    `${getApiBaseUrl()}/api/v1/research/edbo/generate-scope`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  )
}

export async function fetchResearchEdboJob(
  jobId: string,
): Promise<S['ResearchEdboJobState']> {
  return apiFetchData<S['ResearchEdboJobState']>(
    `${getApiBaseUrl()}/api/v1/research/edbo/jobs/${jobId}`,
  )
}

export async function fetchPilotWorkflowEnveloped(
  workflowId: string,
): Promise<S['DataResponse_PilotWorkflowResponse_']> {
  return apiFetch<S['DataResponse_PilotWorkflowResponse_']>(
    `${getApiBaseUrl()}/api/v1/research/pilot/workflow/${workflowId}`,
  )
}
