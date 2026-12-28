import { http, HttpResponse, type HttpHandler } from 'msw'
import type { components } from '@/types/generated/schema'
import { mockTypedGet, type RequestRecorder } from '../../utils/typed-msw'

export type OrgDepartmentNodeSchema = components['schemas']['OrgDepartmentNode']
export type OrgSyncStatusDataSchema = components['schemas']['OrgSyncStatusData']
export type EmployeeProfileListItemSchema = components['schemas']['EmployeeProfileListItem']
export type EmployeeProfileDetailSchema = components['schemas']['EmployeeProfileDetail']
export type OnboardingRecordSchema = components['schemas']['OnboardingRecordResponse']
export type DepartureRecordSchema = components['schemas']['DepartureRecordResponse']
export type CandidateSchema = components['schemas']['app__modules__hr__schemas__CandidateResponse']
export type DepartmentSchema = components['schemas']['app__modules__hr__schemas__DepartmentResponse']
export type EmployeeSchema = components['schemas']['EmployeeResponse']
export type SyncStatusSchema = components['schemas']['SyncStatusResponse']
export type AnnualTrainingPlanSchema = components['schemas']['AnnualTrainingPlanResponse']
export type AnnualTrainingPlanItemSchema = components['schemas']['AnnualTrainingPlanItemResponse']
export type TrainingLedgerSchema = components['schemas']['TrainingLedgerResponse']
export type TrainingLedgerPageSchema = components['schemas']['TrainingLedgerPageResponse']
export type TrainingSessionSchema = components['schemas']['TrainingSessionResponse']
export type TrainingSessionSelectTaskSchema = components['schemas']['TrainingSessionSelectTask']
export type TrainingSelectTaskSchema = components['schemas']['TrainingSelectTask']
export type TrainingSelectTaskListItemSchema = components['schemas']['TrainingSelectTaskListItem']
export type TrainingSpecialistSchema = components['schemas']['TrainingSpecialistResponse']
export type TrainingTeamSchema = components['schemas']['TrainingTeamResponse']
export type HrSystemSettingsDataSchema = components['schemas']['HrSystemSettingsData']
export type DirectoryDepartmentNodeSchema = components['schemas']['DirectoryDepartmentNode']
export type DirectoryPersonItemSchema = components['schemas']['DirectoryPersonItem']
export type PrejobTemplateSchema = components['schemas']['PrejobTemplateResponse']
export type HrApiResponseSchema = components['schemas']['ApiResponse']
export type HrPaginationMetaSchema = components['schemas']['PaginationMeta']

/** 前端历史培训页面（尚未接入后端 OpenAPI 契约）的最小响应结构。 */
export interface LegacySopCatalogItem {
  id: string
  sop_number: string
  file_name: string
  category: string
  department: string
  version?: string
}

export interface LegacyTrainerItem {
  id: string
  name: string
  department: string
  trainable_departments: string[]
  qualification_scope: string
  admin: string
  is_level1: boolean
}

export interface LegacyPendingEvaluationItem {
  id: string
  content: string
  method: string
  audience: string
  remarks: string
  expected_count: number
  department: string
}

export function buildOrgDepartmentNode(
  overrides?: Partial<OrgDepartmentNodeSchema>,
): OrgDepartmentNodeSchema {
  return {
    id: 'dept-qa',
    name: '质量保证部',
    level: 1,
    parent_id: 'dept-root',
    parent_name: '丽珠合成制药',
    leader_display: '周总监',
    leader_names: ['周总监'],
    leader_avatars: [''],
    recursive_members_count: 42,
    direct_members_count: 15,
    recursive_departments_count: 2,
    direct_departments_count: 2,
    enabled_status: true,
    order_weight: '10',
    data_source: '飞书同步',
    department_path: [
      { id: 'dept-root', name: '丽珠合成制药' },
      { id: 'dept-qa', name: '质量保证部' },
    ],
    children: [],
    ...overrides,
  }
}

export function buildOrgSyncStatus(
  overrides?: Partial<OrgSyncStatusDataSchema>,
): OrgSyncStatusDataSchema {
  return {
    status: 'success',
    last_synced_at: '2026-12-20T08:30:00Z',
    department_count: 8,
    people_count: 120,
    error_message: null,
    ...overrides,
  }
}

export function buildEmployeeProfileListItem(
  overrides?: Partial<EmployeeProfileListItemSchema>,
): EmployeeProfileListItemSchema {
  return {
    id: 'person-101',
    open_id: 'ou_person_101',
    name: '林质检',
    is_current: true,
    avatar_url: '',
    department_level1_name: '质量保证部',
    department_level2_name: 'QC实验室',
    job_title_name: '质量工程师',
    staff_status: 1,
    staff_status_label: '在职',
    is_resigned: false,
    ...overrides,
  }
}

export function buildEmployeeProfileDetail(
  overrides?: Partial<EmployeeProfileDetailSchema>,
): EmployeeProfileDetailSchema {
  return {
    id: 'person-101',
    open_id: 'ou_person_101',
    name: '林质检',
    is_current: true,
    mobile: '13800138001',
    email: 'linzj@example.com',
    enterprise_email: 'linzj@livzon.example.com',
    email_aliases: [],
    gender_label: '女',
    age: 31,
    education: '本科',
    description: '负责原料药质量放行审核',
    avatar_72: '',
    avatar_240: '',
    avatar_640: '',
    avatar_origin: '',
    avatar_url: '',
    background_image: '',
    geo_name: '福建福州',
    active_status_label: '已激活',
    is_resigned: false,
    resign_time: '',
    is_admin: false,
    is_primary_admin: false,
    data_source_label: '飞书通讯录',
    employee_no: 'E202601',
    department_ids: ['dept-qa'],
    department_names: ['质量保证部'],
    department_path: [{ id: 'dept-qa', name: '质量保证部' }],
    job_title_id: 'jt-1',
    job_title_name: '质量工程师',
    hire_date: '2023-06-01',
    employment_type: 1,
    staff_status: 1,
    staff_status_label: '在职',
    work_country_or_region: '中国大陆',
    work_place_id: 'wp-1',
    work_place_name: '福兴厂区',
    work_station: 'A-302',
    extension_number: '8302',
    dotted_line_leader_ids: [],
    positions: [{ id: 'pos-1', name: '质量工程师' }],
    job_level_id: 'jl-2',
    job_level_name: 'P6',
    job_family_id: 'jf-qa',
    job_family_name: '质量序列',
    resign_date: null,
    resign_type: '',
    resign_reason: '',
    resign_remark: '',
    department_level1_name: '质量保证部',
    department_level2_name: 'QC实验室',
    last_synced_at: '2026-12-20T08:30:00Z',
    ...overrides,
  }
}

export function buildOnboardingRecord(
  overrides?: Partial<OnboardingRecordSchema>,
): OnboardingRecordSchema {
  return {
    id: 'onb-101',
    serial_no: 'RZ-2026-001',
    department_level1: '质量保证部',
    department_level2: 'QA组',
    name: '赵入职',
    position: '质量合规专员',
    position_level: '工程师级',
    personnel_identity: '社招',
    hire_date: '2026-12-01',
    join_category: '正式入职',
    education: '硕士',
    gender: '男',
    age: 28,
    mobile: '13900139001',
    group_classification: '专业技术',
    ...overrides,
  }
}

export function buildDepartureRecord(
  overrides?: Partial<DepartureRecordSchema>,
): DepartureRecordSchema {
  return {
    id: 'dep-101',
    person_id: 'person-201',
    department_level1: '生产部',
    department_level2: '合成一车间',
    name: '孙离职',
    gender: '男',
    position: '工艺操作员',
    position_level: '普通员工',
    personnel_identity: '正式员工',
    hire_date: '2022-03-10',
    leave_date: '2026-12-15',
    leave_category: '主动离职',
    leave_reason: '个人发展',
    education: '大专',
    age: 29,
    tenure_years: 4.8,
    group_classification: '生产操作',
    ...overrides,
  }
}

export function buildCandidate(overrides?: Partial<CandidateSchema>): CandidateSchema {
  return {
    id: 'cand-101',
    name: '周候选',
    position: '合成工艺工程师',
    gender: '女',
    school: '福州大学',
    education: '硕士',
    major: '制药工程',
    match_report: '专业背景高度匹配原料药合成工艺岗位要求。',
    recommendation_level: '强烈推荐',
    feishu_sync_status: 'synced',
    created_at: '2026-12-10T10:00:00Z',
    updated_at: '2026-12-11T10:00:00Z',
    ...overrides,
  }
}

export function buildDepartment(overrides?: Partial<DepartmentSchema>): DepartmentSchema {
  return {
    id: 'hr-dept-1',
    name: '质量保证部',
    code: 'QA',
    description: '负责全厂质量保证与放行',
    ...overrides,
  }
}

export function buildEmployee(overrides?: Partial<EmployeeSchema>): EmployeeSchema {
  return {
    id: 'emp-101',
    employee_number: 'E001',
    name: '张工',
    department: '质量保证部',
    position: '高级质量工程师',
    hire_date: '2021-05-01',
    status: '在职',
    ...overrides,
  }
}

export function buildSyncStatus(overrides?: Partial<SyncStatusSchema>): SyncStatusSchema {
  return {
    local_total: 120,
    feishu_total: 120,
    synced_count: 120,
    unsynced_count: 0,
    conflict_count: 0,
    pending_count: 0,
    failed_count: 0,
    last_sync_at: '2026-12-20T08:00:00Z',
    ...overrides,
  }
}

export function buildAnnualTrainingPlan(
  overrides?: Partial<AnnualTrainingPlanSchema>,
): AnnualTrainingPlanSchema {
  return {
    id: 'plan-101',
    year: 2026,
    department: '质量保证部',
    status: '生效中',
    created_at: '2026-01-10T08:00:00Z',
    updated_at: '2026-01-15T08:00:00Z',
    ...overrides,
  }
}

export function buildAnnualTrainingPlanItem(
  overrides?: Partial<AnnualTrainingPlanItemSchema>,
): AnnualTrainingPlanItemSchema {
  return {
    id: 'plan-item-101',
    plan_id: 'plan-101',
    month: '3月',
    trainee_count: 25,
    duration_hours: 2,
    content_and_textbook: 'GMP 偏差管理实务',
    target_audience: 'QA 全员',
    position_and_count: 'QA专员 25人',
    training_method: '面授',
    training_hours: 2,
    confirmer: '周总监',
    confirm_date: '2026-03-20',
    remarks: '考核方式:笔试',
    tracking_status: '已评估',
    sort_order: 1,
    ...overrides,
  }
}

export function buildTrainingLedger(
  overrides?: Partial<TrainingLedgerSchema>,
): TrainingLedgerSchema {
  return {
    id: 'ledger-101',
    employee_number: 'E001',
    training_date: '2026-11-18',
    training_subject: '药品生产质量管理规范培训',
    training_method: '面授',
    duration_hours: 2,
    location: '行政楼三楼会议室',
    trainer: '周总监',
    assessment_result: '合格',
    source_type: 'manual',
    ledger_type: 'event',
    remarks: '笔试 95 分',
    ...overrides,
  }
}

export function buildTrainingLedgerPage(
  overrides?: Partial<TrainingLedgerPageSchema>,
): TrainingLedgerPageSchema {
  return {
    id: 'ledger-page-101',
    employee_number: 'E001',
    employee_name: '张工',
    ledger_type: 'event',
    created_at: '2026-01-10T08:00:00Z',
    updated_at: '2026-01-10T08:00:00Z',
    ...overrides,
  }
}

export function buildTrainingSessionSelectTask(
  overrides?: Partial<TrainingSessionSelectTaskSchema>,
): TrainingSessionSelectTaskSchema {
  return {
    department: '生产车间',
    token: 'tok-session-1',
    status: 'submitted',
    employee_names: ['甲员工', '乙员工', '丙员工'],
    employee_numbers: ['E101', 'E102', 'E103'],
    specialist_found: true,
    specialist_name: '陈专员',
    ...overrides,
  }
}

export function buildTrainingSession(
  overrides?: Partial<TrainingSessionSchema>,
): TrainingSessionSchema {
  return {
    id: 'session-101',
    factory: 'old',
    department: '质量保证部',
    training_date: '2026-12-18',
    subject: 'GMP 年度复训',
    training_time_start: '09:00',
    training_time_end: '11:00',
    location: '培训中心201',
    trainer: '周总监',
    training_method: '面授',
    content: '2026 版 GMP 法规修订要点',
    trainee_departments: ['生产车间'],
    employee_names: ['甲员工', '乙员工', '丙员工'],
    employee_numbers: ['E101', 'E102', 'E103'],
    status: 'selecting',
    select_tasks: [buildTrainingSessionSelectTask()],
    ...overrides,
  }
}

export function buildTrainingSelectTask(
  overrides?: Partial<TrainingSelectTaskSchema>,
): TrainingSelectTaskSchema {
  return {
    department: '质量保证部',
    training_date: '2026-12-22',
    subject: '清洁验证操作培训',
    location: '一号报告厅',
    trainer: '吴讲师',
    training_method: '面授',
    factory: 'old',
    employee_numbers: ['E001', 'E002'],
    employee_names: ['张工', '李工'],
    ...overrides,
  }
}

export function buildTrainingSelectTaskListItem(
  overrides?: Partial<TrainingSelectTaskListItemSchema>,
): TrainingSelectTaskListItemSchema {
  return {
    token: 'tok-select-101',
    department: '质量保证部',
    training_date: '2026-12-22',
    subject: '清洁验证操作培训',
    factory: 'old',
    location: '一号报告厅',
    trainer: '吴讲师',
    training_method: '面授',
    has_result: true,
    selected_count: 4,
    created_at: '2026-12-18T09:00:00Z',
    ...overrides,
  }
}

export function buildTrainingSpecialist(
  overrides?: Partial<TrainingSpecialistSchema>,
): TrainingSpecialistSchema {
  return {
    id: 'spec-101',
    department: '生产一部',
    employee_number: 'E0088',
    employee_name: '陈专员',
    factory: 'old',
    feishu_open_id: 'ou_spec_0088',
    ...overrides,
  }
}

export function buildTrainingTeam(
  overrides?: Partial<TrainingTeamSchema>,
): TrainingTeamSchema {
  return {
    id: 'team-101',
    name: '提取车间A班',
    factory: 'old',
    department: '生产一部',
    specialist_employee_number: 'E0088',
    specialist_name: '陈专员',
    employee_names: ['王班长', '赵操作'],
    employee_numbers: ['E0101', 'E0102'],
    ...overrides,
  }
}

export function buildHrSystemSettings(
  overrides?: Partial<HrSystemSettingsDataSchema>,
): HrSystemSettingsDataSchema {
  return {
    FEISHU__HR__CREDENTIALS__APP_ID: 'cli_hr_test_001',
    FEISHU__HR__CREDENTIALS__APP_SECRET: 'sec_****hr1',
    FEISHU__TRAINING__CREDENTIALS__APP_ID: 'cli_trn_test_003',
    FEISHU__TRAINING__CREDENTIALS__APP_SECRET: 'sec_****trn',
    ...overrides,
  }
}

export function buildDirectoryDepartmentNode(
  overrides?: Partial<DirectoryDepartmentNodeSchema>,
): DirectoryDepartmentNodeSchema {
  return {
    id: 'dept-qa',
    code: 'QA',
    name: '质量保证部',
    parent_id: null,
    level: 1,
    path_names: ['质量保证部'],
    order: 1,
    children: [],
    ...overrides,
  }
}

export function buildDirectoryPersonItem(
  overrides?: Partial<DirectoryPersonItemSchema>,
): DirectoryPersonItemSchema {
  return {
    id: 'person-101',
    name: '林质检',
    employee_no: 'E202601',
    job_title_name: '质量工程师',
    department_names: ['质量保证部'],
    department_path: [{ id: 'dept-qa', name: '质量保证部' }],
    avatar_url: '',
    ...overrides,
  }
}

export function buildSopCatalogItem(
  overrides?: Partial<LegacySopCatalogItem>,
): LegacySopCatalogItem {
  return {
    id: 'sop-101',
    sop_number: 'SOP-QA-001',
    file_name: '洁净区环境监测标准操作规程',
    category: '质量管理',
    department: '质量保证部',
    version: 'V3.0',
    ...overrides,
  }
}

export function buildTrainerItem(overrides?: Partial<LegacyTrainerItem>): LegacyTrainerItem {
  return {
    id: 'trainer-101',
    name: '刘内训',
    department: '质量保证部',
    trainable_departments: ['质量保证部', '生产一部'],
    qualification_scope: 'GMP 法规、偏差与变更管理',
    admin: '陈专员',
    is_level1: true,
    ...overrides,
  }
}

export function buildPendingEvaluationItem(
  overrides?: Partial<LegacyPendingEvaluationItem>,
): LegacyPendingEvaluationItem {
  return {
    id: 'eval-pending-101',
    content: '无菌工艺验证实操培训',
    method: '面授',
    audience: '张工、李工',
    remarks: '考核方式:笔试',
    expected_count: 16,
    department: '质量保证部',
    ...overrides,
  }
}

export interface HrHandlerOptions {
  orgDepartments?: OrgDepartmentNodeSchema[]
  orgSyncStatus?: OrgSyncStatusDataSchema
  peopleDepartments?: OrgDepartmentNodeSchema[]
  employeeProfiles?: EmployeeProfileListItemSchema[]
  employeeProfilesTotal?: number
  employeeProfilesLastSyncedAt?: string | null
  employeeProfileDetail?: EmployeeProfileDetailSchema
  onboardingRecords?: OnboardingRecordSchema[]
  onboardingTotal?: number
  departureRecords?: DepartureRecordSchema[]
  departureTotal?: number
  candidates?: CandidateSchema[]
  candidatesTotal?: number
  candidateDetail?: CandidateSchema
  departments?: DepartmentSchema[]
  employees?: EmployeeSchema[]
  employeeDetail?: EmployeeSchema
  syncStatus?: SyncStatusSchema
  annualPlans?: AnnualTrainingPlanSchema[]
  annualPlanDetail?: AnnualTrainingPlanSchema
  annualPlanItems?: AnnualTrainingPlanItemSchema[]
  trainingLedgers?: TrainingLedgerSchema[]
  trainingLedgerPages?: TrainingLedgerPageSchema[]
  trainingSessions?: TrainingSessionSchema[]
  trainingSessionsTotal?: number
  trainingSessionSelectTasks?: TrainingSessionSelectTaskSchema[]
  trainingSelectTasks?: TrainingSelectTaskListItemSchema[]
  trainingSelectTaskDetail?: TrainingSelectTaskSchema
  trainingSpecialists?: TrainingSpecialistSchema[]
  trainingTeams?: TrainingTeamSchema[]
  systemSettings?: HrSystemSettingsDataSchema
  directoryDepartments?: DirectoryDepartmentNodeSchema[]
  directoryPeople?: DirectoryPersonItemSchema[]
  directoryPeopleTotal?: number
  sopDepartments?: string[]
  sopCategories?: string[]
  sopCatalog?: LegacySopCatalogItem[]
  sopCatalogTotal?: number
  trainers?: LegacyTrainerItem[]
  trainersTotal?: number
  pendingEvaluations?: LegacyPendingEvaluationItem[]
}

function recordLegacyRequest(recorder: RequestRecorder | undefined, request: Request): URL {
  const url = new URL(request.url)
  recorder?.requests.push({
    method: request.method,
    pathname: url.pathname,
    searchParams: url.searchParams,
  })
  return url
}

export function createHrHandlers(
  recorder?: RequestRecorder,
  options: HrHandlerOptions = {},
): HttpHandler[] {
  const orgDepartments = options.orgDepartments ?? [buildOrgDepartmentNode()]
  const orgSyncStatus = options.orgSyncStatus ?? buildOrgSyncStatus()
  const peopleDepartments = options.peopleDepartments ?? orgDepartments
  const employeeProfiles = options.employeeProfiles ?? [buildEmployeeProfileListItem()]
  const employeeProfilesTotal = options.employeeProfilesTotal ?? employeeProfiles.length
  const employeeProfilesLastSyncedAt =
    options.employeeProfilesLastSyncedAt !== undefined
      ? options.employeeProfilesLastSyncedAt
      : '2026-12-20T08:30:00Z'
  const employeeProfileDetail = options.employeeProfileDetail ?? buildEmployeeProfileDetail()
  const onboardingRecords = options.onboardingRecords ?? [buildOnboardingRecord()]
  const onboardingTotal = options.onboardingTotal ?? onboardingRecords.length
  const departureRecords = options.departureRecords ?? [buildDepartureRecord()]
  const departureTotal = options.departureTotal ?? departureRecords.length
  const candidates = options.candidates ?? [buildCandidate()]
  const candidatesTotal = options.candidatesTotal ?? candidates.length
  const candidateDetail = options.candidateDetail ?? candidates[0] ?? buildCandidate()
  const departments = options.departments ?? [buildDepartment()]
  const employees = options.employees ?? [buildEmployee()]
  const employeeDetail = options.employeeDetail ?? employees[0] ?? buildEmployee()
  const syncStatus = options.syncStatus ?? buildSyncStatus()
  const annualPlans = options.annualPlans ?? [buildAnnualTrainingPlan()]
  const annualPlanDetail = options.annualPlanDetail ?? annualPlans[0] ?? buildAnnualTrainingPlan()
  const annualPlanItems = options.annualPlanItems ?? [buildAnnualTrainingPlanItem()]
  const trainingLedgers = options.trainingLedgers ?? [buildTrainingLedger()]
  const trainingLedgerPages = options.trainingLedgerPages ?? [buildTrainingLedgerPage()]
  const trainingSessions = options.trainingSessions ?? [buildTrainingSession()]
  const trainingSessionsTotal = options.trainingSessionsTotal ?? trainingSessions.length
  const trainingSessionSelectTasks = options.trainingSessionSelectTasks ?? [
    buildTrainingSessionSelectTask(),
  ]
  const trainingSelectTasks = options.trainingSelectTasks ?? [buildTrainingSelectTaskListItem()]
  const trainingSelectTaskDetail = options.trainingSelectTaskDetail ?? buildTrainingSelectTask()
  const trainingSpecialists = options.trainingSpecialists ?? [buildTrainingSpecialist()]
  const trainingTeams = options.trainingTeams ?? [buildTrainingTeam()]
  const systemSettings = options.systemSettings ?? buildHrSystemSettings()
  const directoryDepartments = options.directoryDepartments ?? [buildDirectoryDepartmentNode()]
  const directoryPeople = options.directoryPeople ?? [buildDirectoryPersonItem()]
  const directoryPeopleTotal = options.directoryPeopleTotal ?? directoryPeople.length

  const sopDepartments = options.sopDepartments ?? ['质量保证部', '生产一部']
  const sopCategories = options.sopCategories ?? ['质量管理', '安全生产']
  const sopCatalog = options.sopCatalog ?? [buildSopCatalogItem()]
  const sopCatalogTotal = options.sopCatalogTotal ?? sopCatalog.length
  const trainers = options.trainers ?? [buildTrainerItem()]
  const trainersTotal = options.trainersTotal ?? trainers.length
  const pendingEvaluations = options.pendingEvaluations ?? [buildPendingEvaluationItem()]

  return [
    // ── 组织架构 & 同步状态 ──
    mockTypedGet(
      '/api/v1/hr/org/departments',
      () => ({
        code: 200,
        message: 'success',
        data: { items: orgDepartments },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/hr/org/sync-status',
      () => ({
        code: 200,
        message: 'success',
        data: orgSyncStatus,
      }),
      recorder,
    ),

    // ── 员工档案（飞书通讯录只读镜像）── 静态路由必须位于参数路由之前
    mockTypedGet(
      '/api/v1/hr/people/departments',
      () => ({
        code: 200,
        message: 'success',
        data: { items: peopleDepartments },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/hr/people',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: {
          items: employeeProfiles,
          last_synced_at: employeeProfilesLastSyncedAt,
        },
        meta: {
          page: Number(url.searchParams.get('page') ?? 1),
          page_size: Number(url.searchParams.get('page_size') ?? 20),
          total: employeeProfilesTotal,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/hr/people/{person_id}',
      () => ({
        code: 200,
        message: 'success',
        data: employeeProfileDetail,
      }),
      recorder,
    ),

    // ── 公共目录 ──
    mockTypedGet(
      '/api/v1/hr/directory/departments',
      () => ({
        code: 200,
        message: 'success',
        data: { items: directoryDepartments },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/hr/directory/people',
      () => ({
        code: 200,
        message: 'success',
        data: { items: directoryPeople, total: directoryPeopleTotal },
      }),
      recorder,
    ),

    // ── 入职 / 离职台账 ──
    mockTypedGet(
      '/api/v1/hr/onboarding-records',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: onboardingRecords,
        meta: {
          page: Number(url.searchParams.get('page') ?? 1),
          page_size: Number(url.searchParams.get('page_size') ?? 20),
          total: onboardingTotal,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/hr/departure-records',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: departureRecords,
        meta: {
          page: Number(url.searchParams.get('page') ?? 1),
          page_size: Number(url.searchParams.get('page_size') ?? 20),
          total: departureTotal,
        },
      }),
      recorder,
    ),

    // ── 招聘候选人 ──
    mockTypedGet(
      '/api/v1/hr/candidates/sync-status',
      () => ({
        code: 200,
        message: 'success',
        data: syncStatus,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/hr/candidates',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: candidates,
        meta: {
          page: Number(url.searchParams.get('page') ?? 1),
          page_size: Number(url.searchParams.get('page_size') ?? 20),
          total: candidatesTotal,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/hr/candidates/{candidate_id}',
      () => ({
        code: 200,
        message: 'success',
        data: candidateDetail,
      }),
      recorder,
    ),

    // ── 传统部门 / 员工表 ── 静态路由位于参数路由之前
    mockTypedGet(
      '/api/v1/hr/departments',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: departments,
        meta: {
          page: Number(url.searchParams.get('page') ?? 1),
          page_size: Number(url.searchParams.get('page_size') ?? 100),
          total: departments.length,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/hr/employees/sync-status',
      () => ({
        code: 200,
        message: 'success',
        data: syncStatus,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/hr/employees/by-number/{employee_number}',
      () => ({
        code: 200,
        message: 'success',
        data: employeeDetail,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/hr/employees',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: employees,
        meta: {
          page: Number(url.searchParams.get('page') ?? 1),
          page_size: Number(url.searchParams.get('page_size') ?? 20),
          total: employees.length,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/hr/employees/{employee_id}',
      () => ({
        code: 200,
        message: 'success',
        data: employeeDetail,
      }),
      recorder,
    ),

    // ── 年度培训计划 ──
    mockTypedGet(
      '/api/v1/hr/annual-training-plans/{plan_id}/items',
      () => ({
        code: 200,
        message: 'success',
        data: annualPlanItems,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/hr/annual-training-plans/{plan_id}',
      () => ({
        code: 200,
        message: 'success',
        data: annualPlanDetail,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/hr/annual-training-plans',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: annualPlans,
        meta: {
          page: Number(url.searchParams.get('page') ?? 1),
          page_size: Number(url.searchParams.get('page_size') ?? 100),
          total: annualPlans.length,
        },
      }),
      recorder,
    ),

    // ── 培训台账 ──
    mockTypedGet(
      '/api/v1/hr/training-ledgers/pages',
      () => ({
        code: 200,
        message: 'success',
        data: trainingLedgerPages,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/hr/training-ledgers',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: trainingLedgers,
        meta: {
          page: Number(url.searchParams.get('page') ?? 1),
          page_size: Number(url.searchParams.get('page_size') ?? 100),
          total: trainingLedgers.length,
        },
      }),
      recorder,
    ),

    // ── 培训列表 & 选人任务 ──
    mockTypedGet(
      '/api/v1/hr/training-sessions/{session_id}/select-tasks',
      () => ({
        code: 200,
        message: 'success',
        data: trainingSessionSelectTasks,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/hr/training-sessions',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: trainingSessions,
        meta: {
          page: Number(url.searchParams.get('page') ?? 1),
          page_size: Number(url.searchParams.get('page_size') ?? 20),
          total: trainingSessionsTotal,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/hr/training-select-tasks/{token}/result',
      () => ({
        code: 200,
        message: 'success',
        data: trainingSelectTaskDetail,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/hr/training-select-tasks/{token}',
      () => ({
        code: 200,
        message: 'success',
        data: trainingSelectTaskDetail,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/hr/training-select-tasks',
      () => ({
        code: 200,
        message: 'success',
        data: trainingSelectTasks,
      }),
      recorder,
    ),

    // ── 培训专员 & 班组 & 系统设置 ──
    mockTypedGet(
      '/api/v1/hr/training-specialists',
      () => ({
        code: 200,
        message: 'success',
        data: trainingSpecialists,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/hr/training-teams',
      () => ({
        code: 200,
        message: 'success',
        data: trainingTeams,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/hr/system-settings',
      () => ({
        code: 200,
        message: 'success',
        data: systemSettings,
      }),
      recorder,
    ),

    // ── 历史前端培训接口（后端尚无对应路由与 OpenAPI 路径，信封基于生成的 ApiResponse / PaginationMeta 类型化）──
    http.get('*/api/v1/hr/sop-catalog/departments', ({ request }) => {
      recordLegacyRequest(recorder, request)
      const body: HrApiResponseSchema = { code: 200, message: 'success', data: sopDepartments }
      return HttpResponse.json(body, {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      })
    }),
    http.get('*/api/v1/hr/sop-catalog/categories', ({ request }) => {
      recordLegacyRequest(recorder, request)
      const body: HrApiResponseSchema = { code: 200, message: 'success', data: sopCategories }
      return HttpResponse.json(body, {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      })
    }),
    http.get('*/api/v1/hr/sop-catalog', ({ request }) => {
      const url = recordLegacyRequest(recorder, request)
      const page = Number(url.searchParams.get('page') ?? 1)
      const pageSize = Number(url.searchParams.get('page_size') ?? 50)
      const meta: HrPaginationMetaSchema = { page, page_size: pageSize, total: sopCatalogTotal }
      const body: HrApiResponseSchema = {
        code: 200,
        message: 'success',
        data: sopCatalog,
        meta,
      }
      return HttpResponse.json(body, {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      })
    }),
    http.get('*/api/v1/hr/trainers', ({ request }) => {
      const url = recordLegacyRequest(recorder, request)
      const page = Number(url.searchParams.get('page') ?? 1)
      const pageSize = Number(url.searchParams.get('page_size') ?? 50)
      const meta: HrPaginationMetaSchema = { page, page_size: pageSize, total: trainersTotal }
      const body: HrApiResponseSchema = {
        code: 200,
        message: 'success',
        data: trainers,
        meta,
      }
      return HttpResponse.json(body, {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      })
    }),
    http.get('*/api/v1/hr/training-evaluations/pending', ({ request }) => {
      recordLegacyRequest(recorder, request)
      const body: HrApiResponseSchema = { code: 200, message: 'success', data: pendingEvaluations }
      return HttpResponse.json(body, {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      })
    }),
  ]
}

export function mockHrLegacyHttpError(
  pathname:
    | '/api/v1/hr/sop-catalog'
    | '/api/v1/hr/sop-catalog/departments'
    | '/api/v1/hr/sop-catalog/categories'
    | '/api/v1/hr/trainers'
    | '/api/v1/hr/training-evaluations/pending',
  status: number,
  recorder?: RequestRecorder,
): HttpHandler {
  return http.get(`*${pathname}`, ({ request }) => {
    recordLegacyRequest(recorder, request)
    return HttpResponse.json(
      { code: status, message: '人事培训服务暂不可用', detail: '人事培训服务暂不可用' },
      { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } },
    )
  })
}
