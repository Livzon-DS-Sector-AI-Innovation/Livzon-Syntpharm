import { apiFetch, apiFetchData, apiFetchRaw, getApiBaseUrl } from '@/lib/api/server/base'
import type { components, operations } from '@/types/generated/schema'
import type {
  CandidateListParams,
  EmployeeProfileDetailResponse,
  EmployeeProfileListResponse,
  OrgDepartmentTreeResponse,
  OrgSyncStatusResponse,
  OrgSyncTriggerResponse,
} from '@/types/hr'

type Schemas = components['schemas']
type OnboardingRecordListQuery = NonNullable<
  operations['list_onboarding_records_api_v1_hr_onboarding_records_get']['parameters']['query']
>
type DepartureRecordListQuery = NonNullable<
  operations['list_departure_records_api_v1_hr_departure_records_get']['parameters']['query']
>
type EmployeeListQuery = NonNullable<
  NonNullable<operations['list_employees_api_v1_hr_employees_get']['parameters']>['query']
>
type DepartmentListQuery = NonNullable<
  NonNullable<operations['list_departments_api_v1_hr_departments_get']['parameters']>['query']
>
type EmployeeProfilesQuery = NonNullable<
  NonNullable<operations['list_employee_profiles_api_v1_hr_people_get']['parameters']>['query']
>
type TrainingSessionListQuery = NonNullable<
  NonNullable<operations['list_training_sessions_api_v1_hr_training_sessions_get']['parameters']>['query']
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
type CandidateListApiResponse =
  operations['list_candidates_api_v1_hr_candidates_get']['responses']['200']['content']['application/json; charset=utf-8']

async function postFormData<T = Schemas['ApiResponse']>(url: string, body: FormData): Promise<T> {
  return apiFetch<T>(url, { method: 'POST', body })
}

async function fetchBinaryBlob(url: string, options?: RequestInit): Promise<Blob> {
  // apiFetchRaw 会带上 Authorization 头；裸 fetch 会绕过服务端鉴权。
  const res = await apiFetchRaw(url, options)
  return res.blob()
}

export async function fetchEmployeesApi(params?: EmployeeListQuery) {
  const searchParams = new URLSearchParams()
  if (params?.department) searchParams.set('department', String(params.department))
  if (params?.status) searchParams.set('status', String(params.status))
  if (params?.keyword) searchParams.set('keyword', String(params.keyword))
  searchParams.set('page', String(params?.page || 1))
  searchParams.set('page_size', String(params?.page_size || 20))
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/employees?${searchParams.toString()}`)
}

export async function createEmployeeApi(
  data: Schemas['EmployeeCreate'],
): Promise<Schemas['DataResponse_EmployeeResponse_']> {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/employees`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateEmployeeApi(
  id: string,
  data: Schemas['EmployeeUpdate'],
): Promise<Schemas['DataResponse_EmployeeResponse_']> {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/employees/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteEmployeeApi(id: string): Promise<Schemas['app__shared__schemas__MessageApiResponse']> {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/employees/${id}`, {
    method: 'DELETE',
  })
}

export async function uploadEmployeesApi(formData: FormData): Promise<Schemas['ApiResponse']> {
  return postFormData<Schemas['ApiResponse']>(`${getApiBaseUrl()}/api/v1/hr/employees/upload`, formData)
}

export async function syncFromFeishuApi(): Promise<Schemas['AsyncJobAcceptedResponse']> {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/employees/sync-from-feishu`, {
    method: 'POST',
  })
}

export async function syncToFeishuApi(id: string): Promise<Schemas['DataResponse_EmployeeFeishuSyncResult_']> {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/employees/${id}/sync-to-feishu`, {
    method: 'POST',
  })
}

export async function fetchOrgDepartmentsApi(): Promise<OrgDepartmentTreeResponse['data']> {
  return apiFetchData<OrgDepartmentTreeResponse['data']>(`${getApiBaseUrl()}/api/v1/hr/org/departments`)
}

export async function fetchOrgSyncStatusApi(): Promise<OrgSyncStatusResponse['data']> {
  return apiFetchData<OrgSyncStatusResponse['data']>(`${getApiBaseUrl()}/api/v1/hr/org/sync-status`)
}

export async function triggerOrgSyncApi(): Promise<OrgSyncTriggerResponse['data']> {
  return apiFetchData<OrgSyncTriggerResponse['data']>(`${getApiBaseUrl()}/api/v1/hr/org/sync`, {
    method: 'POST',
  })
}

export async function fetchDepartmentsApi(params?: DepartmentListQuery) {
  const searchParams = new URLSearchParams()
  if (params?.keyword) searchParams.set('keyword', String(params.keyword))
  searchParams.set('page', String(params?.page || 1))
  searchParams.set('page_size', String(params?.page_size || 100))
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/departments?${searchParams.toString()}`)
}








export async function createAnnualTrainingPlanApi(data: Schemas['AnnualTrainingPlanCreate']) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/annual-training-plans`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function deleteAnnualTrainingPlanApi(id: string) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/annual-training-plans/${id}`, {
    method: 'DELETE',
  })
}

export async function deleteAnnualPlanItemApi(planId: string, itemId: string) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/annual-training-plans/${planId}/items/${itemId}`, {
    method: 'DELETE',
  })
}

export async function batchUpdatePlanItemsApi(planId: string, data: Schemas['AnnualTrainingPlanItemBatchUpdate']) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/annual-training-plans/${planId}/items/batch`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function fetchOnboardingRecordsApi(
  params?: OnboardingRecordListQuery,
): Promise<Schemas['OnboardingRecordListApiResponse']> {
  const searchParams = new URLSearchParams()
  if (params?.department) searchParams.set('department', String(params.department))
  if (params?.keyword) searchParams.set('keyword', String(params.keyword))
  searchParams.set('page', String(params?.page || 1))
  searchParams.set('page_size', String(params?.page_size || 20))
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/onboarding-records?${searchParams.toString()}`)
}

export async function createOnboardingRecordApi(
  data: Schemas['OnboardingRecordCreate'],
): Promise<Schemas['OnboardingRecordApiResponse']> {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/onboarding-records`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateOnboardingRecordApi(
  id: string,
  data: Schemas['OnboardingRecordUpdate'],
): Promise<Schemas['OnboardingRecordApiResponse']> {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/onboarding-records/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteOnboardingRecordApi(id: string) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/onboarding-records/${id}`, {
    method: 'DELETE',
  })
}

export async function fetchDepartureRecordsApi(
  params?: DepartureRecordListQuery,
): Promise<Schemas['DepartureRecordListApiResponse']> {
  const searchParams = new URLSearchParams()
  if (params?.department) searchParams.set('department', params.department)
  if (params?.keyword) searchParams.set('keyword', params.keyword)
  searchParams.set('page', String(params?.page || 1))
  searchParams.set('page_size', String(params?.page_size || 20))
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/departure-records?${searchParams.toString()}`)
}

export async function createDepartureRecordApi(
  data: Schemas['DepartureRecordCreate'],
): Promise<Schemas['DepartureRecordApiResponse']> {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/departure-records`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateDepartureRecordApi(
  id: string,
  data: Schemas['DepartureRecordUpdate'],
): Promise<Schemas['DepartureRecordApiResponse']> {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/departure-records/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteDepartureRecordApi(id: string) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/departure-records/${id}`, {
    method: 'DELETE',
  })
}

export async function fetchEmployeeByIdApi(id: string) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/employees/${id}`)
}

export async function fetchCandidateByIdApi(id: string) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/candidates/${id}`)
}

export async function fetchCandidatesApi(params?: CandidateListParams): Promise<CandidateListApiResponse> {
  const searchParams = new URLSearchParams()
  if (params?.position) searchParams.set('position', String(params.position))
  if (params?.education) searchParams.set('education', String(params.education))
  if (params?.recommendation_level) searchParams.set('recommendation_level', String(params.recommendation_level))
  if (params?.sync_status) searchParams.set('sync_status', String(params.sync_status))
  if (params?.keyword) searchParams.set('keyword', String(params.keyword))
  searchParams.set('page', String(params?.page || 1))
  searchParams.set('page_size', String(params?.page_size || 20))
  return apiFetch<CandidateListApiResponse>(`${getApiBaseUrl()}/api/v1/hr/candidates?${searchParams.toString()}`)
}

export async function fetchAnnualTrainingPlanByIdApi(id: string) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/annual-training-plans/${id}`)
}

export async function fetchPlanItemsApi(id: string) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/annual-training-plans/${id}/items`)
}

export async function fetchEmployeeByNumberApi(employeeNumber: string): Promise<Schemas['EmployeeResponse']> {
  return apiFetchData<Schemas['EmployeeResponse']>(
    `${getApiBaseUrl()}/api/v1/hr/employees/by-number/${employeeNumber}`,
  )
}

export async function syncTrainingSpecialistsFeishuOpenIdsApi(): Promise<Schemas['AsyncJobAcceptedResponse']['data']> {
  return apiFetchData<Schemas['AsyncJobAcceptedResponse']['data']>(
    `${getApiBaseUrl()}/api/v1/hr/training-specialists/sync-feishu-openids`,
    { method: 'POST' },
  )
}

export async function createTrainingLedgerApi(
  data: Schemas['TrainingLedgerCreate'],
): Promise<Schemas['DataResponse_TrainingLedgerResponse_']> {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/training-ledgers`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateTrainingLedgerApi(
  id: string,
  data: Schemas['TrainingLedgerUpdate'],
): Promise<Schemas['DataResponse_TrainingLedgerResponse_']> {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/training-ledgers/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteTrainingLedgerApi(id: string) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/training-ledgers/${id}`, {
    method: 'DELETE',
  })
}

export async function createTrainingLedgerPageApi(
  data: Schemas['TrainingLedgerPageCreate'],
): Promise<Schemas['DataResponse_TrainingLedgerPageResponse_']> {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/training-ledgers/pages`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function sendTrainingNotificationApi(
  data: Schemas['TrainingNotifyInput'],
): Promise<Schemas['AsyncJobAcceptedResponse']> {
  return apiFetch<Schemas['AsyncJobAcceptedResponse']>(
    `${getApiBaseUrl()}/api/v1/hr/training-notifications/send`,
    {
      method: 'POST',
      body: JSON.stringify(data),
    },
  )
}

export async function generateTrainingSignInSheetApi(
  data: Schemas['TrainingSignInSheetInput'],
  factory: TrainingSignInFactory = 'old',
): Promise<Blob> {
  return fetchBinaryBlob(`${getApiBaseUrl()}/api/v1/hr/training-sign-in-sheet?factory=${factory ?? 'old'}`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function generateTrainingNotificationApi(
  data: Schemas['TrainingNotificationInput'],
  factory: TrainingNotificationFactory = 'old',
): Promise<Blob> {
  return fetchBinaryBlob(`${getApiBaseUrl()}/api/v1/hr/training-notification?factory=${factory ?? 'old'}`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function generateTrainingEvaluationApi(
  data: Schemas['TrainingEvaluationInput'],
  factory: TrainingEvaluationFactory = 'old',
): Promise<Blob> {
  return fetchBinaryBlob(`${getApiBaseUrl()}/api/v1/hr/training-evaluation?factory=${factory ?? 'old'}`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function generateOnboardingEvaluationApi(
  data: Schemas['OnboardingEvaluationInput'],
  factory: OnboardingEvaluationFactory = 'old',
): Promise<Blob> {
  return fetchBinaryBlob(`${getApiBaseUrl()}/api/v1/hr/onboarding-evaluation?factory=${factory ?? 'old'}`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function fetchOnboardingTrainingRecordApi(
  employeeId: string,
  factory: OnboardingTrainingRecordFactory = 'old',
): Promise<Blob> {
  return fetchBinaryBlob(
    `${getApiBaseUrl()}/api/v1/hr/employees/${encodeURIComponent(employeeId)}/onboarding-training-record?factory=${encodeURIComponent(factory ?? 'old')}`,
  )
}

export async function uploadAnnualTrainingPlanApi(formData: FormData): Promise<Schemas['ApiResponse']> {
  return postFormData<Schemas['ApiResponse']>(`${getApiBaseUrl()}/api/v1/hr/annual-training-plans/upload`, formData)
}

export async function uploadTrainersApi(formData: FormData): Promise<Schemas['ApiResponse']> {
  return postFormData<Schemas['ApiResponse']>(`${getApiBaseUrl()}/api/v1/hr/trainers/upload`, formData)
}

export async function uploadSopCatalogApi(formData: FormData): Promise<Schemas['ApiResponse']> {
  return postFormData<Schemas['ApiResponse']>(`${getApiBaseUrl()}/api/v1/hr/sop-catalog/upload`, formData)
}

export async function fetchTrainingSessionsApi(params?: TrainingSessionListQuery) {
  const searchParams = new URLSearchParams()
  if (params?.department) searchParams.set('department', String(params.department))
  if (params?.keyword) searchParams.set('keyword', String(params.keyword))
  if (params?.date_from) searchParams.set('date_from', String(params.date_from))
  if (params?.date_to) searchParams.set('date_to', String(params.date_to))
  searchParams.set('page', String(params?.page || 1))
  searchParams.set('page_size', String(params?.page_size || 20))
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/training-sessions?${searchParams.toString()}`)
}

export async function createTrainingSessionApi(
  data: Schemas['TrainingSessionCreate'],
): Promise<Schemas['DataResponse_TrainingSessionResponse_']> {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/training-sessions`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateTrainingSessionApi(
  id: string,
  data: Schemas['TrainingSessionUpdate'],
): Promise<Schemas['DataResponse_TrainingSessionResponse_']> {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/training-sessions/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteTrainingSessionApi(id: string) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/training-sessions/${id}`, {
    method: 'DELETE',
  })
}

export async function updateTrainingSessionStatusApi(
  id: string,
  status: Schemas['TrainingSessionStatusUpdate']['status'],
): Promise<Schemas['DataResponse_TrainingSessionResponse_']> {
  const body: Schemas['TrainingSessionStatusUpdate'] = { status }
  return apiFetch<Schemas['DataResponse_TrainingSessionResponse_']>(
    `${getApiBaseUrl()}/api/v1/hr/training-sessions/${id}/status`,
    {
      method: 'PUT',
      body: JSON.stringify(body),
    },
  )
}

export async function fetchTrainingSessionByIdApi(id: string) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/training-sessions/${id}`)
}

export async function sendTrainingSessionSelectTasksApi(id: string): Promise<Schemas['AsyncJobAcceptedResponse']> {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/training-sessions/${id}/send-select-tasks`, {
    method: 'POST',
  })
}

export async function fetchTrainingSessionSelectTasksApi(id: string) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/training-sessions/${id}/select-tasks`)
}

export async function fetchTrainingSelectTasks(sessionId?: string) {
  const url = sessionId
    ? `${getApiBaseUrl()}/api/v1/hr/training-sessions/${sessionId}/select-tasks`
    : `${getApiBaseUrl()}/api/v1/hr/training-select-tasks`
  return apiFetch(url)
}

export async function fetchTrainingSelectTask(
  token: string,
): Promise<Schemas['DataResponse_TrainingSelectTask_']> {
  return apiFetch<Schemas['DataResponse_TrainingSelectTask_']>(
    `${getApiBaseUrl()}/api/v1/hr/training-select-tasks/${token}`,
  )
}

export async function sendTrainingSelectTaskApi(
  data: Schemas['TrainingSelectTaskCreate'],
): Promise<Schemas['DataResponse_TrainingSelectTaskSendResult_']> {
  return apiFetch<Schemas['DataResponse_TrainingSelectTaskSendResult_']>(
    `${getApiBaseUrl()}/api/v1/hr/training-select-tasks/send`,
    {
      method: 'POST',
      body: JSON.stringify(data),
    },
  )
}

export async function savePrejobTemplateApi(data: Schemas['PrejobTemplateCreate']) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/prejob-training-templates`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function generatePrejobTrainingPlanApi(
  employeeId: string,
  factory: PrejobTrainingPlanFactory = 'old',
  body: Schemas['PrejobTemplateItem'][] | null,
): Promise<Blob> {
  return fetchBinaryBlob(
    `${getApiBaseUrl()}/api/v1/hr/employees/${employeeId}/prejob-training-plan?factory=${factory ?? 'old'}`,
    {
      method: 'POST',
      body: JSON.stringify(body),
    }
  )
}

export async function submitTrainingSelectTaskApi(
  token: string,
  data: Schemas['TrainingSelectTaskSubmit'],
): Promise<Schemas['TrainingSelectTask']> {
  return apiFetchData<Schemas['TrainingSelectTask']>(
    `${getApiBaseUrl()}/api/v1/hr/training-select-tasks/${token}/submit`,
    { method: 'POST', body: JSON.stringify(data) },
  )
}

export async function createTrainingTeamApi(data: Schemas['TrainingTeamCreate']) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/training-teams`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateTrainingTeamApi(id: string, data: Schemas['TrainingTeamUpdate']) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/training-teams/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteTrainingTeamApi(id: string) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/training-teams/${id}`, {
    method: 'DELETE',
  })
}

export async function upsertTrainingSpecialistApi(data: Schemas['TrainingSpecialistCreate']) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/training-specialists`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function deleteTrainingSpecialistApi(id: string) {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/training-specialists/${id}`, {
    method: 'DELETE',
  })
}

// ── 人员流动分析（后台任务）──

export async function submitTurnoverAnalysisJobApi(): Promise<Schemas['AsyncJobAcceptedResponse']> {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/turnover-analysis`, {
    method: 'POST',
  })
}

// ── 员工档案（飞书通讯录只读镜像，ticket #198）──

export async function fetchEmployeeProfilesApi(params?: EmployeeProfilesQuery): Promise<EmployeeProfileListResponse> {
  const searchParams = new URLSearchParams()
  if (params?.department_id) searchParams.set('department_id', params.department_id)
  if (params?.status) searchParams.set('status', params.status)
  if (params?.keyword) searchParams.set('keyword', params.keyword)
  searchParams.set('page', String(params?.page || 1))
  searchParams.set('page_size', String(params?.page_size || 20))
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/people?${searchParams.toString()}`)
}

export async function fetchEmployeeProfileDetailApi(identifier: string): Promise<EmployeeProfileDetailResponse> {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/people/${encodeURIComponent(identifier)}`)
}

export async function fetchEmployeeDepartmentsApi(): Promise<OrgDepartmentTreeResponse> {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/people/departments`)
}

// ── 离职流程接入平台 ──

type OffboardingFlowListQuery = NonNullable<
  operations['list_offboarding_flows_api_v1_hr_offboarding_flows_get']['parameters']['query']
>
type OffboardingReconciliationQuery = NonNullable<
  operations['list_offboarding_reconciliation_api_v1_hr_offboarding_reconciliation_get']['parameters']['query']
>

export async function fetchOffboardingFlowsApi(
  params?: OffboardingFlowListQuery,
): Promise<Schemas['OffboardingFlowListApiResponse']> {
  const qs = new URLSearchParams()
  if (params?.status) qs.set('status', params.status)
  if (params?.keyword) qs.set('keyword', params.keyword)
  if (params?.department_level1) qs.set('department_level1', params.department_level1)
  if (params?.leave_category) qs.set('leave_category', params.leave_category)
  if (params?.only_stuck !== undefined) qs.set('only_stuck', String(params.only_stuck))
  if (params?.include_archived !== undefined) qs.set('include_archived', String(params.include_archived))
  qs.set('page', String(params?.page ?? 1))
  qs.set('page_size', String(params?.page_size ?? 20))
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/offboarding/flows?${qs.toString()}`)
}

export async function fetchOffboardingFlowDetailApi(
  flowId: string,
): Promise<Schemas['OffboardingFlowDetailApiResponse']> {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/offboarding/flows/${encodeURIComponent(flowId)}`)
}

export async function fetchMyOffboardingFlowsApi(params?: {
  page?: number
  page_size?: number
}): Promise<Schemas['OffboardingFlowListApiResponse']> {
  const qs = new URLSearchParams()
  qs.set('page', String(params?.page ?? 1))
  qs.set('page_size', String(params?.page_size ?? 20))
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/offboarding/my-flows?${qs.toString()}`)
}

export async function fetchMyOffboardingFlowDetailApi(
  flowId: string,
): Promise<Schemas['OffboardingFlowDetailApiResponse']> {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/offboarding/my-flows/${encodeURIComponent(flowId)}`)
}

export async function fetchOffboardingApplyLinkApi(): Promise<Schemas['OffboardingApplyLinkApiResponse']> {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/offboarding/apply-link`)
}

export async function syncSingleOffboardingFlowApi(
  flowId: string,
): Promise<Schemas['OffboardingFlowDetailApiResponse']> {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/offboarding/flows/${encodeURIComponent(flowId)}/sync`, {
    method: 'POST',
  })
}

export async function triggerOffboardingSyncApi(): Promise<Schemas['AsyncJobAcceptedResponse']> {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/offboarding/sync`, {
    method: 'POST',
  })
}

export async function updateOffboardingPersonInfoApi(
  flowId: string,
  data: Schemas['OffboardingPersonInfoUpdate'],
): Promise<Schemas['OffboardingFlowDetailApiResponse']> {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/offboarding/flows/${encodeURIComponent(flowId)}/person-info`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  })
}

export async function patchOffboardingClearanceApi(
  itemId: string,
  data: Schemas['OffboardingClearancePatch'],
): Promise<Schemas['OffboardingFlowDetailApiResponse']> {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/offboarding/clearance/${encodeURIComponent(itemId)}`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  })
}

export async function disableOffboardingErpAccountApi(
  itemId: string,
): Promise<Schemas['OffboardingFlowDetailApiResponse']> {
  return apiFetch(
    `${getApiBaseUrl()}/api/v1/hr/offboarding/clearance/${encodeURIComponent(itemId)}/disable-erp-account`,
    { method: 'POST' },
  )
}

export async function closeOffboardingFlowApi(
  flowId: string,
  data: Schemas['OffboardingCloseRequest'],
): Promise<Schemas['OffboardingFlowDetailApiResponse']> {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/offboarding/flows/${encodeURIComponent(flowId)}/close`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function archiveOffboardingFlowApi(
  flowId: string,
): Promise<Schemas['OffboardingFlowDetailApiResponse']> {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/offboarding/flows/${encodeURIComponent(flowId)}/archive`, {
    method: 'POST',
  })
}

export async function generateOffboardingCertificateApi(
  flowId: string,
  data: Schemas['OffboardingCertificateGenerateRequest'],
): Promise<Schemas['OffboardingCertificateListApiResponse']> {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/offboarding/flows/${encodeURIComponent(flowId)}/certificate`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function voidOffboardingCertificateApi(
  certId: string,
  data: Schemas['OffboardingCertificateVoidRequest'],
): Promise<Schemas['OffboardingCertificateApiResponse']> {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/offboarding/certificates/${encodeURIComponent(certId)}/void`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateOffboardingAfterActionApi(
  actionId: string,
  data: Schemas['OffboardingAfterActionUpdate'],
): Promise<Schemas['OffboardingAfterActionApiResponse']> {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/offboarding/after-actions/${encodeURIComponent(actionId)}`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  })
}

export async function fetchOffboardingBoardApi(params?: {
  department_level1?: string
}): Promise<Schemas['OffboardingBoardApiResponse']> {
  const qs = new URLSearchParams()
  if (params?.department_level1) qs.set('department_level1', params.department_level1)
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/offboarding/board${suffix}`)
}

export async function fetchOffboardingReconciliationApi(
  params?: OffboardingReconciliationQuery,
): Promise<Schemas['OffboardingReconciliationListApiResponse']> {
  const qs = new URLSearchParams()
  if (params?.status) qs.set('status', params.status)
  if (params?.anomaly_type) qs.set('anomaly_type', params.anomaly_type)
  qs.set('page', String(params?.page ?? 1))
  qs.set('page_size', String(params?.page_size ?? 20))
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/offboarding/reconciliation?${qs.toString()}`)
}

export async function triggerOffboardingReconciliationApi(): Promise<Schemas['AsyncJobAcceptedResponse']> {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/offboarding/reconciliation/run`, {
    method: 'POST',
  })
}

export async function backfillOffboardingReconciliationApi(
  itemId: string,
  data: Schemas['OffboardingReconciliationBackfillRequest'],
): Promise<Schemas['OffboardingReconciliationActionApiResponse']> {
  return apiFetch(
    `${getApiBaseUrl()}/api/v1/hr/offboarding/reconciliation/${encodeURIComponent(itemId)}/backfill`,
    {
      method: 'POST',
      body: JSON.stringify(data),
    },
  )
}

export async function ignoreOffboardingReconciliationApi(
  itemId: string,
  data: Schemas['OffboardingReconciliationIgnoreRequest'],
): Promise<Schemas['OffboardingReconciliationActionApiResponse']> {
  return apiFetch(
    `${getApiBaseUrl()}/api/v1/hr/offboarding/reconciliation/${encodeURIComponent(itemId)}/ignore`,
    {
      method: 'POST',
      body: JSON.stringify(data),
    },
  )
}

export async function fetchOffboardingTodosApi(): Promise<Schemas['OffboardingTodoListApiResponse']> {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/offboarding/todos`)
}

export async function sendOffboardingRemindApi(
  data: Schemas['OffboardingRemindRequest'],
): Promise<Schemas['OffboardingRemindApiResponse']> {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/offboarding/alerts/remind`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function fetchOffboardingFeishuHealthApi(): Promise<Schemas['OffboardingFeishuHealthApiResponse']> {
  return apiFetch(`${getApiBaseUrl()}/api/v1/hr/offboarding/feishu-health`)
}
