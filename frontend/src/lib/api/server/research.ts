import { apiFetch, apiFetchData, apiFetchRaw, getApiBaseUrl } from '@/lib/api/server/base'
import type { components, operations } from '@/types/generated/schema'

type Schemas = components['schemas']
type OptimizationCreateInput = Partial<Schemas['OptimizationCreateRequest']> &
  Pick<Schemas['OptimizationCreateRequest'], 'project_id' | 'name'>
type OptimizationUpdateInput = Schemas['OptimizationUpdateRequest']
type OptimizationMutationPayload = Schemas['OptimizationMutationResult'] &
  Partial<Pick<Schemas['OptimizationCreateRequest'], 'optimization_no'>>
type RouteCreateInput = Partial<Schemas['RouteCreateRequest']> &
  Pick<Schemas['RouteCreateRequest'], 'project_id' | 'name'>
type RouteUpdateInput = Schemas['RouteUpdateRequest']
type RouteCreatePayload = Schemas['RouteCreateResult']
type RouteUpdatePayload = Schemas['RouteUpdateResult']
type RdProjectCreateInput = Partial<Schemas['RdProjectCreate']>
type RdProjectUpdateInput = Partial<Schemas['RdProjectUpdate']>
type RdMilestoneCreateInput = Partial<Schemas['RdMilestoneCreate']>
type RdMilestoneUpdateInput = Partial<Schemas['RdMilestoneUpdate']>
type RdStageRecordCreateInput = Partial<Schemas['RdStageRecordCreate']>
type RdStageRecordUpdateInput = Partial<Schemas['RdStageRecordUpdate']>
type RdResearchTrackCreateInput = Partial<Schemas['RdResearchTrackCreate']>
type RdResearchTrackUpdateInput = Partial<Schemas['RdResearchTrackUpdate']>
type RdResearchFindingCreateInput = Partial<Schemas['RdResearchFindingCreate']>
type RdResearchFindingUpdateInput = Partial<Schemas['RdResearchFindingUpdate']>
type StageTransitionBody = Schemas['StageTransitionRequest']
type RdInitiationCreateInput = Partial<Schemas['RdInitiationCreate']>
type RdInitiationUpdateInput = Partial<Schemas['RdInitiationUpdate']>
type RdDeliverableTemplateCreateInput = Partial<Schemas['RdDeliverableTemplateCreate']>
type RdDeliverableTemplateUpdateInput = Partial<Schemas['RdDeliverableTemplateUpdate']>
type ResearchProjectCreateInput = Partial<Schemas['ResearchProjectCreate']>
type ResearchProjectUpdateInput = Partial<Schemas['ResearchProjectUpdate']>
type PilotWorkflowCreateInput = Partial<Schemas['PilotWorkflowCreate']>

type RdStageDeliverableCreateInput = Partial<components['schemas']['RdStageDeliverableCreate']> &
  Pick<components['schemas']['RdStageDeliverableCreate'], 'project_id' | 'stage' | 'deliverable_type' | 'title'>
type RdStageDeliverableUpdate = components['schemas']['RdStageDeliverableUpdate']
type RdPilotStudyCreateInput = Partial<components['schemas']['RdPilotStudyCreate']> &
  Pick<components['schemas']['RdPilotStudyCreate'], 'project_id'>
type RdPilotStudyUpdate = components['schemas']['RdPilotStudyUpdate']
type RdProcessValidationCreateInput = Partial<components['schemas']['RdProcessValidationCreate']> &
  Pick<components['schemas']['RdProcessValidationCreate'], 'project_id'>
type RdProcessValidationUpdate = components['schemas']['RdProcessValidationUpdate']
type RdRegistrationFilingCreateInput = Partial<components['schemas']['RdRegistrationFilingCreate']> &
  Pick<components['schemas']['RdRegistrationFilingCreate'], 'project_id'>
type RdRegistrationFilingUpdate = components['schemas']['RdRegistrationFilingUpdate']
type RdReportGenerateRequest = components['schemas']['RdReportGenerateRequest']
type ScopeGenerateRequest = components['schemas']['ScopeGenerateRequest']
type ResearchProjectsQuery = NonNullable<
  operations['get_projects_api_v1_research_projects_get']['parameters']['query']
>
type ResearchRoutesQuery = NonNullable<
  operations['get_routes_api_v1_research_routes_get']['parameters']['query']
>
type PilotWorkflowsQuery = NonNullable<
  operations['get_pilot_workflows_api_v1_research_pilot_workflow_get']['parameters']['query']
>
type ProjectExperimentLogCreate = Omit<components['schemas']['RdExperimentLogCreate'], 'project_id'>
type RdExperimentLogUpdate = components['schemas']['RdExperimentLogUpdate']
type ProjectReportCreate = Omit<components['schemas']['RdReportCreate'], 'project_id'>
type RdReportUpdate = components['schemas']['RdReportUpdate']
type ProjectPilotStudyCreate = Omit<components['schemas']['RdPilotStudyCreate'], 'project_id'>
type ProjectProcessValidationCreate = Omit<components['schemas']['RdProcessValidationCreate'], 'project_id'>
type ProjectRegistrationFilingCreate = Omit<components['schemas']['RdRegistrationFilingCreate'], 'project_id'>

/**
 * 文件上传统一走 apiFetchData：自动注入 auth_token 与客户端上下文头，
 * 且 apiFetch 已识别 FormData 并跳过 Content-Type（由 fetch 自动设置 boundary）；
 * apiFetchData 负责拆信封，直接返回业务 data。
 * 直接裸 fetch 会因缺少鉴权头被后端返回 401。
 */
async function postFormData<T>(url: string, formData: FormData): Promise<T> {
  return apiFetchData<T>(url, {
    method: 'POST',
    body: formData,
  })
}

// ===== deliverables.ts =====

export async function createDeliverable(data: RdStageDeliverableCreateInput) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/rd-stage-deliverables`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateDeliverable(id: string, data: RdStageDeliverableUpdate) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/rd-stage-deliverables/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteDeliverable(id: string) {
  await apiFetch(`${getApiBaseUrl()}/api/v1/research/rd-stage-deliverables/${id}`, {
    method: 'DELETE',
  })
}

type DeliverableUploadResult = components['schemas']['DeliverableUploadResult']

export async function uploadDeliverableFile(
  deliverableId: string,
  formData: FormData,
): Promise<DeliverableUploadResult> {
  return postFormData<DeliverableUploadResult>(
    `${getApiBaseUrl()}/api/v1/research/rd-stage-deliverables/${deliverableId}/upload`,
    formData,
  )
}

/**
 * 创建交付物并上传附件（一步到位）。
 * 用于「创建交付物」弹窗内直接上传 PDF / Word 的场景：
 * 一次请求完成建记录 + 存附件。
 */
export async function createDeliverableWithUpload(formData: FormData): Promise<DeliverableUploadResult> {
  return postFormData<DeliverableUploadResult>(
    `${getApiBaseUrl()}/api/v1/research/rd-stage-deliverables/upload`,
    formData,
  )
}

// ===== modules.ts - Pilot Studies =====

export async function createPilotStudyDirect(data: RdPilotStudyCreateInput) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/rd-pilot-studies`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updatePilotStudyDirect(id: string, data: RdPilotStudyUpdate) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/rd-pilot-studies/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deletePilotStudyDirect(id: string) {
  await apiFetch(`${getApiBaseUrl()}/api/v1/research/rd-pilot-studies/${id}`, {
    method: 'DELETE',
  })
}

// ===== modules.ts - Process Validations =====

export async function createValidationDirect(data: RdProcessValidationCreateInput) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/rd-process-validations`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateValidationDirect(id: string, data: RdProcessValidationUpdate) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/rd-process-validations/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteValidationDirect(id: string) {
  await apiFetch(`${getApiBaseUrl()}/api/v1/research/rd-process-validations/${id}`, {
    method: 'DELETE',
  })
}

// ===== modules.ts - Registration Filings =====

export async function createFilingDirect(data: RdRegistrationFilingCreateInput) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/rd-registration-filings`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateFilingDirect(id: string, data: RdRegistrationFilingUpdate) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/rd-registration-filings/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteFilingDirect(id: string) {
  await apiFetch(`${getApiBaseUrl()}/api/v1/research/rd-registration-filings/${id}`, {
    method: 'DELETE',
  })
}

// ===== modules.ts - Deletes =====

export async function deleteExperimentLog(id: string) {
  await apiFetch(`${getApiBaseUrl()}/api/v1/research/experiment-logs/${id}`, {
    method: 'DELETE',
  })
}

export async function deleteReport(id: string) {
  await apiFetch(`${getApiBaseUrl()}/api/v1/research/reports/${id}`, {
    method: 'DELETE',
  })
}

export async function deleteInitiation(id: string) {
  await apiFetch(`${getApiBaseUrl()}/api/v1/research/initiations/${id}`, {
    method: 'DELETE',
  })
}

export async function deleteTrack(id: string) {
  await apiFetch(`${getApiBaseUrl()}/api/v1/research/projects/tracks/${id}`, {
    method: 'DELETE',
  })
}

export async function deleteFinding(id: string) {
  await apiFetch(`${getApiBaseUrl()}/api/v1/research/findings/${id}`, {
    method: 'DELETE',
  })
}

// ===== process-optimization.ts =====

export async function createOptimization(data: OptimizationCreateInput): Promise<OptimizationMutationPayload> {
  return apiFetchData<OptimizationMutationPayload>(`${getApiBaseUrl()}/api/v1/research/optimizations`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateOptimization(
  id: string,
  data: OptimizationUpdateInput,
): Promise<OptimizationMutationPayload> {
  return apiFetchData<OptimizationMutationPayload>(`${getApiBaseUrl()}/api/v1/research/optimizations/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteOptimization(id: string) {
  await apiFetch(`${getApiBaseUrl()}/api/v1/research/optimizations/${id}`, {
    method: 'DELETE',
  })
}

// ===== route-development.ts =====

export async function createRoute(data: RouteCreateInput): Promise<RouteCreatePayload> {
  return apiFetchData<RouteCreatePayload>(`${getApiBaseUrl()}/api/v1/research/routes`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateRoute(id: string, data: RouteUpdateInput): Promise<RouteUpdatePayload> {
  return apiFetchData<RouteUpdatePayload>(`${getApiBaseUrl()}/api/v1/research/routes/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteRoute(id: string) {
  await apiFetch(`${getApiBaseUrl()}/api/v1/research/routes/${id}`, {
    method: 'DELETE',
  })
}

// ===== rd-project.ts - Projects =====

export async function createRdProject(data: RdProjectCreateInput) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/rd-projects`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateRdProject(id: string, data: RdProjectUpdateInput) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/rd-projects/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteRdProject(id: string) {
  await apiFetch(`${getApiBaseUrl()}/api/v1/research/rd-projects/${id}`, {
    method: 'DELETE',
  })
}

// ===== rd-project.ts - Milestones =====

export async function createMilestone(projectId: string, data: RdMilestoneCreateInput) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/projects/${projectId}/milestones`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateMilestone(id: string, data: RdMilestoneUpdateInput) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/projects/milestones/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

// ===== rd-project.ts - Stages =====

export async function createStage(projectId: string, data: RdStageRecordCreateInput) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/projects/${projectId}/stages`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateStage(id: string, data: RdStageRecordUpdateInput) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/projects/stages/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

// ===== rd-project.ts - Tracks =====

export async function createTrack(projectId: string, data: RdResearchTrackCreateInput) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/projects/${projectId}/tracks`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateTrack(id: string, data: RdResearchTrackUpdateInput) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/projects/tracks/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

// ===== rd-project.ts - Findings =====

export async function createFinding(trackId: string, data: RdResearchFindingCreateInput) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/tracks/${trackId}/findings`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateFinding(id: string, data: RdResearchFindingUpdateInput) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/findings/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

// ===== rd-project.ts - Stage Transitions =====

export async function doTransition(
  projectId: string,
  targetStage: StageTransitionBody['target_stage'],
  reviewNotes?: StageTransitionBody['review_notes'],
) {
  const body: StageTransitionBody = { target_stage: targetStage, review_notes: reviewNotes }
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/projects/${projectId}/stage-transitions`, {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

// ===== rd-project.ts - Pilot Studies (nested) =====

export async function createProjectPilotStudy(projectId: string, data: ProjectPilotStudyCreate) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/projects/${projectId}/pilot-studies`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateProjectPilotStudy(id: string, data: RdPilotStudyUpdate) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/pilot-studies/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

// ===== rd-project.ts - Process Validations (nested) =====

export async function createProjectValidation(projectId: string, data: ProjectProcessValidationCreate) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/projects/${projectId}/process-validations`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateProjectValidation(id: string, data: RdProcessValidationUpdate) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/process-validations/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

// ===== rd-project.ts - Registration Filings (nested) =====

export async function createProjectFiling(projectId: string, data: ProjectRegistrationFilingCreate) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/projects/${projectId}/registration-filings`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateProjectFiling(id: string, data: RdRegistrationFilingUpdate) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/registration-filings/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

// ===== rd-project.ts - Experiment Logs =====

export async function createExperimentLog(projectId: string, data: ProjectExperimentLogCreate) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/projects/${projectId}/experiment-logs`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateExperimentLog(id: string, data: RdExperimentLogUpdate) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/experiment-logs/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

// ===== rd-project.ts - Reports =====

export async function createReport(projectId: string, data: ProjectReportCreate) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/projects/${projectId}/reports`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateReport(id: string, data: RdReportUpdate) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/reports/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

// ===== rd-project.ts - Initiations =====

export async function createInitiation(projectId: string, data: RdInitiationCreateInput) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/projects/${projectId}/initiations`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateInitiation(id: string, data: RdInitiationUpdateInput) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/initiations/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

// ===== rd-project.ts - Deliverable Templates =====

export async function createDeliverableTemplate(data: RdDeliverableTemplateCreateInput) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/deliverable-templates`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateDeliverableTemplate(id: string, data: RdDeliverableTemplateUpdateInput) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/deliverable-templates/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteDeliverableTemplate(id: string) {
  await apiFetch(`${getApiBaseUrl()}/api/v1/research/deliverable-templates/${id}`, {
    method: 'DELETE',
  })
}

// ===== rd-project.ts - Stage Deliverables =====

export async function createStageDeliverable(projectId: string, data: Partial<RdStageDeliverableCreateInput>) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/projects/${projectId}/stage-deliverables`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateStageDeliverable(id: string, data: RdStageDeliverableUpdate) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/stage-deliverables/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteStageDeliverable(id: string) {
  await apiFetch(`${getApiBaseUrl()}/api/v1/research/stage-deliverables/${id}`, {
    method: 'DELETE',
  })
}

// ===== rd-project.ts - Conclusion Versions =====

export async function publishConclusionVersion(
  trackId: string,
  data: Omit<components['schemas']['RdTrackConclusionVersionCreate'], 'track_id'>,
) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/tracks/${trackId}/conclusion-versions`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

// ===== rd-project.ts - AI Report Generation =====

export async function submitReportJob(data: RdReportGenerateRequest) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/generate-report`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function fetchResearchJob(jobId: string) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/jobs/${jobId}`)
}

// ===== research.ts - Projects =====

export async function createResearchProject(data: ResearchProjectCreateInput) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/projects`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateResearchProject(projectId: string, data: ResearchProjectUpdateInput) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/projects/${projectId}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteResearchProject(projectId: string) {
  await apiFetch(`${getApiBaseUrl()}/api/v1/research/projects/${projectId}`, {
    method: 'DELETE',
  })
}

// ===== research.ts - Pilot Workflow =====

export async function createPilotWorkflow(data: PilotWorkflowCreateInput) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/pilot/workflow`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function startPilotWorkflow(workflowId: string) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/pilot/workflow/${workflowId}/start`, {
    method: 'POST',
  })
}

export async function approvePilotWorkflowStep(workflowId: string) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/pilot/workflow/${workflowId}/approve`, {
    method: 'POST',
  })
}

export async function uploadPilotWorkflowDocument(workflowId: string, formData: FormData) {
  return postFormData<components['schemas']['PilotDocumentUploadResult']>(
    `${getApiBaseUrl()}/api/v1/research/pilot/workflow/${workflowId}/upload`,
    formData,
  )
}

export async function deletePilotWorkflow(workflowId: string) {
  await apiFetch(`${getApiBaseUrl()}/api/v1/research/pilot/workflow/${workflowId}`, {
    method: 'DELETE',
  })
}

// ===== research.ts - Fetch functions =====

export async function fetchResearchProjects(params: ResearchProjectsQuery = {}) {
  const searchParams = new URLSearchParams()
  if (params.keyword) searchParams.set('keyword', String(params.keyword))
  if (params.status) searchParams.set('status', String(params.status))
  searchParams.set('page', String(params.page || 1))
  searchParams.set('page_size', String(params.page_size || 20))
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/projects?${searchParams.toString()}`)
}

export async function fetchRoutes(params: ResearchRoutesQuery = {}) {
  const searchParams = new URLSearchParams()
  if (params.project_id) searchParams.set('project_id', String(params.project_id))
  if (params.status) searchParams.set('status', String(params.status))
  if (params.keyword) searchParams.set('keyword', String(params.keyword))
  searchParams.set('page', String(params.page || 1))
  searchParams.set('page_size', String(params.page_size || 20))
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/routes?${searchParams.toString()}`)
}

export async function fetchPilotWorkflows(params: PilotWorkflowsQuery = {}) {
  const searchParams = new URLSearchParams()
  if (params.status) searchParams.set('status', String(params.status))
  if (params.keyword) searchParams.set('keyword', String(params.keyword))
  searchParams.set('page', String(params.page || 1))
  searchParams.set('page_size', String(params.page_size || 20))
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/pilot/workflow?${searchParams.toString()}`)
}

export async function fetchPilotWorkflow(workflowId: string) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/pilot/workflow/${workflowId}`)
}

export async function fetchResearchProject(projectId: string) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/projects/${projectId}`)
}

// ===== research.ts - ICH =====

export async function analyzeICHFile(formData: FormData) {
  return postFormData<components['schemas']['AsyncJobAccepted']>(
    `${getApiBaseUrl()}/api/v1/research/ich/analyze?use_llm=true`,
    formData,
  )
}

export async function deleteICHRecord(recordId: string) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/ich/records/${recordId}`, {
    method: 'DELETE',
  })
}

// ===== research.ts - EDBO =====

export async function runEDBOOptimize(formData: FormData) {
  return postFormData<components['schemas']['AsyncJobAccepted']>(
    `${getApiBaseUrl()}/api/v1/research/edbo/optimize`,
    formData,
  )
}

export async function generateReactionScope(data: ScopeGenerateRequest) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/research/edbo/generate-scope`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

// ===== research.ts - Literature =====

export async function analyzeLiterature(formData: FormData): Promise<Response> {
  return apiFetchRaw(`${getApiBaseUrl()}/api/v1/research/literature/analyze`, {
    method: 'POST',
    body: formData,
  })
}