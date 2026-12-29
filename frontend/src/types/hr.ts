import type { components, operations } from '@/types/generated/schema'
import type { ApiResponse } from '@/types/common'

// ── 员工与同步 ──
export type Employee = components['schemas']['EmployeeResponse']
export type EmployeeCreateInput = components['schemas']['EmployeeCreate']
export type EmployeeUpdateInput = components['schemas']['EmployeeUpdate']
export type EmployeeListResponse = components['schemas']['DataResponse_list_EmployeeResponse__']
export type EmployeeResponse = components['schemas']['DataResponse_EmployeeResponse_']
export type SyncStatusResponse = components['schemas']['DataResponse_SyncStatusResponse_']
export type SyncToFeishuResponse = components['schemas']['DataResponse_EmployeeFeishuSyncResult_']
export type DeleteResponse =
  operations['delete_employee_api_v1_hr_employees__employee_id__delete']['responses'][200]['content']['application/json; charset=utf-8']

// ── 部门 ──
export type Department = components['schemas']['app__modules__hr__schemas__DepartmentResponse']
export type DepartmentListResponse = components['schemas']['DataResponse_list_DepartmentResponse__']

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

// ── 入职台账 ──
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

// ── 人员流动分析 ──
export type AiSuggestion = components['schemas']['AiSuggestion']
export type TurnoverRawData = components['schemas']['TurnoverRawData']
export type TurnoverMetrics = components['schemas']['TurnoverMetrics']
export type TurnoverAnalysisData = components['schemas']['TurnoverAnalysisResponse']
export type TurnoverAnalysisResponse = components['schemas']['TurnoverAnalysisResponse']

// ── 培训通知与台账 ──
export type TrainingNotifyData = components['schemas']['TrainingNotifyInput']
export type TrainingLedgerRecord = components['schemas']['TrainingLedgerResponse']
export type TrainingLedgerCreateInput = components['schemas']['TrainingLedgerCreate']
export type TrainingLedgerUpdateInput = components['schemas']['TrainingLedgerUpdate']
export type TrainingLedgerListResponse = components['schemas']['DataResponse_list_TrainingLedgerResponse__']
export type TrainingLedgerPageRecord = components['schemas']['TrainingLedgerPageResponse']
export type TrainingLedgerPageListResponse = components['schemas']['DataResponse_list_TrainingLedgerPageResponse__']

// ── AI 出题 ──
export type ChoiceOption = components['schemas']['ChoiceOption']
export type ChoiceQuestion = components['schemas']['ChoiceQuestion']
export type TrueFalseQuestion = components['schemas']['TrueFalseQuestion']
export type ExamExportData = components['schemas']['ExamExportRequest']

// ── 年度培训计划 ──
export type AnnualTrainingPlan = components['schemas']['AnnualTrainingPlanResponse']
export type AnnualTrainingPlanCreateInput = components['schemas']['AnnualTrainingPlanCreate']
export type AnnualTrainingPlanUpdateInput = components['schemas']['AnnualTrainingPlanUpdate']
export type AnnualTrainingPlanListResponse = components['schemas']['DataResponse_list_AnnualTrainingPlanResponse__']
export type AnnualTrainingPlanItem = components['schemas']['AnnualTrainingPlanItemResponse']
export type AnnualTrainingPlanItemBatchUpdateInput = components['schemas']['AnnualTrainingPlanItemBatchUpdate']
export type AnnualTrainingPlanItemListResponse =
  components['schemas']['DataResponse_list_AnnualTrainingPlanItemResponse__']

// ── 候选人 ──
export type Candidate = components['schemas']['app__modules__hr__schemas__CandidateResponse']
export type CandidateListParams = NonNullable<
  operations['list_candidates_api_v1_hr_candidates_get']['parameters']['query']
>
export type CandidateListResponse =
  operations['list_candidates_api_v1_hr_candidates_get']['responses'][200]['content']['application/json; charset=utf-8']
export type CandidateResponse = components['schemas']['DataResponse_CandidateResponse_']

// 向后兼容别名
export type TrainingPlanListResponse = AnnualTrainingPlanListResponse
export type TrainingPlanResponse = components['schemas']['DataResponse_AnnualTrainingPlanResponse_']
export type TrainingPlanSopListResponse = AnnualTrainingPlanListResponse
export type TrainingPlanSopResponse = components['schemas']['DataResponse_AnnualTrainingPlanResponse_']
export type TrainingRecordListResponse = TrainingLedgerListResponse
export type TrainingRecordResponse = components['schemas']['DataResponse_TrainingLedgerResponse_']
export type TrainingAssessmentListResponse = TrainingLedgerListResponse
export type TrainingAssessmentResponse = components['schemas']['DataResponse_TrainingLedgerResponse_']
export type TrainingApprovalListResponse = AnnualTrainingPlanListResponse
export type TrainingApprovalResponse = components['schemas']['DataResponse_AnnualTrainingPlanResponse_']

// ── 培训场次与选人任务 ──
export type TrainingOpenIdsSyncResult = components['schemas']['TrainingOpenIdsSyncResult']
export type TrainingSession = components['schemas']['TrainingSessionResponse']
export type TrainingSessionExtended = TrainingSession
export type TrainingSessionCreateInput = components['schemas']['TrainingSessionCreate']
export type TrainingSessionUpdateInput = components['schemas']['TrainingSessionUpdate']
export type TrainingSessionListResponse = components['schemas']['DataResponse_list_TrainingSessionResponse__']
export type TrainingSessionResponse = components['schemas']['DataResponse_TrainingSessionResponse_']
export type SelectTask = components['schemas']['TrainingSessionSelectTask']

// ── 岗前培训模板 ──
export type PrejobTemplateItem = components['schemas']['PrejobTemplateItem']
export type PrejobTemplate = components['schemas']['PrejobTemplateResponse']
export type PrejobTemplateResponse = components['schemas']['DataResponse_PrejobTemplateResponse_']

// ── 培训班组与专员 ──
export type TrainingTeam = components['schemas']['TrainingTeamResponse']
export type TrainingTeamCreateInput = components['schemas']['TrainingTeamCreate']
export type TrainingTeamUpdateInput = components['schemas']['TrainingTeamUpdate']
export type TrainingSpecialist = components['schemas']['TrainingSpecialistResponse']

/** 导入类操作（人员名单、培训师、SOP 目录）的本地计数展示结构 */
export interface ImportCounts {
  created: number
  updated: number
}

/** 历史 SOP 目录页面使用的本地展示结构 */
export interface SopCatalogItem {
  id: string
  sop_number?: string
  file_name?: string
  category?: string
  department?: string
  [key: string]: unknown
}

export type SopCatalogListResponse = ApiResponse<SopCatalogItem[]>

// ── 离职流程接入平台（严格引用 OpenAPI 生成类型）──
export type OffboardingOrgSnapshot = components['schemas']['OrgSnapshot']
export type OffboardingAccountDisableRecord = components['schemas']['AccountDisableRecordItem']
export type OffboardingFlowNode = components['schemas']['OffboardingFlowNodeResponse']
export type OffboardingClearanceItem = components['schemas']['OffboardingClearanceItemResponse']
export type OffboardingAlert = components['schemas']['OffboardingAlertResponse']
export type OffboardingCertificate = components['schemas']['OffboardingCertificateResponse']
export type OffboardingAfterAction = components['schemas']['OffboardingAfterActionResponse']
export type OffboardingPreviousRejectedRound = components['schemas']['PreviousRejectedRoundResponse']
export type OffboardingFlowSummary = components['schemas']['OffboardingFlowSummaryResponse']
export type OffboardingFlowDetail = components['schemas']['OffboardingFlowDetailResponse']
export type OffboardingReconciliationItem = components['schemas']['OffboardingReconciliationItemResponse']
export type OffboardingReconciliationActionData = components['schemas']['OffboardingReconciliationActionData']
export type OffboardingDepartmentStuckItem = components['schemas']['OffboardingDepartmentStuckItem']
export type OffboardingBoardStats = components['schemas']['OffboardingBoardStats']
export type OffboardingBoardData = components['schemas']['OffboardingBoardData']
export type OffboardingTodoItem = components['schemas']['OffboardingTodoItem']
export type OffboardingTodoGroupData = components['schemas']['OffboardingTodoGroupData']
export type OffboardingRemindResultData = components['schemas']['OffboardingRemindResultData']
export type OffboardingFeishuHealthData = components['schemas']['OffboardingFeishuHealthData']

export type OffboardingApplyLinkData = components['schemas']['OffboardingApplyLinkData']
export type OffboardingPersonInfoUpdateInput = components['schemas']['OffboardingPersonInfoUpdate']
export type OffboardingClearancePatchInput = components['schemas']['OffboardingClearancePatch']
export type OffboardingCloseInput = components['schemas']['OffboardingCloseRequest']
export type OffboardingCertificateGenerateInput = components['schemas']['OffboardingCertificateGenerateRequest']
export type OffboardingCertificateVoidInput = components['schemas']['OffboardingCertificateVoidRequest']
export type OffboardingAfterActionUpdateInput = components['schemas']['OffboardingAfterActionUpdate']
export type OffboardingReconciliationBackfillInput = components['schemas']['OffboardingReconciliationBackfillRequest']
export type OffboardingReconciliationIgnoreInput = components['schemas']['OffboardingReconciliationIgnoreRequest']
export type OffboardingRemindInput = components['schemas']['OffboardingRemindRequest']

export type OffboardingFlowListApiResponse = components['schemas']['OffboardingFlowListApiResponse']
export type OffboardingFlowDetailApiResponse = components['schemas']['OffboardingFlowDetailApiResponse']
export type OffboardingCertificateApiResponse = components['schemas']['OffboardingCertificateApiResponse']
export type OffboardingCertificateListApiResponse = components['schemas']['OffboardingCertificateListApiResponse']
export type OffboardingAfterActionApiResponse = components['schemas']['OffboardingAfterActionApiResponse']
export type OffboardingBoardApiResponse = components['schemas']['OffboardingBoardApiResponse']
export type OffboardingReconciliationListApiResponse = components['schemas']['OffboardingReconciliationListApiResponse']
export type OffboardingReconciliationActionApiResponse =
  components['schemas']['OffboardingReconciliationActionApiResponse']
export type OffboardingTodoListApiResponse = components['schemas']['OffboardingTodoListApiResponse']
export type OffboardingRemindApiResponse = components['schemas']['OffboardingRemindApiResponse']
export type OffboardingFeishuHealthApiResponse = components['schemas']['OffboardingFeishuHealthApiResponse']
