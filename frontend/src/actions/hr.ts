'use server'

import type { components, operations } from '@/types/generated/schema'
import { unwrapResponse } from '@/lib/api/server/base'

import { revalidatePath } from 'next/cache'
import type {
  EmployeeCreateInput,
  EmployeeUpdateInput,
  EmployeeListResponse,
  DepartmentListResponse,
  TrainingSessionCreateInput,
  TrainingSessionUpdateInput,
  TrainingSessionListResponse,
  TrainingSessionResponse,
  SelectTask,
  OnboardingRecordListResponse,
  OnboardingRecordApiResponse,
  OnboardingRecordCreateInput,
  OnboardingRecordUpdateInput,
  DepartureRecordListResponse,
  DepartureRecordApiResponse,
  DepartureRecordCreateInput,
  DepartureRecordUpdateInput,
  DepartureRecordDeleteResponse,
  CandidateListParams,
  CandidateListResponse,
  Candidate,
  CandidateResponse,
  AnnualTrainingPlan,
  AnnualTrainingPlanItem,
  AnnualTrainingPlanCreateInput,
  AnnualTrainingPlanItemBatchUpdateInput,
  TrainingSession,
  TrainingTeam,
  TrainingSpecialist,
  SyncToFeishuResponse,
  DeleteResponse,
  PrejobTemplate,
  EmployeeResponse,
  TrainingPlanResponse,
  ImportCounts,
  OrgDepartmentTreeResponse,
  OrgSyncStatusResponse,
  OrgSyncTriggerResponse,
  EmployeeProfileListResponse,
  EmployeeProfileDetailResponse,
  TrainingLedgerCreateInput,
  TrainingLedgerUpdateInput,
  TrainingNotifyData,
} from '@/types/hr'

import type { ApiResponse, MessageResponse } from '@/types/common'

import {
  fetchEmployeesApi,
  createEmployeeApi,
  updateEmployeeApi,
  deleteEmployeeApi,
  uploadEmployeesApi,
  syncFromFeishuApi,
  syncToFeishuApi,
  fetchDepartmentsApi,
  fetchOrgDepartmentsApi,
  fetchOrgSyncStatusApi,
  triggerOrgSyncApi,
  createAnnualTrainingPlanApi,
  deleteAnnualTrainingPlanApi,
  deleteAnnualPlanItemApi,
  batchUpdatePlanItemsApi,
  fetchOnboardingRecordsApi,
  fetchDepartureRecordsApi,
  fetchEmployeeByIdApi,
  fetchCandidateByIdApi,
  fetchCandidatesApi,
  fetchAnnualTrainingPlanByIdApi,
  fetchPlanItemsApi,
  fetchEmployeeByNumberApi,
  syncTrainingSpecialistsFeishuOpenIdsApi,
  createOnboardingRecordApi,
  updateOnboardingRecordApi,
  deleteOnboardingRecordApi,
  createTrainingLedgerApi,
  updateTrainingLedgerApi,
  deleteTrainingLedgerApi,
  createTrainingLedgerPageApi,
  sendTrainingNotificationApi,
  generateTrainingSignInSheetApi,
  generateTrainingNotificationApi,
  generateTrainingEvaluationApi,
  generateOnboardingEvaluationApi,
  fetchOnboardingTrainingRecordApi,
  createDepartureRecordApi,
  updateDepartureRecordApi,
  deleteDepartureRecordApi,
  uploadAnnualTrainingPlanApi,
  uploadTrainersApi,
  uploadSopCatalogApi,
  fetchTrainingSessionsApi,
  createTrainingSessionApi,
  updateTrainingSessionApi,
  deleteTrainingSessionApi,
  updateTrainingSessionStatusApi,
  fetchTrainingSessionByIdApi,
  sendTrainingSessionSelectTasksApi,
  fetchTrainingSessionSelectTasksApi,
  sendTrainingSelectTaskApi,
  savePrejobTemplateApi,
  generatePrejobTrainingPlanApi,
  submitTrainingSelectTaskApi,
  createTrainingTeamApi,
  updateTrainingTeamApi,
  deleteTrainingTeamApi,
  upsertTrainingSpecialistApi,
  deleteTrainingSpecialistApi,
  fetchEmployeeProfilesApi,
  fetchEmployeeProfileDetailApi,
  fetchEmployeeDepartmentsApi,
  submitTurnoverAnalysisJobApi,
  fetchOffboardingFlowsApi,
  fetchOffboardingFlowDetailApi,
  fetchMyOffboardingFlowsApi,
  fetchMyOffboardingFlowDetailApi,
  fetchOffboardingApplyLinkApi,
  syncSingleOffboardingFlowApi,
  triggerOffboardingSyncApi,
  updateOffboardingPersonInfoApi,
  patchOffboardingClearanceApi,
  disableOffboardingErpAccountApi,
  closeOffboardingFlowApi,
  archiveOffboardingFlowApi,
  generateOffboardingCertificateApi,
  voidOffboardingCertificateApi,
  updateOffboardingAfterActionApi,
  fetchOffboardingBoardApi,
  fetchOffboardingReconciliationApi,
  triggerOffboardingReconciliationApi,
  backfillOffboardingReconciliationApi,
  ignoreOffboardingReconciliationApi,
  fetchOffboardingTodosApi,
  sendOffboardingRemindApi,
  fetchOffboardingFeishuHealthApi,
} from '@/lib/api/server/hr'


type EmployeeListQuery = NonNullable<
  NonNullable<operations['list_employees_api_v1_hr_employees_get']['parameters']>['query']
>
type DepartmentListQuery = NonNullable<
  NonNullable<operations['list_departments_api_v1_hr_departments_get']['parameters']>['query']
>
type OnboardingRecordListQuery = NonNullable<
  NonNullable<operations['list_onboarding_records_api_v1_hr_onboarding_records_get']['parameters']>['query']
>
type DepartureRecordListQuery = NonNullable<
  NonNullable<operations['list_departure_records_api_v1_hr_departure_records_get']['parameters']>['query']
>
type TrainingSessionListQuery = NonNullable<
  NonNullable<operations['list_training_sessions_api_v1_hr_training_sessions_get']['parameters']>['query']
>
type TrainingSessionFilterInput = TrainingSessionListQuery &
  Partial<Pick<components['schemas']['TrainingSessionResponse'], 'status'>>
type EmployeeProfilesQuery = NonNullable<
  NonNullable<operations['list_employee_profiles_api_v1_hr_people_get']['parameters']>['query']
>
type TrainingSignInFactory = NonNullable<
  NonNullable<operations['export_training_sign_in_sheet_api_v1_hr_training_sign_in_sheet_post']['parameters']>['query']
>['factory']
type TrainingNotificationFactory = NonNullable<
  NonNullable<operations['export_training_notification_api_v1_hr_training_notification_post']['parameters']>['query']
>['factory']
type TrainingEvaluationFactory = NonNullable<
  NonNullable<operations['export_training_evaluation_api_v1_hr_training_evaluation_post']['parameters']>['query']
>['factory']
type OnboardingEvaluationFactory = NonNullable<
  NonNullable<operations['export_onboarding_evaluation_api_v1_hr_onboarding_evaluation_post']['parameters']>['query']
>['factory']
type PrejobTrainingPlanFactory = NonNullable<
  NonNullable<
    operations['export_prejob_training_plan_with_items_api_v1_hr_employees__employee_id__prejob_training_plan_post']['parameters']
  >['query']
>['factory']
type OnboardingTrainingRecordFactory = NonNullable<
  NonNullable<
    operations['export_onboarding_training_record_api_v1_hr_employees__employee_id__onboarding_training_record_get']['parameters']
  >['query']
>['factory']
type PrejobTemplateFactory = NonNullable<components['schemas']['PrejobTemplateCreate']['factory']>
type CandidatePreviewFields = {
  [K in 'gender' | 'school' | 'education' | 'major' | 'match_report' | 'recommendation_level']: NonNullable<
    Candidate[K]
  >
}
type CandidateUpdateDraft = Partial<Pick<Candidate, 'position' | 'gender' | 'school' | 'education' | 'major'>>

interface OnboardingTrainingItemOption {
  index: number
  file_name?: string
  sop_number: string
  trainer: string
  method: string
}

interface OnboardingTrainingRecordExportOptions {
  employee_id: components['schemas']['EmployeeResponse']['id']
  employee_name: string
  training_items: OnboardingTrainingItemOption[]
  format: 'word' | 'excel'
  factory?: OnboardingTrainingRecordFactory
}

export async function fetchEmployeesAction(
  params?: EmployeeListQuery
): Promise<EmployeeListResponse> {
  return fetchEmployeesApi(params) as Promise<EmployeeListResponse>
}

export async function createEmployee(data: EmployeeCreateInput): Promise<components['schemas']['EmployeeResponse']> {
  const res = await createEmployeeApi(data)
  revalidatePath('/hr/profile')
  return unwrapResponse(res)
}

export async function updateEmployee(
  id: string,
  data: EmployeeUpdateInput
): Promise<components['schemas']['EmployeeResponse']> {
  const res = await updateEmployeeApi(id, data)
  revalidatePath('/hr/profile')
  return unwrapResponse(res)
}

export async function deleteEmployee(id: string) {
  const res = await deleteEmployeeApi(id)
  revalidatePath('/hr/profile')
  return res as DeleteResponse
}

export async function uploadEmployeesAction(formData: FormData) {
  const res = await uploadEmployeesApi(formData)
  revalidatePath('/hr/profile')
  return res as ApiResponse<ImportCounts>
}

// ─── Feishu Sync Actions ───

export async function syncFromFeishuAction(): Promise<components['schemas']['AsyncJobAcceptedResponse']> {
  const res = await syncFromFeishuApi()
  revalidatePath('/hr/profile')
  return res
}

export async function syncToFeishuAction(id: string) {
  const res = await syncToFeishuApi(id)
  revalidatePath('/hr/profile')
  return res as SyncToFeishuResponse
}

// ─── Department Actions ───

export async function fetchDepartmentsAction(
  params?: DepartmentListQuery
): Promise<DepartmentListResponse> {
  return fetchDepartmentsApi(params) as Promise<DepartmentListResponse>
}




// ─── Annual Training Plan Actions ───

export async function createAnnualTrainingPlan(data: AnnualTrainingPlanCreateInput) {
  const res = await createAnnualTrainingPlanApi(data)
  revalidatePath('/hr/training/annual-plan')
  return res as ApiResponse<AnnualTrainingPlan>
}

export async function deleteAnnualTrainingPlan(id: string) {
  const res = await deleteAnnualTrainingPlanApi(id)
  revalidatePath('/hr/training/annual-plan')
  return res as DeleteResponse
}

export async function deleteAnnualPlanItem(planId: string, itemId: string) {
  const res = await deleteAnnualPlanItemApi(planId, itemId)
  revalidatePath('/hr/training/annual-plan')
  return res as DeleteResponse
}

export async function batchUpdatePlanItems(planId: string, data: AnnualTrainingPlanItemBatchUpdateInput) {
  const res = await batchUpdatePlanItemsApi(planId, data)
  revalidatePath('/hr/training/annual-plan')
  return res as AnnualTrainingPlanItem[]
}

// ─── STUB: Candidate/Recruitment Actions (not yet implemented) ───

export async function createCandidateAction(_formData: FormData): Promise<never> {
  throw new Error('createCandidateAction: 功能尚未实现')
}

export async function parseResumePreviewAction(
  _formData: FormData,
): Promise<{ data: CandidatePreviewFields }> {
  throw new Error('parseResumePreviewAction: 功能尚未实现')
}

export async function updateCandidateAction(
  _candidateId: string,
  _data: CandidateUpdateDraft,
): Promise<never> {
  throw new Error('updateCandidateAction: 功能尚未实现')
}

export async function updateCandidateRecommendationLevelAction(
  _candidateId: string,
  _level: string,
): Promise<never> {
  throw new Error('updateCandidateRecommendationLevelAction: 功能尚未实现')
}

export async function deleteCandidateAction(_candidateId: string): Promise<never> {
  throw new Error('deleteCandidateAction: 功能尚未实现')
}

// ─── Server-side fetch functions (for Server Components) ───

export async function fetchEmployees(
  params?: EmployeeListQuery
): Promise<EmployeeListResponse> {
  return fetchEmployeesAction(params)
}

export async function fetchOrgDepartments(): Promise<OrgDepartmentTreeResponse['data']> {
  return fetchOrgDepartmentsApi()
}

export async function fetchOrgSyncStatus(): Promise<OrgSyncStatusResponse['data']> {
  return fetchOrgSyncStatusApi()
}

export async function triggerOrgSync(): Promise<OrgSyncTriggerResponse['data']> {
  const result = await triggerOrgSyncApi()
  revalidatePath('/hr/departments')
  return result
}

export async function fetchDepartments(
  params?: DepartmentListQuery
): Promise<DepartmentListResponse> {
  return fetchDepartmentsAction(params)
}

export async function fetchOnboardingRecords(
  params?: OnboardingRecordListQuery
): Promise<OnboardingRecordListResponse> {
  return fetchOnboardingRecordsApi(params) as Promise<OnboardingRecordListResponse>
}

// ─── 入职台账 Actions（2026 手工台账，ticket #199）──

export async function createOnboardingRecord(data: OnboardingRecordCreateInput) {
  const res = await createOnboardingRecordApi(data)
  revalidatePath('/hr/onboarding')
  return res as OnboardingRecordApiResponse
}

export async function updateOnboardingRecord(id: string, data: OnboardingRecordUpdateInput) {
  const res = await updateOnboardingRecordApi(id, data)
  revalidatePath('/hr/onboarding')
  return res as OnboardingRecordApiResponse
}

export async function deleteOnboardingRecord(id: string) {
  const res = await deleteOnboardingRecordApi(id)
  revalidatePath('/hr/onboarding')
  return res as DeleteResponse
}

export async function fetchDepartureRecords(
  params?: DepartureRecordListQuery
): Promise<DepartureRecordListResponse> {
  return fetchDepartureRecordsApi(params) as Promise<DepartureRecordListResponse>
}

// ─── 离职台账 Actions（2026 手工台账，ticket #200）──

export async function createDepartureRecord(data: DepartureRecordCreateInput) {
  const res = await createDepartureRecordApi(data)
  revalidatePath('/hr/offboarding')
  return res as DepartureRecordApiResponse
}

export async function updateDepartureRecord(id: string, data: DepartureRecordUpdateInput) {
  const res = await updateDepartureRecordApi(id, data)
  revalidatePath('/hr/offboarding')
  return res as DepartureRecordApiResponse
}

export async function deleteDepartureRecord(id: string) {
  const res = await deleteDepartureRecordApi(id)
  revalidatePath('/hr/offboarding')
  return res as DepartureRecordDeleteResponse
}

export async function fetchEmployeeById(id: string): Promise<EmployeeResponse> {
  return fetchEmployeeByIdApi(id) as Promise<EmployeeResponse>
}

export async function fetchCandidateById(id: string): Promise<CandidateResponse> {
  return fetchCandidateByIdApi(id) as Promise<CandidateResponse>
}

export async function fetchCandidates(params: CandidateListParams = {}): Promise<CandidateListResponse> {
  return fetchCandidatesApi(params).catch(() => ({ code: 0, message: '', data: [] as Candidate[], meta: { page: 1, page_size: 20, total: 0 } }) as CandidateListResponse)
}

export async function fetchAnnualTrainingPlanById(id: string): Promise<TrainingPlanResponse> {
  return fetchAnnualTrainingPlanByIdApi(id) as Promise<TrainingPlanResponse>
}

export async function fetchPlanItems(id: string): Promise<ApiResponse<AnnualTrainingPlanItem[]>> {
  return fetchPlanItemsApi(id) as Promise<ApiResponse<AnnualTrainingPlanItem[]>>
}

export async function fetchEmployeeByNumber(
  employeeNumber: string
): Promise<components['schemas']['EmployeeResponse']> {
  return fetchEmployeeByNumberApi(employeeNumber)
}

export async function syncTrainingSpecialistsFeishuOpenIds(): Promise<
  components['schemas']['AsyncJobAcceptedResponse']['data']
> {
  const res = await syncTrainingSpecialistsFeishuOpenIdsApi()
  revalidatePath('/hr/training/specialists')
  return res
}

// ─── 培训台账 Actions ───

export async function createTrainingLedger(data: TrainingLedgerCreateInput) {
  const json = await createTrainingLedgerApi(data)
  revalidatePath('/hr/training-ledger')
  return json
}

export async function updateTrainingLedger(id: string, data: TrainingLedgerUpdateInput) {
  const json = await updateTrainingLedgerApi(id, data)
  revalidatePath('/hr/training-ledger')
  return json
}

export async function deleteTrainingLedger(id: string) {
  const json = await deleteTrainingLedgerApi(id)
  revalidatePath('/hr/training-ledger')
  return json
}

export async function createTrainingLedgerPage(data: components['schemas']['TrainingLedgerPageCreate']) {
  const json = await createTrainingLedgerPageApi(data)
  revalidatePath('/hr/training-ledger')
  return json
}

// ─── 培训通知 Actions ───

export async function sendTrainingNotification(
  data: TrainingNotifyData,
): Promise<components['schemas']['AsyncJobAccepted']> {
  const res = await sendTrainingNotificationApi(data)
  return unwrapResponse(res)
}

// ─── Document Generation Actions (moved from client API) ───

type GeneratedBlobPayload<T, F> = T & { factory?: F }

export async function generateTrainingSignInSheet(
  data: GeneratedBlobPayload<components['schemas']['TrainingSignInSheetInput'], TrainingSignInFactory>
): Promise<Blob> {
  const { factory = 'old', ...payload } = data
  const blob = await generateTrainingSignInSheetApi(payload, factory)
  revalidatePath('/hr')
  return blob
}

export async function generateTrainingNotification(
  data: GeneratedBlobPayload<components['schemas']['TrainingNotificationInput'], TrainingNotificationFactory>
): Promise<Blob> {
  const { factory = 'old', ...payload } = data
  const blob = await generateTrainingNotificationApi(payload, factory)
  revalidatePath('/hr')
  return blob
}

/**
 * 生成培训效果评估表。
 *
 * Server Action 不能直接回传 `Blob`（不可序列化），因此转成 base64 由客户端
 * 还原为 Blob 下载。docx 体积下 +33% 可接受。
 */
export async function generateTrainingEvaluation(
  data: GeneratedBlobPayload<components['schemas']['TrainingEvaluationInput'], TrainingEvaluationFactory>
): Promise<{ base64: string; filename: string }> {
  const { factory = 'old', ...payload } = data
  const blob = await generateTrainingEvaluationApi(payload, factory)
  revalidatePath('/hr')
  const safeDate = payload.training_date ? String(payload.training_date).replace(/-/g, '') : 'nodate'
  return {
    base64: Buffer.from(await blob.arrayBuffer()).toString('base64'),
    filename: `training_evaluation_${safeDate}.docx`,
  }
}

export async function generateOnboardingEvaluation(
  data: GeneratedBlobPayload<components['schemas']['OnboardingEvaluationInput'], OnboardingEvaluationFactory>
): Promise<Blob> {
  const { factory = 'old', ...payload } = data
  const blob = await generateOnboardingEvaluationApi(payload, factory)
  revalidatePath('/hr')
  return blob
}

// ─── Additional HR Actions (moved from components) ───

export async function createOnboardingTrainingRecord(
  employeeNumber: string,
  options?: OnboardingTrainingRecordExportOptions,
): Promise<Blob> {
  const targetEmployeeId = options?.employee_id || employeeNumber
  return fetchOnboardingTrainingRecordApi(targetEmployeeId, options?.factory ?? 'old')
}

export async function uploadAnnualTrainingPlan(file: File) {
  const fd = new FormData()
  fd.append('file', file)
  const res = await uploadAnnualTrainingPlanApi(fd)
  revalidatePath('/hr')
  return res as MessageResponse
}

export async function uploadTrainers(file: File) {
  const fd = new FormData()
  fd.append('file', file)
  const res = await uploadTrainersApi(fd)
  revalidatePath('/hr/training/trainers')
  return res as ApiResponse<ImportCounts>
}

export async function uploadSopCatalog(file: File) {
  const fd = new FormData()
  fd.append('file', file)
  const res = await uploadSopCatalogApi(fd)
  revalidatePath('/hr/training/sop-catalog')
  return res as ApiResponse<ImportCounts>
}

// ─── TrainingSession Actions ───

export async function fetchTrainingSessionsAction(
  params?: TrainingSessionFilterInput
): Promise<TrainingSessionListResponse> {
  return fetchTrainingSessionsApi(params) as Promise<TrainingSessionListResponse>
}

export async function createTrainingSession(data: TrainingSessionCreateInput) {
  const res = await createTrainingSessionApi(data)
  revalidatePath('/hr/training/records')
  return res as ApiResponse<TrainingSession>
}

export async function updateTrainingSession(id: string, data: TrainingSessionUpdateInput) {
  const res = await updateTrainingSessionApi(id, data)
  revalidatePath('/hr/training/records')
  return res as ApiResponse<TrainingSession>
}

export async function deleteTrainingSession(id: string) {
  const res = await deleteTrainingSessionApi(id)
  revalidatePath('/hr/training/records')
  return res as DeleteResponse
}

export async function updateTrainingSessionStatus(
  id: string,
  status: components['schemas']['TrainingSessionStatusUpdate']['status'],
) {
  const res = await updateTrainingSessionStatusApi(id, status)
  revalidatePath('/hr/training/records')
  return res as ApiResponse<TrainingSession>
}

export async function fetchTrainingSessionByIdAction(id: string): Promise<TrainingSessionResponse> {
  return fetchTrainingSessionByIdApi(id) as Promise<TrainingSessionResponse>
}

export async function sendTrainingSessionSelectTasksAction(
  id: string
): Promise<components['schemas']['AsyncJobAcceptedResponse']> {
  const res = await sendTrainingSessionSelectTasksApi(id)
  revalidatePath('/hr/training/records')
  return res
}

export async function fetchTrainingSessionSelectTasksAction(id: string): Promise<ApiResponse<SelectTask[]>> {
  return fetchTrainingSessionSelectTasksApi(id) as Promise<ApiResponse<SelectTask[]>>
}

export async function sendTrainingSelectTaskAction(
  data: components['schemas']['TrainingSelectTaskCreate'],
): Promise<components['schemas']['DataResponse_TrainingSelectTaskSendResult_']> {
  const res = await sendTrainingSelectTaskApi(data)
  revalidatePath('/hr/training')
  return res
}

export async function savePrejobTemplateAction(
  department: string,
  factory: PrejobTemplateFactory,
  items: components['schemas']['PrejobTemplateItem'][]
) {
  const res = await savePrejobTemplateApi({ department, factory, items })
  revalidatePath('/hr/training/prejob')
  return res as PrejobTemplate
}

export async function generatePrejobTrainingPlanAction(
  employeeId: string,
  employeeName: string,
  factory: PrejobTrainingPlanFactory = 'old',
  items?: components['schemas']['PrejobTemplateItem'][]
): Promise<Blob> {
  const blob = await generatePrejobTrainingPlanApi(employeeId, factory, items || null)
  revalidatePath('/hr')
  return blob
}

export async function submitTrainingSelectTaskAction(
  token: string,
  data: components['schemas']['TrainingSelectTaskSubmit'],
): Promise<components['schemas']['TrainingSelectTask']> {
  const res = await submitTrainingSelectTaskApi(token, data)
  revalidatePath('/hr/training')
  return res
}

export async function createTrainingTeamAction(data: components['schemas']['TrainingTeamCreate']) {
  const res = await createTrainingTeamApi(data)
  revalidatePath('/hr/training/team')
  return res as TrainingTeam
}

export async function updateTrainingTeamAction(id: string, data: components['schemas']['TrainingTeamUpdate']) {
  const res = await updateTrainingTeamApi(id, data)
  revalidatePath('/hr/training/team')
  return res as TrainingTeam
}

export async function deleteTrainingTeamAction(id: string) {
  const res = await deleteTrainingTeamApi(id)
  revalidatePath('/hr/training/team')
  return res as DeleteResponse
}

export async function upsertTrainingSpecialistAction(data: components['schemas']['TrainingSpecialistCreate']) {
  const res = await upsertTrainingSpecialistApi(data)
  revalidatePath('/hr/training/specialists')
  return res as TrainingSpecialist
}

export async function deleteTrainingSpecialistAction(id: string) {
  const res = await deleteTrainingSpecialistApi(id)
  revalidatePath('/hr/training/specialists')
  return res as DeleteResponse
}

// ── 人员流动分析（后台任务；POST 走 Server Action）──

export async function submitTurnoverAnalysisJob(): Promise<string> {
  const res = await submitTurnoverAnalysisJobApi()
  return unwrapResponse(res).job_id
}

// ── 员工档案（飞书通讯录只读镜像，ticket #198）──

export async function fetchEmployeeProfilesAction(
  params?: EmployeeProfilesQuery
): Promise<EmployeeProfileListResponse> {
  return fetchEmployeeProfilesApi(params)
}

export async function fetchEmployeeProfileDetailAction(
  identifier: string
): Promise<EmployeeProfileDetailResponse> {
  return fetchEmployeeProfileDetailApi(identifier)
}

export async function fetchEmployeeDepartmentsAction(): Promise<OrgDepartmentTreeResponse> {
  return fetchEmployeeDepartmentsApi()
}

// ── 离职流程接入平台（Server Actions）──

type OffboardingFlowListQuery = NonNullable<
  operations['list_offboarding_flows_api_v1_hr_offboarding_flows_get']['parameters']['query']
>
type OffboardingReconciliationQuery = NonNullable<
  operations['list_offboarding_reconciliation_api_v1_hr_offboarding_reconciliation_get']['parameters']['query']
>

export async function fetchOffboardingFlowsAction(
  params?: OffboardingFlowListQuery,
): Promise<components['schemas']['OffboardingFlowListApiResponse']> {
  return fetchOffboardingFlowsApi(params)
}

export async function fetchOffboardingFlowDetailAction(
  flowId: string,
): Promise<components['schemas']['OffboardingFlowDetailApiResponse']> {
  return fetchOffboardingFlowDetailApi(flowId)
}

export async function fetchMyOffboardingFlowsAction(params?: {
  page?: number
  page_size?: number
}): Promise<components['schemas']['OffboardingFlowListApiResponse']> {
  return fetchMyOffboardingFlowsApi(params)
}

export async function fetchMyOffboardingFlowDetailAction(
  flowId: string,
): Promise<components['schemas']['OffboardingFlowDetailApiResponse']> {
  return fetchMyOffboardingFlowDetailApi(flowId)
}

export async function fetchOffboardingApplyLinkAction(): Promise<
  components['schemas']['OffboardingApplyLinkApiResponse']
> {
  return fetchOffboardingApplyLinkApi()
}

export async function syncSingleOffboardingFlowAction(
  flowId: string,
): Promise<components['schemas']['OffboardingFlowDetailApiResponse']> {
  const res = await syncSingleOffboardingFlowApi(flowId)
  revalidatePath(`/hr/offboarding/flows/${flowId}`)
  revalidatePath('/hr/offboarding/flows')
  return res
}

export async function triggerOffboardingSyncAction(): Promise<string> {
  const res = await triggerOffboardingSyncApi()
  return unwrapResponse(res).job_id
}

export async function updateOffboardingPersonInfoAction(
  flowId: string,
  data: components['schemas']['OffboardingPersonInfoUpdate'],
): Promise<components['schemas']['OffboardingFlowDetailApiResponse']> {
  const res = await updateOffboardingPersonInfoApi(flowId, data)
  revalidatePath(`/hr/offboarding/flows/${flowId}`)
  revalidatePath('/hr/offboarding/flows')
  return res
}

export async function patchOffboardingClearanceAction(
  itemId: string,
  data: components['schemas']['OffboardingClearancePatch'],
): Promise<components['schemas']['OffboardingFlowDetailApiResponse']> {
  const res = await patchOffboardingClearanceApi(itemId, data)
  revalidatePath('/hr/offboarding/flows')
  revalidatePath('/hr/offboarding/board')
  revalidatePath('/hr/offboarding/todos')
  return res
}

export async function disableOffboardingErpAccountAction(
  itemId: string,
): Promise<components['schemas']['OffboardingFlowDetailApiResponse']> {
  const res = await disableOffboardingErpAccountApi(itemId)
  revalidatePath('/hr/offboarding/flows')
  return res
}

export async function closeOffboardingFlowAction(
  flowId: string,
  data: components['schemas']['OffboardingCloseRequest'],
): Promise<components['schemas']['OffboardingFlowDetailApiResponse']> {
  const res = await closeOffboardingFlowApi(flowId, data)
  revalidatePath(`/hr/offboarding/flows/${flowId}`)
  revalidatePath('/hr/offboarding/flows')
  revalidatePath('/hr/offboarding')
  revalidatePath('/hr/offboarding/board')
  return res
}

export async function archiveOffboardingFlowAction(
  flowId: string,
): Promise<components['schemas']['OffboardingFlowDetailApiResponse']> {
  const res = await archiveOffboardingFlowApi(flowId)
  revalidatePath(`/hr/offboarding/flows/${flowId}`)
  revalidatePath('/hr/offboarding/flows')
  return res
}

export async function generateOffboardingCertificateAction(
  flowId: string,
  data: components['schemas']['OffboardingCertificateGenerateRequest'],
): Promise<components['schemas']['OffboardingCertificateListApiResponse']> {
  const res = await generateOffboardingCertificateApi(flowId, data)
  revalidatePath(`/hr/offboarding/flows/${flowId}`)
  return res
}

export async function voidOffboardingCertificateAction(
  certId: string,
  data: components['schemas']['OffboardingCertificateVoidRequest'],
): Promise<components['schemas']['OffboardingCertificateApiResponse']> {
  const res = await voidOffboardingCertificateApi(certId, data)
  revalidatePath('/hr/offboarding/flows')
  return res
}

export async function updateOffboardingAfterAction(
  actionId: string,
  data: components['schemas']['OffboardingAfterActionUpdate'],
): Promise<components['schemas']['OffboardingAfterActionApiResponse']> {
  const res = await updateOffboardingAfterActionApi(actionId, data)
  revalidatePath('/hr/offboarding/todos')
  revalidatePath('/hr/offboarding/flows')
  return res
}

export async function fetchOffboardingBoardAction(params?: {
  department_level1?: string
}): Promise<components['schemas']['OffboardingBoardApiResponse']> {
  return fetchOffboardingBoardApi(params)
}

export async function fetchOffboardingReconciliationAction(
  params?: OffboardingReconciliationQuery,
): Promise<components['schemas']['OffboardingReconciliationListApiResponse']> {
  return fetchOffboardingReconciliationApi(params)
}

export async function triggerOffboardingReconciliationAction(): Promise<string> {
  const res = await triggerOffboardingReconciliationApi()
  return unwrapResponse(res).job_id
}

export async function backfillOffboardingReconciliationAction(
  itemId: string,
  data: components['schemas']['OffboardingReconciliationBackfillRequest'],
): Promise<components['schemas']['OffboardingReconciliationActionApiResponse']> {
  const res = await backfillOffboardingReconciliationApi(itemId, data)
  revalidatePath('/hr/offboarding/reconciliation')
  revalidatePath('/hr/offboarding')
  revalidatePath('/hr/offboarding/flows')
  return res
}

export async function ignoreOffboardingReconciliationAction(
  itemId: string,
  data: components['schemas']['OffboardingReconciliationIgnoreRequest'],
): Promise<components['schemas']['OffboardingReconciliationActionApiResponse']> {
  const res = await ignoreOffboardingReconciliationApi(itemId, data)
  revalidatePath('/hr/offboarding/reconciliation')
  return res
}

export async function fetchOffboardingTodosAction(): Promise<components['schemas']['OffboardingTodoListApiResponse']> {
  return fetchOffboardingTodosApi()
}

export async function sendOffboardingRemindAction(
  data: components['schemas']['OffboardingRemindRequest'],
): Promise<components['schemas']['OffboardingRemindApiResponse']> {
  const res = await sendOffboardingRemindApi(data)
  revalidatePath(`/hr/offboarding/flows/${data.flow_id}`)
  revalidatePath('/hr/offboarding/board')
  return res
}

export async function fetchOffboardingFeishuHealthAction(): Promise<
  components['schemas']['OffboardingFeishuHealthApiResponse']
> {
  return fetchOffboardingFeishuHealthApi()
}
