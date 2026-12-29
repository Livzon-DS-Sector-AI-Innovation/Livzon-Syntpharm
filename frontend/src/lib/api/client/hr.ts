import type { components, operations } from '@/types/generated/schema'
import type { PaginatedResponse } from '@/types/common'
import { apiGet, apiGetWithMeta, fetchApi, fetchBlob } from '../client'

import {
  Employee,
  EmployeeListResponse,
  EmployeeResponse,
  DepartmentListResponse,
  OnboardingRecord,
  DepartureRecord,
  SyncStatusResponse,
  TrainingPlanResponse,
  TrainingLedgerListResponse,
  TrainingLedgerPageListResponse,
  AnnualTrainingPlanListResponse,
  AnnualTrainingPlanItemListResponse,
  PrejobTemplateResponse,
  CandidateListParams,
  CandidateListResponse,
  CandidateResponse,
  EmployeeProfileDetail,
  EmployeeProfileListData,
  EmployeeProfilesPage,
  OrgDepartmentTreeResponse,
} from '@/types/hr'

type TrainingSelectTaskResponse =
  operations['get_training_select_task_api_v1_hr_training_select_tasks__token__get']['responses']['200']['content']['application/json; charset=utf-8']
type TrainingSelectTaskListResponse =
  operations['list_training_select_tasks_api_v1_hr_training_select_tasks_get']['responses']['200']['content']['application/json; charset=utf-8']
type TrainingSelectTaskResultResponse =
  operations['get_training_select_task_result_api_v1_hr_training_select_tasks__token__result_get']['responses']['200']['content']['application/json; charset=utf-8']
type TrainingSessionSelectTaskListResponse =
  operations['get_training_session_select_tasks_api_v1_hr_training_sessions__session_id__select_tasks_get']['responses']['200']['content']['application/json; charset=utf-8']
type TrainingTeamListResponse =
  operations['list_training_teams_api_v1_hr_training_teams_get']['responses']['200']['content']['application/json; charset=utf-8']
type TrainingSpecialistListResponse =
  operations['list_training_specialists_api_v1_hr_training_specialists_get']['responses']['200']['content']['application/json; charset=utf-8']
type PrejobTemplateFactory = NonNullable<
  operations['get_prejob_template_api_v1_hr_prejob_training_templates_get']['parameters']['query']['factory']
>

const API_BASE = '/api/v1'

type QueryOf<Op extends keyof operations> = {
  [K in keyof NonNullable<operations[Op]['parameters']['query']>]: Exclude<
    NonNullable<operations[Op]['parameters']['query']>[K],
    null
  >
}

export type EmployeeListQuery = QueryOf<'list_employees_api_v1_hr_employees_get'>
export type DepartmentListQuery = QueryOf<'list_departments_api_v1_hr_departments_get'>
export type OnboardingRecordListQuery = QueryOf<'list_onboarding_records_api_v1_hr_onboarding_records_get'>
export type DepartureRecordListQuery = QueryOf<'list_departure_records_api_v1_hr_departure_records_get'>
export type TrainingLedgerListQuery = QueryOf<'list_training_ledgers_api_v1_hr_training_ledgers_get'>
export type AnnualTrainingPlanListQuery = QueryOf<'list_annual_training_plans_api_v1_hr_annual_training_plans_get'>
export type EmployeeProfileListQuery = QueryOf<'list_employee_profiles_api_v1_hr_people_get'>

export async function fetchEmployees(
  params?: EmployeeListQuery,
): Promise<EmployeeListResponse> {
  const searchParams = new URLSearchParams()
  if (params?.department) searchParams.set('department', params.department)
  if (params?.status) searchParams.set('status', params.status)
  if (params?.keyword) searchParams.set('keyword', params.keyword)
  searchParams.set('page', String(params?.page || 1))
  searchParams.set('page_size', String(params?.page_size || 20))

  return fetchApi<EmployeeListResponse>(`${API_BASE}/hr/employees?${searchParams.toString()}`, { cache: 'no-store' })
}

export async function fetchEmployeeById(id: string): Promise<EmployeeResponse> {
  return fetchApi<EmployeeResponse>(`${API_BASE}/hr/employees/${id}`, { cache: 'no-store' })
}

export async function fetchEmployeeByNumber(employeeNumber: string): Promise<Employee> {
  return apiGet<Employee>(`${API_BASE}/hr/employees/by-number/${employeeNumber}`, {
    cache: 'no-store',
  })
}

export async function searchEmployees(params?: Pick<EmployeeListQuery, 'keyword' | 'page' | 'page_size'>): Promise<Employee[]> {
  const searchParams = new URLSearchParams()
  if (params?.keyword) searchParams.set('keyword', params.keyword)
  searchParams.set('page', String(params?.page || 1))
  searchParams.set('page_size', String(params?.page_size || 20))
  const { data } = await apiGetWithMeta<Employee[]>(`${API_BASE}/hr/employees?${searchParams.toString()}`, {
    cache: 'no-store',
  })
  return data ?? []
}

export async function fetchDepartments(
  params?: DepartmentListQuery,
): Promise<DepartmentListResponse> {
  const searchParams = new URLSearchParams()
  if (params?.keyword) searchParams.set('keyword', params.keyword)
  searchParams.set('page', String(params?.page || 1))
  searchParams.set('page_size', String(params?.page_size || 100))

  return fetchApi<DepartmentListResponse>(`${API_BASE}/hr/departments?${searchParams.toString()}`, { cache: 'no-store' })
}

export async function fetchOnboardingRecords(
  params?: OnboardingRecordListQuery,
): Promise<PaginatedResponse<OnboardingRecord>> {
  const searchParams = new URLSearchParams()
  if (params?.department) searchParams.set('department', params.department)
  if (params?.keyword) searchParams.set('keyword', params.keyword)
  searchParams.set('page', String(params?.page || 1))
  searchParams.set('page_size', String(params?.page_size || 20))

  const { data, meta } = await apiGetWithMeta<OnboardingRecord[]>(
    `${API_BASE}/hr/onboarding-records?${searchParams.toString()}`,
    { cache: 'no-store' },
  )
  return {
    items: data ?? [],
    total: meta.total ?? 0,
    page: meta.page ?? (params?.page || 1),
    page_size: meta.page_size ?? (params?.page_size || 20),
  }
}

export async function fetchDepartureRecords(
  params?: DepartureRecordListQuery,
): Promise<PaginatedResponse<DepartureRecord>> {
  const searchParams = new URLSearchParams()
  if (params?.department) searchParams.set('department', params.department)
  if (params?.keyword) searchParams.set('keyword', params.keyword)
  searchParams.set('page', String(params?.page || 1))
  searchParams.set('page_size', String(params?.page_size || 20))

  const { data, meta } = await apiGetWithMeta<DepartureRecord[]>(
    `${API_BASE}/hr/departure-records?${searchParams.toString()}`,
    { cache: 'no-store' },
  )
  return {
    items: data ?? [],
    total: meta.total ?? 0,
    page: meta.page ?? (params?.page || 1),
    page_size: meta.page_size ?? (params?.page_size || 20),
  }
}

// ─── Feishu Sync APIs ───

export async function fetchSyncStatus(): Promise<SyncStatusResponse> {
  return fetchApi<SyncStatusResponse>(`${API_BASE}/hr/employees/sync-status`, { cache: 'no-store' })
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = window.URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  window.URL.revokeObjectURL(url)
}

export type HrJobState = components['schemas']['HrJobState']

/** 轮询 HR 后台任务状态（简历解析/出题/流动分析共用 GET /hr/jobs/{job_id}）。 */
export async function fetchHrJob(jobId: string): Promise<HrJobState> {
  const data = await apiGet<HrJobState | undefined>(`${API_BASE}/hr/jobs/${jobId}`, { cache: 'no-store' })
  if (!data) throw new Error('查询后台任务失败：响应缺少 data')
  return data
}

export async function fetchOnboardingTrainingRecord(
  employeeId: string,
  employeeName: string
): Promise<void> {
  const blob = await fetchBlob(
    `${API_BASE}/hr/employees/${employeeId}/onboarding-training-record`,
    { cache: 'no-store' },
  )
  triggerBlobDownload(blob, `7.3新员工入职培训记录_${employeeName}.docx`)
}

export async function fetchPrejobTrainingPlan(
  employeeId: string,
  employeeName: string
): Promise<void> {
  const blob = await fetchBlob(
    `${API_BASE}/hr/employees/${employeeId}/prejob-training-plan`,
    { cache: 'no-store' },
  )
  triggerBlobDownload(blob, `7.4岗前培训计划_${employeeName}.xlsx`)
}

export async function fetchOnboardingEvaluationByEmployeeId(
  employeeId: string,
  employeeName: string
): Promise<void> {
  const blob = await fetchBlob(
    `${API_BASE}/hr/employees/${employeeId}/onboarding-evaluation`,
    { cache: 'no-store' },
  )
  triggerBlobDownload(blob, `员工上岗评估表_${employeeName}.xlsx`)
}

// ─── TrainingLedger APIs ───

export async function fetchTrainingLedgers(
  params?: TrainingLedgerListQuery,
): Promise<TrainingLedgerListResponse> {
  const searchParams = new URLSearchParams()
  if (params?.employee_number) searchParams.set('employee_number', params.employee_number)
  if (params?.date_from) searchParams.set('date_from', params.date_from)
  if (params?.date_to) searchParams.set('date_to', params.date_to)
  searchParams.set('page', String(params?.page || 1))
  searchParams.set('page_size', String(params?.page_size || 100))

  return fetchApi<TrainingLedgerListResponse>(`${API_BASE}/hr/training-ledgers?${searchParams.toString()}`, { cache: 'no-store' })
}

// ─── TrainingLedgerPage APIs ───

export async function fetchTrainingLedgerPages(): Promise<TrainingLedgerPageListResponse> {
  return fetchApi<TrainingLedgerPageListResponse>(`${API_BASE}/hr/training-ledgers/pages`, { cache: 'no-store' })
}

export async function exportTrainingLedger(employeeNumber: string): Promise<void> {
  const blob = await fetchBlob(
    `${API_BASE}/hr/training-ledgers/export?employee_number=${encodeURIComponent(employeeNumber)}`,
    { cache: 'no-store' },
  )
  triggerBlobDownload(blob, `培训台账_${employeeNumber}.xlsx`)
}

// ─── AnnualTrainingPlan APIs ───

export async function fetchAnnualTrainingPlans(
  params?: AnnualTrainingPlanListQuery,
): Promise<AnnualTrainingPlanListResponse> {
  const searchParams = new URLSearchParams()
  if (params?.year) searchParams.set('year', String(params.year))
  if (params?.department) searchParams.set('department', params.department)
  searchParams.set('page', String(params?.page || 1))
  searchParams.set('page_size', String(params?.page_size || 100))

  return fetchApi<AnnualTrainingPlanListResponse>(`${API_BASE}/hr/annual-training-plans?${searchParams.toString()}`, { cache: 'no-store' })
}

export async function fetchAnnualTrainingPlanById(id: string): Promise<TrainingPlanResponse> {
  return fetchApi<TrainingPlanResponse>(`${API_BASE}/hr/annual-training-plans/${id}`, { cache: 'no-store' })
}

export async function fetchPlanItems(id: string): Promise<AnnualTrainingPlanItemListResponse> {
  return fetchApi<AnnualTrainingPlanItemListResponse>(`${API_BASE}/hr/annual-training-plans/${id}/items`, { cache: 'no-store' })
}

export async function exportAnnualTrainingPlan(planId: string): Promise<void> {
  const blob = await fetchBlob(`${API_BASE}/hr/annual-training-plans/${planId}/export`, { cache: 'no-store' })
  triggerBlobDownload(blob, `年度培训计划_${planId}.xlsx`)
}

// ─── 招聘候选人 ───

export async function fetchCandidates(params?: CandidateListParams): Promise<CandidateListResponse> {
  const searchParams = new URLSearchParams()
  if (params?.position) searchParams.set('position', params.position)
  if (params?.education) searchParams.set('education', params.education)
  if (params?.recommendation_level) searchParams.set('recommendation_level', params.recommendation_level)
  if (params?.sync_status) searchParams.set('sync_status', params.sync_status)
  if (params?.keyword) searchParams.set('keyword', params.keyword)
  searchParams.set('page', String(params?.page || 1))
  searchParams.set('page_size', String(params?.page_size || 20))

  return fetchApi<CandidateListResponse>(`${API_BASE}/hr/candidates?${searchParams.toString()}`, { cache: 'no-store' })
}

export async function fetchCandidateById(id: string): Promise<CandidateResponse> {
  return fetchApi<CandidateResponse>(`${API_BASE}/hr/candidates/${id}`, { cache: 'no-store' })
}

// ─── Training Select Task APIs ───

export async function fetchTrainingSelectTaskResult(token: string): Promise<TrainingSelectTaskResultResponse> {
  return fetchApi<TrainingSelectTaskResultResponse>(`${API_BASE}/hr/training-select-tasks/${token}/result`, { cache: 'no-store' })
}

export async function fetchTrainingSelectTasks(_sessionId?: string): Promise<TrainingSelectTaskListResponse> {
  return fetchApi<TrainingSelectTaskListResponse>(`${API_BASE}/hr/training-select-tasks`, { cache: 'no-store' })
}

// ─── Prejob Template APIs ───

export async function fetchPrejobTemplate(
  department: string,
  factory: PrejobTemplateFactory = 'old',
): Promise<PrejobTemplateResponse> {
  const params = new URLSearchParams({ department, factory })
  return fetchApi<PrejobTemplateResponse>(`${API_BASE}/hr/prejob-training-templates?${params.toString()}`, { cache: 'no-store' })
}

// ─── Additional Training Select Task APIs ───

export async function fetchTrainingSelectTask(token: string): Promise<TrainingSelectTaskResponse> {
  return fetchApi<TrainingSelectTaskResponse>(`${API_BASE}/hr/training-select-tasks/${token}`, { cache: 'no-store' })
}

/** 轮询飞书培训通知批量发送后台任务状态。 */
export async function fetchTrainingNotifyJobClient(
  jobId: string,
): Promise<components['schemas']['TrainingNotifyJobState']> {
  return apiGet<components['schemas']['TrainingNotifyJobState']>(
    `${API_BASE}/hr/training-notifications/jobs/${jobId}`,
    { cache: 'no-store' },
  )
}

export async function fetchTrainingSessionSelectTasks(sessionId: string): Promise<TrainingSessionSelectTaskListResponse> {
  return fetchApi<TrainingSessionSelectTaskListResponse>(`${API_BASE}/hr/training-sessions/${sessionId}/select-tasks`, { cache: 'no-store' })
}

// ─── Training Team & Specialist APIs ───

export async function fetchTrainingTeams(factory?: string): Promise<TrainingTeamListResponse> {
  const sp = new URLSearchParams()
  if (factory) sp.set('factory', factory)
  const qs = sp.toString()
  return fetchApi<TrainingTeamListResponse>(
    `${API_BASE}/hr/training-teams${qs ? `?${qs}` : ''}`,
    { cache: 'no-store' },
  )
}

export async function fetchTrainingSpecialists(_factory?: string): Promise<TrainingSpecialistListResponse> {
  return fetchApi<TrainingSpecialistListResponse>(`${API_BASE}/hr/training-specialists`, { cache: 'no-store' })
}

// ── 员工档案（飞书通讯录只读镜像，ticket #198）──

export async function fetchEmployeeProfiles(
  params?: EmployeeProfileListQuery,
): Promise<EmployeeProfilesPage> {
  const searchParams = new URLSearchParams()
  if (params?.department_id) searchParams.set('department_id', params.department_id)
  if (params?.status) searchParams.set('status', params.status)
  if (params?.keyword) searchParams.set('keyword', params.keyword)
  searchParams.set('page', String(params?.page || 1))
  searchParams.set('page_size', String(params?.page_size || 20))

  const { data, meta } = await apiGetWithMeta<EmployeeProfileListData>(
    `${API_BASE}/hr/people?${searchParams.toString()}`,
    { cache: 'no-store' },
  )
  return {
    items: data.items ?? [],
    last_synced_at: data.last_synced_at ?? null,
    total: meta.total ?? 0,
    page: meta.page ?? 1,
    page_size: meta.page_size ?? 20,
  }
}

export async function fetchEmployeeProfileDetail(identifier: string): Promise<EmployeeProfileDetail> {
  return apiGet<EmployeeProfileDetail>(`${API_BASE}/hr/people/${encodeURIComponent(identifier)}`, {
    cache: 'no-store',
  })
}

export async function fetchEmployeeDepartments(): Promise<OrgDepartmentTreeResponse['data']> {
  return apiGet<OrgDepartmentTreeResponse['data']>(`${API_BASE}/hr/people/departments`, {
    cache: 'no-store',
  })
}

// ── HR 公共目录（#219：全系统唯一的选人 / 选部门数据源）─────────────

/** 公共目录人员项：`id` 是 hr.employee_profiles.id，业务表应存这个 UUID。 */
export type DirectoryPersonItem = components['schemas']['DirectoryPersonItem']

/** 公共目录部门节点：`id` 是 hr.departments.id，任意层级都可选。 */
export type DirectoryDepartmentNode = components['schemas']['DirectoryDepartmentNode']

/** 公共目录人员分页结果：直接取生成契约，禁止手写字段。 */
export type DirectoryPeoplePage = components['schemas']['DirectoryPeopleListData']

/** 公共目录人员查询参数：直接取生成契约，避免手写 query 类型。 */
export type DirectoryPeopleQuery = NonNullable<
  operations['list_directory_people_api_v1_hr_directory_people_get']['parameters']['query']
>

/**
 * 分页获取在任员工（仅 is_current=true）。
 * 关键参数走服务端，用于选择器的防抖搜索与滚动续载。
 */
export async function fetchDirectoryPeople(
  params?: DirectoryPeopleQuery,
): Promise<DirectoryPeoplePage> {
  const searchParams = new URLSearchParams()
  if (params?.keyword) searchParams.set('keyword', params.keyword)
  if (params?.department_id) searchParams.set('department_id', params.department_id)
  searchParams.set('offset', String(params?.offset ?? 0))
  searchParams.set('limit', String(params?.limit ?? 50))

  const data = await apiGet<components['schemas']['DirectoryPeopleListData']>(
    `${API_BASE}/hr/directory/people?${searchParams.toString()}`,
    { cache: 'no-store' },
  )
  return { items: data.items ?? [], total: data.total ?? 0 }
}

/** 获取全量展开的部门树（任意层级可选，节点显示完整层级路径）。 */
export async function fetchDirectoryDepartments(): Promise<DirectoryDepartmentNode[]> {
  const data = await apiGet<components['schemas']['DirectoryDepartmentTreeData']>(
    `${API_BASE}/hr/directory/departments`,
    { cache: 'no-store' },
  )
  return data.items ?? []
}

// ── 离职流程接入平台（浏览器只读 API）──

export type OffboardingFlowListQuery = NonNullable<
  operations['list_offboarding_flows_api_v1_hr_offboarding_flows_get']['parameters']['query']
>
export type OffboardingReconciliationQuery = NonNullable<
  operations['list_offboarding_reconciliation_api_v1_hr_offboarding_reconciliation_get']['parameters']['query']
>

export async function fetchOffboardingFlows(params?: OffboardingFlowListQuery): Promise<{
  items: components['schemas']['OffboardingFlowSummaryResponse'][]
  total: number
  page: number
  page_size: number
}> {
  const qs = new URLSearchParams()
  if (params?.status) qs.set('status', params.status)
  if (params?.keyword) qs.set('keyword', params.keyword)
  if (params?.department_level1) qs.set('department_level1', params.department_level1)
  if (params?.leave_category) qs.set('leave_category', params.leave_category)
  if (params?.only_stuck !== undefined) qs.set('only_stuck', String(params.only_stuck))
  if (params?.include_archived !== undefined) qs.set('include_archived', String(params.include_archived))
  qs.set('page', String(params?.page ?? 1))
  qs.set('page_size', String(params?.page_size ?? 20))

  const res = await apiGetWithMeta<
    components['schemas']['OffboardingFlowSummaryResponse'][],
    { page?: number; page_size?: number; total?: number }
  >(`${API_BASE}/hr/offboarding/flows?${qs.toString()}`, { cache: 'no-store' })
  return {
    items: res.data ?? [],
    total: res.meta?.total ?? 0,
    page: res.meta?.page ?? (params?.page ?? 1),
    page_size: res.meta?.page_size ?? (params?.page_size ?? 20),
  }
}

export async function fetchOffboardingFlowDetail(
  flowId: string,
): Promise<components['schemas']['OffboardingFlowDetailResponse']> {
  return apiGet<components['schemas']['OffboardingFlowDetailResponse']>(
    `${API_BASE}/hr/offboarding/flows/${encodeURIComponent(flowId)}`,
    { cache: 'no-store' },
  )
}

export async function fetchMyOffboardingFlows(params?: { page?: number; page_size?: number }): Promise<{
  items: components['schemas']['OffboardingFlowSummaryResponse'][]
  total: number
}> {
  const qs = new URLSearchParams()
  qs.set('page', String(params?.page ?? 1))
  qs.set('page_size', String(params?.page_size ?? 20))
  const res = await apiGetWithMeta<
    components['schemas']['OffboardingFlowSummaryResponse'][],
    { total?: number }
  >(`${API_BASE}/hr/offboarding/my-flows?${qs.toString()}`, { cache: 'no-store' })
  return { items: res.data ?? [], total: res.meta?.total ?? 0 }
}

export async function fetchMyOffboardingFlowDetail(
  flowId: string,
): Promise<components['schemas']['OffboardingFlowDetailResponse']> {
  return apiGet<components['schemas']['OffboardingFlowDetailResponse']>(
    `${API_BASE}/hr/offboarding/my-flows/${encodeURIComponent(flowId)}`,
    { cache: 'no-store' },
  )
}

export async function fetchOffboardingBoard(params?: {
  department_level1?: string
}): Promise<components['schemas']['OffboardingBoardData']> {
  const qs = new URLSearchParams()
  if (params?.department_level1) qs.set('department_level1', params.department_level1)
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return apiGet<components['schemas']['OffboardingBoardData']>(
    `${API_BASE}/hr/offboarding/board${suffix}`,
    { cache: 'no-store' },
  )
}

export async function fetchOffboardingReconciliation(params?: OffboardingReconciliationQuery): Promise<{
  items: components['schemas']['OffboardingReconciliationItemResponse'][]
  total: number
}> {
  const qs = new URLSearchParams()
  if (params?.status) qs.set('status', params.status)
  if (params?.anomaly_type) qs.set('anomaly_type', params.anomaly_type)
  qs.set('page', String(params?.page ?? 1))
  qs.set('page_size', String(params?.page_size ?? 20))
  const res = await apiGetWithMeta<
    components['schemas']['OffboardingReconciliationItemResponse'][],
    { total?: number }
  >(`${API_BASE}/hr/offboarding/reconciliation?${qs.toString()}`, { cache: 'no-store' })
  return { items: res.data ?? [], total: res.meta?.total ?? 0 }
}

export async function fetchOffboardingTodos(): Promise<components['schemas']['OffboardingTodoGroupData']> {
  return apiGet<components['schemas']['OffboardingTodoGroupData']>(
    `${API_BASE}/hr/offboarding/todos`,
    { cache: 'no-store' },
  )
}

export async function fetchOffboardingFeishuHealth(): Promise<components['schemas']['OffboardingFeishuHealthData']> {
  return apiGet<components['schemas']['OffboardingFeishuHealthData']>(
    `${API_BASE}/hr/offboarding/feishu-health`,
    { cache: 'no-store' },
  )
}

export async function fetchOffboardingJob(jobId: string): Promise<{
  job_id: string
  status: 'running' | 'done' | 'failed'
  result: Record<string, unknown> | null
  error: string | null
}> {
  const data = await fetchHrJob(jobId)
  return {
    job_id: jobId,
    status: data.status,
    result: data.result ?? null,
    error: data.error ?? null,
  }
}

export async function downloadOffboardingCertificate(certId: string, fileName: string): Promise<void> {
  const res = await fetch(`${API_BASE}/hr/offboarding/certificates/${encodeURIComponent(certId)}/download`, {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
  })
  if (!res.ok) {
    throw new Error(`下载离职证明失败（HTTP ${res.status}）`)
  }
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}
