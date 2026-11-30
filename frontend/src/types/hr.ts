import type { components } from '@/types/generated/schema'

export type Employee = components['schemas']['EmployeeResponse']

export type EmployeeCreateInput = components['schemas']['EmployeeCreate']

export type EmployeeUpdateInput = components['schemas']['EmployeeUpdate']

export type EmployeeListResponse = components['schemas']['DataResponse_list_EmployeeResponse__']

export type EmployeeResponse = components['schemas']['DataResponse_EmployeeResponse_']

export interface SyncStatusResponse {
  code: number
  message: string
  data: {
    local_total: number
    feishu_total: number
    synced_count: number
    unsynced_count: number
    conflict_count: number
    pending_count?: number
    failed_count?: number
    last_sync_at: string | null
  }
}

export interface Department {
  id: string
  name: string
  code: string
  description?: string
  created_at?: string
  updated_at?: string
}



export interface DepartmentListResponse {
  code: number
  message: string
  data: Department[]
  meta?: {
    page: number
    page_size: number
    total: number
  }
}

// ── 部门管理（飞书组织架构只读镜像，ticket #197）──
export type OrgDepartmentNode = components['schemas']['OrgDepartmentNode']
export type OrgSyncStatusData = components['schemas']['OrgSyncStatusData']
export type OrgDepartmentTreeResponse = components['schemas']['OrgDepartmentTreeApiResponse']
export type OrgSyncStatusResponse = components['schemas']['OrgSyncStatusApiResponse']
export type OrgSyncTriggerResponse = components['schemas']['OrgSyncTriggerApiResponse']

// ── 员工档案（飞书通讯录只读镜像，ticket #198）──
export type EmployeeProfileListItem = components['schemas']['EmployeeProfileListItem']
export type EmployeeProfileDetail = components['schemas']['EmployeeProfileDetail']
export type EmployeeProfileListData = components['schemas']['EmployeeProfileListData']

export type EmployeeProfilesPage = EmployeeProfileListData & {
  total: number
  page: number
  page_size: number
}
export type EmployeeProfileListResponse = components['schemas']['EmployeeProfileListApiResponse']
export type EmployeeProfileDetailResponse = components['schemas']['EmployeeProfileDetailApiResponse']

export type OnboardingRecord = components['schemas']['OnboardingRecordResponse']
export type OnboardingRecordCreateInput = components['schemas']['OnboardingRecordCreate']
export type OnboardingRecordUpdateInput = components['schemas']['OnboardingRecordUpdate']
export type OnboardingRecordListResponse = components['schemas']['OnboardingRecordListApiResponse']
export type OnboardingRecordApiResponse = components['schemas']['OnboardingRecordApiResponse']

// ── 离职台账（2026 手工台账，ticket #200）──
export type DepartureRecord = components['schemas']['DepartureRecordResponse']
export type DepartureRecordCreateInput = components['schemas']['DepartureRecordCreate']
export type DepartureRecordUpdateInput = components['schemas']['DepartureRecordUpdate']
export type DepartureRecordListResponse = components['schemas']['DepartureRecordListApiResponse']
export type DepartureRecordApiResponse = components['schemas']['DepartureRecordApiResponse']
export type DepartureRecordDeleteResponse = components['schemas']['DepartureRecordDeleteApiResponse']

export interface AiSuggestion {
  suggestion: string
  evidence: string
}

export interface TurnoverRawData {
  period_start: string
  period_end: string
  onboarding_count: number
  onboarding_by_department: Record<string, number>
  onboarding_by_job_category: Record<string, number>
  onboarding_by_education: Record<string, number>
  departure_count: number
  departure_by_reason: Record<string, number>
  departure_by_department: Record<string, number>
  departure_by_job_category: Record<string, number>
  current_headcount: number
}

export interface TurnoverMetrics {
  net_change: number
  initial_headcount: number
  turnover_rate: number
}

export interface TurnoverAnalysisResponse {
  code: number
  message: string
  data: {
    raw_data: TurnoverRawData
    metrics: TurnoverMetrics
    ai_summary: string
    ai_suggestions: AiSuggestion[]
  }
}

export interface TrainingNotificationData {
  department: string
  training_date: string
  subject: string
  training_time_start?: string
  training_time_end?: string
  location?: string
  trainer?: string
  training_method?: string
  assessment_method?: string
  content?: string
  trainee_names: string[]
  remarks?: string
  issuer_department?: string
  issue_date?: string
}

export interface TrainingNotifyData {
  employee_numbers: string[]
  department?: string
  subject: string
  training_date: string
  training_time_start?: string
  training_time_end?: string
  location?: string
  trainer?: string
  content?: string
  training_method?: string
  issuer_department?: string
  issue_date?: string
}

export interface TrainingEvaluationData {
  subject: string
  training_date?: string
  training_time_start?: string
  training_time_end?: string
  duration_hours?: number
  training_method?: string
  is_exam?: boolean
  trainer_type?: string
  trainer?: string
  department_personnel?: string
  expected_count?: number
  actual_count?: number
  absent_count?: number
  textbook?: string
  makeup_training?: boolean
  assessment_method?: string
  pass_count?: number
  fail_count?: number
  absent_exam_count?: number
  absent_exam_handling?: string
  excellent_count?: number
  qualified_count?: number
  unqualified_count?: number
  evaluation_conclusion?: string
  organizer?: string
  organizer_date?: string
  remarks?: string
}

export interface OnboardingEvaluationData {
  employee_name: string
  employee_number?: string
  gender?: string
  department_position?: string
  hire_date?: string
  training_period?: string
  regularization_date?: string
  assessment_contents?: string[]
  comprehensive_comment?: string
  is_qualified?: boolean
  assigned_position?: string
  assessment_method?: string
  dept_manager_signature?: string
  signature_date?: string
  remarks?: string
  dept_manager_agree?: boolean
  hr_manager_agree?: boolean
  qa_manager_agree?: boolean
  dept_manager?: string
  hr_manager?: string
  qa_manager?: string
  approval_date?: string
}

export interface TrainingLedgerRecord {
  id: string
  employee_number: string
  training_date: string
  training_subject: string
  training_method?: string
  duration_hours?: number
  location?: string
  trainer?: string
  assessment_result?: string
  source_type: string
  source_id?: string
  remarks?: string
  created_at?: string
  updated_at?: string
}

export type TrainingLedgerCreateInput = components['schemas']['TrainingLedgerCreate']

export type TrainingLedgerUpdateInput = components['schemas']['TrainingLedgerUpdate']

export interface TrainingLedgerListResponse {
  code: number
  message: string
  data: TrainingLedgerRecord[]
  meta?: {
    page: number
    page_size: number
    total: number
  }
}

// ─── AI 出题相关类型 ───

export interface ChoiceOption {
  label: string
  text: string
}

export interface ChoiceQuestion {
  number: number
  question: string
  options: ChoiceOption[]
  answer?: string
}

export interface TrueFalseQuestion {
  number: number
  question: string
  answer?: string
}

export interface ExamGenerateResponse {
  code: number
  message: string
  data: {
    choice_questions: ChoiceQuestion[]
    true_false_questions: TrueFalseQuestion[]
    multi_choice_questions?: ChoiceQuestion[]
    fill_blank_questions?: TrueFalseQuestion[]
  }
}

export interface ExamExportData {
  title: string
  examiner: string
  exam_date: string
  assessment_date: string
  choice_questions: ChoiceQuestion[]
  true_false_questions: TrueFalseQuestion[]
  multi_choice_questions?: ChoiceQuestion[]
  fill_blank_questions?: TrueFalseQuestion[]
}

// ─── AnnualTrainingPlan Types ───

export interface AnnualTrainingPlan {
  id: string
  year: number
  department: string
  status: string
  created_at?: string
  updated_at?: string
}

export type AnnualTrainingPlanCreateInput = components['schemas']['AnnualTrainingPlanCreate']
export type AnnualTrainingPlanUpdateInput = components['schemas']['AnnualTrainingPlanUpdate']

export interface AnnualTrainingPlanListResponse {
  code: number
  message: string
  data: AnnualTrainingPlan[]
  meta?: {
    page: number
    page_size: number
    total: number
  }
}

export interface AnnualTrainingPlanItem {
  id: string
  plan_id: string
  month?: string
  trainee_count?: number
  duration_hours?: number
  content_and_textbook?: string
  target_audience?: string
  position_and_count?: string
  training_method?: string
  training_hours?: number
  confirmer?: string
  confirm_date?: string
  remarks?: string
  tracking_status?: string
  sort_order: number
  created_at?: string
  updated_at?: string
}

export type AnnualTrainingPlanItemBatchUpdateInput = components['schemas']['AnnualTrainingPlanItemBatchUpdate']
export interface Candidate {
  id: string
  name: string
  position: string
  gender?: string
  school?: string
  education?: string
  major?: string
  match_report?: string
  recommendation_level?: string
  resume_attachments?: Array<{
    file_token: string
    name: string
    type: string
    size: number
  }>
  feishu_record_id?: string
  feishu_synced_at?: string
  feishu_sync_status?: 'synced' | 'failed' | null
  feishu_sync_error?: string | null
  created_at?: string
  updated_at?: string
}

/** 候选人列表查询参数（对应 GET /hr/candidates 支持的字段，见 OpenAPI list_candidates） */
export interface CandidateListParams {
  position?: string
  education?: string
  /** 推荐等级筛选，支持逗号分隔多个值（如「推荐,强烈推荐」） */
  recommendation_level?: string
  /** 飞书同步状态筛选：synced / failed / unsynced */
  sync_status?: string
  keyword?: string
  page?: number
  page_size?: number
}

export interface CandidateListResponse {
  code: number
  message: string
  data: Candidate[]
  meta?: {
    page: number
    page_size: number
    total: number
  }
}

export interface CandidateResponse {
  code: number
  message: string
  data: Candidate
}

// Type aliases for backward compatibility with dev-xbj branch
export type TrainingPlanListResponse = AnnualTrainingPlanListResponse
export type TrainingPlanResponse = { code: number; message: string; data: AnnualTrainingPlan }
export type TrainingPlanSopListResponse = AnnualTrainingPlanListResponse
export type TrainingPlanSopResponse = { code: number; message: string; data: AnnualTrainingPlan }
export type TrainingRecordListResponse = TrainingLedgerListResponse
export type TrainingRecordResponse = { code: number; message: string; data: TrainingLedgerRecord }
export type TrainingAssessmentListResponse = TrainingLedgerListResponse
export type TrainingAssessmentResponse = { code: number; message: string; data: TrainingLedgerRecord }
export type TrainingApprovalListResponse = AnnualTrainingPlanListResponse
export type TrainingApprovalResponse = { code: number; message: string; data: AnnualTrainingPlan }

// ─── Training Session Types ───

export interface TrainingOpenIdsSyncResult {
  synced: number
  failed: number
}

export interface TrainingSession {
  id: string
  factory: string
  department: string
  training_date: string
  subject: string
  training_time_start?: string
  training_time_end?: string
  location?: string
  trainer?: string
  training_method?: string
  content?: string
  trainee_departments?: string[]
  employee_names?: string[]
  employee_numbers?: string[]
  issuer_department?: string
  issue_date?: string
  remarks?: string
  status?: string
  select_task_token?: string
  select_tasks?: SelectTask[]
  created_at?: string
  updated_at?: string
}

export type TrainingSessionCreateInput = components['schemas']['TrainingSessionCreate']

export type TrainingSessionUpdateInput = components['schemas']['TrainingSessionUpdate']

export interface TrainingSessionListResponse {
  code: number
  message: string
  data: TrainingSession[]
  meta?: {
    page: number
    page_size: number
    total: number
  }
}

export interface TrainingSessionResponse {
  code: number
  message: string
  data: TrainingSession
}

// ─── Select Task Types ───

export interface SelectTask {
  department: string
  token: string
  status: 'pending' | 'submitted'
  employee_names?: string[]
  employee_numbers?: string[]
  specialist_name?: string
  specialist_found?: boolean
}

export interface SelectTaskListResponse {
  code: number
  message: string
  data: SelectTask[]
}

// ─── Prejob Template Types ───

export interface PrejobTemplateItem {
  seq: number
  content: string
  deadline: string
  trainer: string
}

export interface PrejobTemplate {
  id: string
  department: string
  factory: 'old' | 'new'
  items: PrejobTemplateItem[]
  created_at?: string
  updated_at?: string
}

// Alias for backward compatibility
export type TrainingSessionExtended = TrainingSession

// ─── Training Team & Specialist Types ───

export interface TrainingTeam {
  id: string
  name: string
  department?: string
  factory?: string
  specialist_employee_number?: string
  specialist_name?: string
  employee_names?: string[]
  employee_numbers?: string[]
  description?: string
  created_at?: string
  updated_at?: string
}

export type TrainingTeamCreateInput = components['schemas']['TrainingTeamCreate']

export type TrainingTeamUpdateInput = components['schemas']['TrainingTeamUpdate']

export interface TrainingSpecialist {
  id: string
  name: string
  employee_number?: string
  employee_name?: string
  department?: string
  factory?: string
  position?: string
  skills?: string[]
  created_at?: string
  updated_at?: string
}

// ─── Feishu Sync Types ───

export interface FeishuSyncResult {
  created: number
  updated: number
  failed: number
  total: number
}

export type SyncFromFeishuResponse = { code: number; message: string; data: FeishuSyncResult }

export type SyncToFeishuResponse = { code: number; message: string; data: { feishu_record_id: string } }

// ─── Training Sign-in Sheet Types ───

export interface TrainingSignInSheetData {
  training_date: string
  training_time_start?: string
  training_time_end?: string
  department: string
  training_subject?: string
  topic: string
  instructor?: string
  location?: string
  training_method?: string
  assessment_method?: string
  employee_names: string[]
  remarks?: string
}

// ─── Training Notification Response Types ───

export type SendTrainingNotificationResponse = { code: number; message: string; data: { sent: number; failed: number; details: unknown[] } }

// ─── Generic Response Types ───

export type DeleteResponse = { code: number; message: string }
// Generic where callers know the payload shape; the default keeps the previous
// `unknown` behaviour for the untyped call sites. These are not duplicates of
// ApiResponse — they exist because the backend returns dict payloads here that
// the generated schema does not describe.
export type GenericDataResponse<T = unknown> = { code: number; message: string; data: T }
export type GenericDataListResponse<T = unknown> = { code: number; message: string; data: T[] }

// ─── Training Ledger Page Types ───

export interface TrainingLedgerPageRecord {
  id: string
  employee_number: string
  employee_name: string
  department?: string
  created_at: string
  updated_at: string
}

export type TrainingLedgerPageListResponse = { code: number; message: string; data: TrainingLedgerPageRecord[] }

export type TrainingLedgerPageCreateResponse = { code: number; message: string; data: TrainingLedgerPageRecord }

// ─── Annual Training Plan Response Types ───

export type AnnualTrainingPlanItemListResponse = { code: number; message: string; data: AnnualTrainingPlanItem[] }

// ─── SOP Catalog Types ───

export type SopCatalogListResponse = { code: number; message: string; data: unknown[]; meta: { page: number; page_size: number; total: number } }

// ─── Training Select Task Types ───

export interface TrainingSelectTaskData {
  session_id: string
  departments: string[]
  employee_numbers?: string[]
}

export type SendTrainingSelectTaskResponse = { code: number; message: string }

// ─── Prejob Template Response Types ───

export type PrejobTemplateResponse = { code: number; message: string; data: PrejobTemplate | null }
export type PrejobTemplateSaveResponse = { code: number; message: string; data: PrejobTemplate }

// ─── Upload Types ───

/** 导入类操作（人员名单、培训师、SOP 目录）的计数结果 */
export interface ImportCounts {
  created: number
  updated: number
}

/** 飞书 open_id 同步结果 */
export interface SyncOpenIdsResult {
  synced: number
  failed: number
}



export type UploadEmployeesResponse = { code: number; message: string; data: ImportCounts }

// SOP Catalog item type
export interface SopCatalogItem {
  id: string
  sop_number?: string
  file_name?: string
  category?: string
  department?: string
  [key: string]: unknown
}

// ─── 离职流程（需求文档-人事-002） ───

export interface OffboardingFlowSummary {
  id: string
  flow_no: string
  name: string
  department_level1: string
  department_level2: string
  position: string
  leave_category: string
  status: string
  status_label: string
  current_node_name?: string | null
  current_node_entered_at?: string | null
  current_node_deadline_at?: string | null
  elapsed_hours?: number | null
  next_owner_names?: string[] | null
  leave_date?: string | null
  missing_fields?: string[] | null
  is_stuck: boolean
  is_overdue: boolean
  sync_error?: string | null
  last_synced_at?: string | null
  closed_at?: string | null
  created_at?: string | null
}

export interface OffboardingNode {
  seq: number
  node_code: string
  node_name: string
  node_type: string
  round: number
  status: string
  owner_name?: string | null
  entered_at?: string | null
  finished_at?: string | null
  elapsed_hours?: number | null
  deadline_at?: string | null
  is_overdue: boolean
  comment?: string | null
}

export interface OffboardingClearanceItem {
  id: string
  seq: number
  node_code: string
  node_name: string
  assignee_name?: string | null
  status: string
  signed: boolean
  signed_at?: string | null
  signer_name?: string | null
  sign_method?: string | null
  account_disabled: boolean
  account_disabled_at?: string | null
  related_systems?: string[] | null
  remark?: string | null
  can_operate: boolean
}

export interface OffboardingCertificate {
  id: string
  version: number
  is_current: boolean
  reason?: string | null
  file_name: string
  generated_at?: string | null
  voided_at?: string | null
  void_reason?: string | null
}

export interface OffboardingAfterAction {
  id: string
  action_type: string
  action_label: string
  status: string
  due_date?: string | null
  owner_name?: string | null
  completed_at?: string | null
  remark?: string | null
}

export interface OffboardingFlowDetail {
  id: string
  flow_no: string
  flow_type: string
  source: string
  feishu_instance_code?: string | null
  employee_profile_id?: string | null
  departure_record_id?: string | null
  name: string
  gender: string
  position: string
  department_level1: string
  department_level2: string
  hire_date: string
  position_level?: string | null
  personnel_identity?: string | null
  group_classification?: string | null
  education?: string | null
  age?: number | null
  id_card_no_masked?: string | null
  leave_category: string
  leave_reason: string
  expect_leave_date?: string | null
  leave_date?: string | null
  social_insurance_end_month?: string | null
  housing_fund_end_month?: string | null
  status: string
  status_label: string
  raw_status?: string | null
  current_node_name?: string | null
  current_node_entered_at?: string | null
  current_node_deadline_at?: string | null
  elapsed_hours?: number | null
  next_owner_names?: string[] | null
  next_owner_open_ids?: string[] | null
  org_snapshot?: { department_path?: unknown; department_names?: unknown; leader_open_ids?: string[]; captured_at?: string } | null
  missing_fields?: string[] | null
  sync_error?: string | null
  last_synced_at?: string | null
  closed_at?: string | null
  archived_at?: string | null
  nodes: OffboardingNode[]
  clearance_items: OffboardingClearanceItem[]
  certificates: OffboardingCertificate[]
  after_actions: OffboardingAfterAction[]
}

export interface OffboardingBoard {
  stuck_total: number
  departments: { department_level1: string; total: number; stuck: number }[]
  items: OffboardingFlowSummary[]
}

export interface OffboardingReconciliationItem {
  instance_code: string
  approval_name?: string | null
  raw_status?: string | null
  started_at?: string | null
  employee_name?: string | null
  matched_flow_id?: string | null
}

export interface OffboardingTodoGroup {
  key: string
  label: string
  total: number
  items: OffboardingFlowSummary[]
}

export interface OffboardingFlowListEnvelope {
  code: number
  message: string
  data: OffboardingFlowSummary[]
  meta?: { page?: number; page_size?: number; total?: number }
}
