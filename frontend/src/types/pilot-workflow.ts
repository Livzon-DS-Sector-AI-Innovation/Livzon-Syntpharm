import type { components, operations } from '@/types/generated/schema'
import type { PaginatedResponse } from '@/types/common'

// 中试研究类型定义（绑定 OpenAPI Generated Types）

export type PilotWorkflowStatus = 'pending' | 'running' | 'waiting_approval' | 'completed' | 'failed'
export type PilotWorkflowStepStatus = 'pending' | 'running' | 'waiting_approval' | 'completed' | 'failed' | 'skipped'

export type PilotWorkflowStep = Omit<components['schemas']['PilotWorkflowStepResponse'], 'status'> & {
  status: PilotWorkflowStepStatus
}
export type PilotWorkflow = Omit<components['schemas']['PilotWorkflowResponse'], 'status' | 'steps'> & {
  status: PilotWorkflowStatus
  steps: PilotWorkflowStep[]
}
export type PilotWorkflowListItem = Omit<components['schemas']['PilotWorkflowResponse'], 'status' | 'steps'> & {
  status: PilotWorkflowStatus
  step_count?: number
  completed_step_count?: number
}
export type PilotWorkflowCreate = components['schemas']['PilotWorkflowCreate']
export type PilotWorkflowFilters = NonNullable<
  operations['get_pilot_workflows_api_v1_research_pilot_workflow_get']['parameters']['query']
>
export type PilotWorkflowListResponse = PaginatedResponse<PilotWorkflowListItem>
