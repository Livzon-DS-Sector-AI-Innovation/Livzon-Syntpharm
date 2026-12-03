
// Quality management types (from shared/api.interface.ts)

import type { components, operations } from '@/types/generated/schema'

// ============ Deviation Types ============
export type DeviationLevel = 'minor' | 'moderate' | 'major';
export type DeviationStatus =
  | 'draft'
  | 'pending_ai_analysis'
  | 'pending_investigation'
  | 'pending_dept_head_review'
  | 'pending_cross_dept_head_review'
  | 'pending_qa_review'
  | 'pending_qa_head_review'
  | 'pending_quality_head_review'
  | 'pending_final_code'
  | 'returned'
  | 'closed'
  | 'cancelled';

export type ApprovalStep =
  | 'ai_analysis'
  | 'investigation'
  | 'dept_head_review'
  | 'cross_dept_head_review'
  | 'qa_review'
  | 'qa_head_review'
  | 'quality_head_review'
  | 'final_code_input';

export type ReasonCategory = '人员' | '设施/设备' | '产品/物料' | '文件' | '环境' | '其它';

export interface CrossDeptReviewer {
  department: string;
  investigators: string[];
}

export interface CapaProposal {
  summary: string;
  executor: string;
  expectedCompletionDate: string;
}

export interface InvestigationRecord {
  content?: string;
  nonconformityDescription?: string;
  rootCauseAnalysis?: string;
  riskAssessment?: string;
  urgentMeasures?: string;
  author: string;
  department?: string;
  createTime: string;
  attachments?: string[];
  isModified?: boolean;
  modifyTime?: string;
  capaProposals?: CapaProposal[];
}

export interface ReviewOpinion {
  content: string;
  author: string;
  step: ApprovalStep | string;
  result: 'approved' | 'rejected' | 'resubmitted';
  createTime: string;
}

// ============ CAPA Types ============
export type CapaWorkflowStatus =
  | 'draft'
  | 'part_a'
  | 'part_b'
  | 'part_c'
  | 'pending_dept_head_confirm'
  | 'pending_qa_review'
  | 'pending_q_head_approval'
  | 'executing'
  | 'pending_evaluation'
  | 'submitted'
  | 'under_execution'
  | 'evaluation'
  | 'closed'
  | 'returned'
  | 'cancelled';

export type CapaSource = 'deviation' | 'audit' | 'customer_complaint' | 'internal_inspection';
export type CapaCategory = 'A' | 'B' | 'C';

export interface CapaItem {
  id: string;
  description: string;
  content?: string;
  responsible_user_id: string;
  responsible_person?: string;
  due_date: string;
  deadline?: string;
  status: string;
  [key: string]: unknown;
}

export interface DeptHeadConfirmation {
  department: string;
  deptHeadUserId: string;
  result: string;
  opinion: string;
  confirmTime: string;
}

export interface ExecutionTrack {
  id: string;
  executionStatus: string;
  execution_date?: string;
  execution_notes?: string;
  qaConfirmer?: string;
  qaConfirmDate?: string;
}

export interface CapaListItem {
  id: string;
  capa_code: string;
  final_code: string | null;
  title: string;
  status: CapaWorkflowStatus;
  source: string | null;
  source_code: string | null;
  category: CapaCategory | null;
  root_cause_category: ReasonCategory | null;
  deviation_id: string | null;
  expected_completion_date: string | null;
  status_updated_at: string | null;
  created_at: string;
}

export interface CapaDetail {
  id: string;
  capa_code: string;
  final_code: string | null;
  title: string;
  status: CapaWorkflowStatus;
  deviation_id: string | null;
  source: string | null;
  source_code: string | null;
  category: CapaCategory | null;
  root_cause_category: ReasonCategory | null;
  non_conformity_description: string | null;
  root_cause_analysis: string | null;
  capa_content: string | null;
  capa_items: CapaItem[] | null;
  executors: string[] | null;
  expected_completion_date: string | null;
  qa_reviewer_id: string | null;
  qa_review_opinion: string | null;
  qa_review_time: string | null;
  q_head_approver_id: string | null;
  q_head_approval_opinion: string | null;
  q_head_approval_time: string | null;
  execution_status: string | null;
  execution_tracks: ExecutionTrack[] | null;
  dept_head_confirmations: DeptHeadConfirmation[] | null;
  evaluation_result: string | null;
  evaluation_target: string | null;
  evaluation_deadline: string | null;
  evaluation_confirmer_id: string | null;
  evaluation_confirm_date: string | null;
  closure_date: string | null;
  closure_remark: string | null;
  report_content: string | null;
  report_versions: unknown[] | null;
  returned_step: string | null;
  status_updated_at: string | null;
  reporter: string | null;
  reason_category: string | null;
  created_at: string;
  updated_at: string;
}

// ============ Department Contact Types ============
export type DepartmentContact = components['schemas']['DepartmentContactItem']
export type DepartmentContactListData = components['schemas']['DepartmentContactListData']
export type DepartmentLeaderData = components['schemas']['DepartmentContactLeaderData']
export type CreateDepartmentContactRequest = components['schemas']['DepartmentContactCreateRequest']
export type UpdateDepartmentContactRequest = components['schemas']['DepartmentContactUpdateRequest']
export type DepartmentMemberOption = components['schemas']['MemberOption']

// ============ Department Weekly Confirmation Types ============
export type ProductionStatus = 'production' | 'stopped'
export type DeviationConfirmationStatus = 'submitted' | 'unsubmitted'

export type WeeklyConfirmationItem = components['schemas']['WeeklyConfirmationItem']
export type WeeklyConfirmationListData = components['schemas']['WeeklyConfirmationListData']
export type WeeklyConfirmationInput = components['schemas']['WeeklyConfirmationUpsertRequest']

// ============ Deviation Notify Settings ============
export type DeviationNotifySettings = components['schemas']['NotifySettingsItem']
export type DeviationNotifyEvents = components['schemas']['NotifyEvents']
export type DeviationNotifySettingsUpdate = components['schemas']['NotifySettingsUpdateRequest']
export type DeviationNotifyTarget = components['schemas']['NotifyTargetItem']
export type DeviationNotifyTestResult = components['schemas']['NotifyTestResultData']

// ============ Filter Types ============
export interface CapaFilters {
  status?: CapaWorkflowStatus | '';
  source?: CapaSource | '';
  category?: CapaCategory | '';
  keyword?: string;
  page?: number;
  page_size?: number;
}




// ============ File Attachment Types ============
export interface FileAttachmentInfo {
  bucketId?: string;
  fileName?: string;
  filePath?: string;
  downloadUrl?: string;
}

// ============ Attachment Review Types ============
export interface AttachmentReview {
  id: string;
  deviation_id?: string;
  capa_id?: string;
  attachment_url: string;
  reviewer_id: string;
  review_time?: string;
  content: string;
  status: string;
  created_at: string;
  updated_at: string;
}

// ============ LC Report Types ============
export interface ImpurityResult {
  name: string
  value: number
  unit: string
  limit: number | string
  first_percent?: number
  second_percent?: number
  is_pass?: boolean
  [key: string]: unknown
}

export interface CalculatedResult {
  name: string
  value: number
  unit: string
  formula: string
  first_percent?: number
  rounded_first?: number
  rounded_second?: number
  second_percent?: number
  limit?: number | string
  is_pass?: boolean
  [key: string]: unknown
}

export interface LcReportData {
  sample_id: string
  sample_name: string
  product_name?: string
  batch_no: string
  batch_number?: string
  standard_type?: string
  form_id?: string
  test_date: string
  tester: string
  impurities: ImpurityResult[]
  impurity_results?: ImpurityResult[]
  calculated: CalculatedResult[]
  conclusion: string
  all_pass?: boolean
  has_oot?: boolean
  total_peak_area_a_first?: number
  total_peak_area_a_second?: number
  main_peak_area_a_first?: number
  main_peak_area_a_second?: number
  main_peak_area_b_first?: number
  main_peak_area_b_second?: number
  total_impurity_area_first?: number
  total_impurity_area_second?: number
  vancomycin_b?: CalculatedResult
  total_impurities?: CalculatedResult
  standards?: Record<string, unknown>[]
  raw_data?: Record<string, unknown>
  [key: string]: unknown
}

export interface UploadLcResponse {
  success: boolean
  report?: LcReportData
  message: string
}
// quality module TypeScript types

// ============ Enums ============

export enum MaterialCategory {
  RAW_MATERIAL = 'raw_material',       // 原料
  EXCIPIENT = 'excipient',            // 辅料
  PACKAGING_MATERIAL = 'packaging_material',  // 包装材料
  INTERMEDIATE = 'intermediate',      // 中间体
  FINISHED_PRODUCT = 'finished_product',    // 原料药成品
}

export enum Pharmacopeia {
  CHP = 'ChP',       // 中国药典
  USP = 'USP',       // 美国药典
  EP = 'EP',         // 欧洲药典
  BP = 'BP',         // 英国药典
  INTERNAL = 'internal',  // 企业内控
}

export enum StandardStatus {
  DRAFT = 'draft',           // 草稿
  TECH_REVIEW = 'tech_review',     // 技术部门审核
  QA_REVIEW = 'qa_review',         // QA审核
  APPROVED = 'approved',           // 已批准
  EFFECTIVE = 'effective',         // 已生效
  OBSOLETE = 'obsolete',           // 已作废
  REJECTED = 'rejected',           // 已驳回
}

export enum LimitType {
  UPPER_LIMIT = 'upper_limit',     // 上限
  LOWER_LIMIT = 'lower_limit',     // 下限
  RANGE = 'range',                 // 区间
  NOT_DETECTABLE = 'not_detectable', // 不得检出
}

export enum ItemCategory {
  PHYSICAL_CHEMICAL = 'physical_chemical',   // 理化
  RELATED_SUBSTANCES = 'related_substances',  // 有关物质
  RESIDUAL_SOLVENTS = 'residual_solvents',    // 残留溶剂
  MICROBIAL = 'microbial',                    // 微生物
}

export const MATERIAL_CATEGORY_OPTIONS = [
  { value: MaterialCategory.RAW_MATERIAL, label: '原料' },
  { value: MaterialCategory.EXCIPIENT, label: '辅料' },
  { value: MaterialCategory.PACKAGING_MATERIAL, label: '包装材料' },
  { value: MaterialCategory.INTERMEDIATE, label: '中间体' },
  { value: MaterialCategory.FINISHED_PRODUCT, label: '原料药成品' },
]

export const PHARMACOPEIA_OPTIONS = [
  { value: Pharmacopeia.CHP, label: 'ChP 中国药典' },
  { value: Pharmacopeia.USP, label: 'USP 美国药典' },
  { value: Pharmacopeia.EP, label: 'EP 欧洲药典' },
  { value: Pharmacopeia.BP, label: 'BP 英国药典' },
  { value: Pharmacopeia.INTERNAL, label: '企业内控' },
]

export const STANDARD_STATUS_OPTIONS = [
  { value: StandardStatus.DRAFT, label: '草稿', color: 'default' },
  { value: StandardStatus.TECH_REVIEW, label: '技术部门审核', color: 'processing' },
  { value: StandardStatus.QA_REVIEW, label: 'QA审核', color: 'processing' },
  { value: StandardStatus.APPROVED, label: '已批准', color: 'blue' },
  { value: StandardStatus.EFFECTIVE, label: '已生效', color: 'success' },
  { value: StandardStatus.OBSOLETE, label: '已作废', color: 'warning' },
  { value: StandardStatus.REJECTED, label: '已驳回', color: 'error' },
]

export const LIMIT_TYPE_OPTIONS = [
  { value: LimitType.UPPER_LIMIT, label: '上限' },
  { value: LimitType.LOWER_LIMIT, label: '下限' },
  { value: LimitType.RANGE, label: '区间' },
  { value: LimitType.NOT_DETECTABLE, label: '不得检出' },
]

export const ITEM_CATEGORY_OPTIONS = [
  { value: ItemCategory.PHYSICAL_CHEMICAL, label: '理化' },
  { value: ItemCategory.RELATED_SUBSTANCES, label: '有关物质' },
  { value: ItemCategory.RESIDUAL_SOLVENTS, label: '残留溶剂' },
  { value: ItemCategory.MICROBIAL, label: '微生物' },
]

// ============ InspectionStandard Types ============

export interface InspectionStandardItem {
  id: string
  standard_id: string
  item_no: number
  item_name: string
  test_method?: string
  instrument_code?: string
  reference_materials?: string
  limit_type: LimitType
  limit_value?: string
  item_category?: ItemCategory
  is_critical: boolean
  notes?: string
  created_at: string
  updated_at: string
}

export interface InspectionStandard {
  id: string
  standard_no: string
  material_code: string
  material_name?: string
  cas_no?: string
  material_category: MaterialCategory
  pharmacopeia?: Pharmacopeia
  version: string
  status: StandardStatus
  effective_date?: string
  obsolete_date?: string
  is_obsolete: boolean
  obsolete_reason?: string
  sop_no?: string
  attachment_urls?: string
  notes?: string
  source_version?: string
  items: InspectionStandardItem[]
  created_at: string
  updated_at: string
}

export interface InspectionStandardFormData {
  material_code: string
  material_name?: string
  cas_no?: string
  material_category: MaterialCategory
  pharmacopeia?: Pharmacopeia
  version?: string
  effective_date?: string
  obsolete_date?: string
  sop_no?: string
  attachment_urls?: string
  notes?: string
  items?: InspectionStandardItemFormData[]
}

export interface InspectionStandardItemFormData {
  item_no: number
  item_name: string
  test_method?: string
  instrument_code?: string
  reference_materials?: string
  limit_type: LimitType
  limit_value?: string
  item_category?: ItemCategory
  is_critical?: boolean
  notes?: string
}

export interface StandardCopyData {
  source_id: string
  new_version: string
}

export interface ObsoleteData {
  obsolete_reason: string
}

// ============ ApprovalRecord Types ============

export interface ApprovalRecord {
  id: string
  standard_id: string
  approval_level: number
  approval_status: string
  approver_role?: string
  approver_id?: string
  approver_name?: string
  approved_at?: string
  comments?: string
  created_at: string
  updated_at: string
}

// ============ Query Parameters ============

export interface StandardQueryParams {
  page?: number
  page_size?: number
  status?: StandardStatus
  material_code?: string
  material_name?: string
  material_category?: MaterialCategory
  pharmacopeia?: Pharmacopeia
  version?: string
  is_effective?: boolean
}

// ============ AI 交互日志 ============

export interface AiLogItem {
  id: string
  bill_no: string | null
  operate_type: string
  operator: string
  system_prompt: string | null
  user_input: string | null
  ai_response: string | null
  error_message: string | null
  tokens_used: number | null
  latency_ms: number | null
  created_at: string
}

export interface AiLogListResponse {
  items: AiLogItem[]
  total: number
  page: number
  page_size: number
}

/** AI 交互日志查询参数：来自 OpenAPI 契约（list_ai_logs），含 page/page_size */
export type AiLogFilter = NonNullable<
  NonNullable<operations['list_ai_logs_api_v1_quality_ai_logs_get']['parameters']>['query']
>

// ============ 偏差台账（quality.deviation_ledger） ============

/**
 * 偏差台账（quality.deviation_ledger）视图类型。
 *
 * 全部来自后端 OpenAPI 契约，禁止手写重复字段；前端只额外保留查询参数形态。
 */
export type DeviationLedgerItem = components['schemas']['LedgerItem']
export type DeviationLedgerDetail = components['schemas']['LedgerDetail']
export type DeviationLedgerListResult = components['schemas']['LedgerListData']
export type DeviationLedgerStatistics = components['schemas']['LedgerStatisticsData']
export type DeviationLedgerDistributionItem = components['schemas']['DistributionItem']
export type DeviationLedgerStatusDistributionItem = components['schemas']['StatusDistributionItem']
export type DeviationLedgerOption = components['schemas']['OptionItem']
export type DeviationLedgerCreateInput = components['schemas']['LedgerCreateRequest']
export type DeviationLedgerUpdateInput = components['schemas']['LedgerUpdateRequest']
export type DeviationLedgerBatchStatusInput = components['schemas']['BatchStatusRequest']
export type DeviationAiAnalysisInput = components['schemas']['CompleteAiAnalysisRequest']
export type DeviationAiAnalysisData = components['schemas']['AiAnalysisData']
export type DeviationAiAnalysisRecord = components['schemas']['AiAnalysisRecordItem']
export type DeviationAiAnalysisRecordList = components['schemas']['AiAnalysisRecordListData']
export type DeviationAiAnalysisCompare = components['schemas']['AiAnalysisCompareData']

type AiAnalysisRecordListOperation =
  operations['list_ai_analysis_records_api_v1_quality_deviation_ledger__ledger_id__ai_analysis_records_get']

/** 分析记录列表查询参数（取自生成契约，避免手写重复字段） */
export type DeviationAiAnalysisRecordQuery = NonNullable<AiAnalysisRecordListOperation['parameters']['query']>
export type DeviationAiIssue = components['schemas']['AiIssueItem']
export type DeviationAttachmentAnchor = components['schemas']['AttachmentAnchor']
export type DeviationAttachmentAnchorRect = components['schemas']['AttachmentAnchorRect']

/** AI 结果带入调查表单的载荷（本地应用类型，非契约生成；nonce 用于去重与一次性消费） */
export interface DeviationInvestigationPrefill {
  nonce: string
  nonconformity_description: string
  root_cause_analysis: string
  risk_assessment: string
  capa_proposals: { summary: string }[]
}
export type DeviationInvestigationInput = components['schemas']['InvestigationRequest']
export type DeviationInvestigationDraftInput = components['schemas']['InvestigationDraftRequest']
export type DeviationInvestigationDraft = components['schemas']['InvestigationDraftItem']
export type DeviationInvestigationRecord = components['schemas']['InvestigationRecordItem']
export type DeviationReviewInput = components['schemas']['ReviewRequest']
export type DeviationReviewOpinion = components['schemas']['ReviewOpinionItem']
export type DeviationResubmitInput = components['schemas']['ResubmitRequest']
export type DeviationFinalCodeInput = components['schemas']['FinalCodeRequest']
export type DeviationAttachment = components['schemas']['AttachmentItem']
export type DeviationAttachmentComment = components['schemas']['AttachmentCommentItem']
export type DeviationAttachmentCommentList = components['schemas']['AttachmentCommentListData']
export type DeviationAttachmentCommentSummary = components['schemas']['AttachmentCommentSummaryData']
export type DeviationAttachmentCommentSummaryItem = components['schemas']['AttachmentCommentSummaryItem']
export type DeviationAttachmentCommentCreateInput = components['schemas']['AttachmentCommentCreateRequest']
export type DeviationAttachmentCommentUpdateInput = components['schemas']['AttachmentCommentUpdateRequest']
export type DeviationLedgerStep = components['schemas']['LedgerStep']
export type DeviationCrossDeptReviewer = components['schemas']['CrossDeptReviewerItem']
export type DeviationCrossDeptApproveInput = components['schemas']['CrossDeptApproveRequest']
export type DeviationCrossDeptRejectInput = components['schemas']['CrossDeptRejectRequest']
export type DeviationCrossDeptInvestigationInput = components['schemas']['CrossDeptInvestigationRequest']
export type DeviationInvestigationSubmitInput = components['schemas']['InvestigationSubmitRequest']
export type DeviationCrossDeptStepSubItem = components['schemas']['CrossDeptStepSubItem']
export type DeviationCapaProposalInput = components['schemas']['CapaProposalItem']
export type DeviationLedgerOptionResult = components['schemas']['OptionListData']
export type DeviationBatchResult =
  components['schemas']['app__modules__quality__qms__deviation_ledger_schemas__BatchResultData']
/** CAPA 列表查询参数：直接取生成契约，避免手写 query 类型与后端漂移。 */
export type CapaListQuery = NonNullable<operations['list_capas_api_v1_quality_capas_get']['parameters']['query']>

export type DeviationDeleteResult = components['schemas']['DeleteResultData']
export type DeviationMemberOptionResult = components['schemas']['MemberOptionListData']
export type DeviationJobState = components['schemas']['AsyncJobState']

/** 台账查询参数：只在前端 URL / 请求 query 上使用 */
export interface DeviationLedgerFilters {
  /** 偏差名称模糊匹配 */
  title?: string
  reason_category?: string
  status?: string
  department?: string
  page?: number
  page_size?: number
}
