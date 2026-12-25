import type { components, operations } from '@/types/generated/schema'
import type { PaginatedResponse } from '@/types/common'
import { apiGet, apiGetWithMeta, fetchApi } from '../client'

import {
  Employee,
  EmployeeListResponse,
  EmployeeResponse,
  DepartmentListResponse,
  OnboardingRecord,
  DepartureRecord,
  SyncStatusResponse,
  TrainingPlanListResponse,
  TrainingPlanResponse,
  TrainingPlanSopListResponse,
  TrainingPlanSopResponse,
  TrainingRecordListResponse,
  TrainingRecordResponse,
  TrainingAssessmentListResponse,
  TrainingAssessmentResponse,
  TrainingApprovalListResponse,
  TrainingApprovalResponse,
  TrainingLedgerListResponse,
  TrainingLedgerPageListResponse,
  AnnualTrainingPlanListResponse,
  AnnualTrainingPlanItemListResponse,
  SopCatalogListResponse,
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

export async function fetchTrainingPlans(
  params?: {
    keyword?: string
    page?: number
    page_size?: number
  }
): Promise<TrainingPlanListResponse> {
  const searchParams = new URLSearchParams()
  if (params?.keyword) searchParams.set('keyword', params.keyword)
  searchParams.set('page', String(params?.page || 1))
  searchParams.set('page_size', String(params?.page_size || 20))

  return fetchApi<TrainingPlanListResponse>(`${API_BASE}/hr/training-plans?${searchParams.toString()}`, { cache: 'no-store' })
}

export async function fetchTrainingPlanById(id: string): Promise<TrainingPlanResponse> {
  return fetchApi<TrainingPlanResponse>(`${API_BASE}/hr/training-plans/${id}`, { cache: 'no-store' })
}

export async function fetchTrainingPlanSops(
  params?: {
    plan_id?: string
    keyword?: string
    page?: number
    page_size?: number
  }
): Promise<TrainingPlanSopListResponse> {
  const searchParams = new URLSearchParams()
  if (params?.plan_id) searchParams.set('plan_id', params.plan_id)
  if (params?.keyword) searchParams.set('keyword', params.keyword)
  searchParams.set('page', String(params?.page || 1))
  searchParams.set('page_size', String(params?.page_size || 20))

  return fetchApi<TrainingPlanSopListResponse>(`${API_BASE}/hr/training-plan-sops?${searchParams.toString()}`, { cache: 'no-store' })
}

export async function fetchTrainingPlanSopById(id: string): Promise<TrainingPlanSopResponse> {
  return fetchApi<TrainingPlanSopResponse>(`${API_BASE}/hr/training-plan-sops/${id}`, { cache: 'no-store' })
}

export async function fetchTrainingRecords(
  params?: {
    plan_id?: string
    employee_id?: string
    keyword?: string
    page?: number
    page_size?: number
  }
): Promise<TrainingRecordListResponse> {
  const searchParams = new URLSearchParams()
  if (params?.plan_id) searchParams.set('plan_id', params.plan_id)
  if (params?.employee_id) searchParams.set('employee_id', params.employee_id)
  if (params?.keyword) searchParams.set('keyword', params.keyword)
  searchParams.set('page', String(params?.page || 1))
  searchParams.set('page_size', String(params?.page_size || 20))

  return fetchApi<TrainingRecordListResponse>(`${API_BASE}/hr/training-records?${searchParams.toString()}`, { cache: 'no-store' })
}

export async function fetchTrainingRecordById(id: string): Promise<TrainingRecordResponse> {
  return fetchApi<TrainingRecordResponse>(`${API_BASE}/hr/training-records/${id}`, { cache: 'no-store' })
}

export async function fetchTrainingAssessments(
  params?: {
    record_id?: string
    keyword?: string
    page?: number
    page_size?: number
  }
): Promise<TrainingAssessmentListResponse> {
  const searchParams = new URLSearchParams()
  if (params?.record_id) searchParams.set('record_id', params.record_id)
  if (params?.keyword) searchParams.set('keyword', params.keyword)
  searchParams.set('page', String(params?.page || 1))
  searchParams.set('page_size', String(params?.page_size || 20))

  return fetchApi<TrainingAssessmentListResponse>(`${API_BASE}/hr/training-assessments?${searchParams.toString()}`, { cache: 'no-store' })
}

export async function fetchTrainingAssessmentById(id: string): Promise<TrainingAssessmentResponse> {
  return fetchApi<TrainingAssessmentResponse>(`${API_BASE}/hr/training-assessments/${id}`, { cache: 'no-store' })
}

export async function fetchTrainingApprovals(
  params?: {
    record_id?: string
    keyword?: string
    page?: number
    page_size?: number
  }
): Promise<TrainingApprovalListResponse> {
  const searchParams = new URLSearchParams()
  if (params?.record_id) searchParams.set('record_id', params.record_id)
  if (params?.keyword) searchParams.set('keyword', params.keyword)
  searchParams.set('page', String(params?.page || 1))
  searchParams.set('page_size', String(params?.page_size || 20))

  return fetchApi<TrainingApprovalListResponse>(`${API_BASE}/hr/training-approvals?${searchParams.toString()}`, { cache: 'no-store' })
}

export async function fetchTrainingApprovalById(id: string): Promise<TrainingApprovalResponse> {
  return fetchApi<TrainingApprovalResponse>(`${API_BASE}/hr/training-approvals/${id}`, { cache: 'no-store' })
}

export { fetchTrainingPlanSops as fetchTrainingSops }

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
  const res = await fetch(
    `${API_BASE}/hr/employees/${employeeId}/onboarding-training-record`,
    { cache: 'no-store' }
  )
  if (!res.ok) throw new Error('生成培训记录失败')
  const blob = await res.blob()
  const url = window.URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `7.3新员工入职培训记录_${employeeName}.docx`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  window.URL.revokeObjectURL(url)
}

export async function fetchPrejobTrainingPlan(
  employeeId: string,
  employeeName: string
): Promise<void> {
  const res = await fetch(
    `${API_BASE}/hr/employees/${employeeId}/prejob-training-plan`,
    { cache: 'no-store' }
  )
  if (!res.ok) throw new Error('生成岗前培训计划失败')
  const blob = await res.blob()
  const url = window.URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `7.4岗前培训计划_${employeeName}.xlsx`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  window.URL.revokeObjectURL(url)
}

export async function fetchOnboardingEvaluationByEmployeeId(
  employeeId: string,
  employeeName: string
): Promise<void> {
  const res = await fetch(
    `${API_BASE}/hr/employees/${employeeId}/onboarding-evaluation`,
    { cache: 'no-store' }
  )
  if (!res.ok) throw new Error('生成员工上岗评估表失败')
  const blob = await res.blob()
  const url = window.URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `员工上岗评估表_${employeeName}.xlsx`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  window.URL.revokeObjectURL(url)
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
  const res = await fetch(
    `${API_BASE}/hr/training-ledgers/export?employee_number=${encodeURIComponent(employeeNumber)}`,
    { cache: 'no-store' }
  )
  if (!res.ok) throw new Error('导出培训台账失败')
  const blob = await res.blob()
  const url = window.URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  const disposition = res.headers.get('content-disposition')
  const filenameMatch = disposition?.match(/filename\*=utf-8''(.+)/)
  a.download = filenameMatch ? decodeURIComponent(filenameMatch[1]) : '培训台账.xlsx'
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  window.URL.revokeObjectURL(url)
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
  const res = await fetch(`${API_BASE}/hr/annual-training-plans/${planId}/export`, { cache: 'no-store' })
  if (!res.ok) throw new Error('导出失败')
  const blob = await res.blob()
  const url = window.URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  const contentDisposition = res.headers.get('content-disposition')
  const rawName =
    contentDisposition?.match(/filename\*=utf-8''(.+)/i)?.[1] ||
    contentDisposition?.match(/filename="(.+)"/)?.[1]
  a.download = rawName ? decodeURIComponent(rawName) : '年度培训计划.xlsx'
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  window.URL.revokeObjectURL(url)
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

// ─── SOP Catalog APIs ───

export async function fetchSopCatalog(params?: {
  department?: string; category?: string; keyword?: string; page?: number; page_size?: number
}): Promise<SopCatalogListResponse> {
  const sp = new URLSearchParams()
  if (params?.department) sp.set('department', params.department)
  if (params?.category) sp.set('category', params.category)
  if (params?.keyword) sp.set('keyword', params.keyword)
  sp.set('page', String(params?.page || 1))
  sp.set('page_size', String(params?.page_size || 50))
  return fetchApi<SopCatalogListResponse>(`${API_BASE}/hr/sop-catalog?${sp.toString()}`, { cache: 'no-store' })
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
