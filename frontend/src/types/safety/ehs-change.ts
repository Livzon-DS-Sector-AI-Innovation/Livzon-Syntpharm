/**
 * Safety module domain model types (ViewModels).
 * These response types are not in the OpenAPI spec (backend uses dict responses).
 * API input types (Create/Update) use @/types/generated/schema.
 */


// ============ EHS变更管理 (MOC) ============

// Enums
export enum ChangeType {
  PROCESS_TECH = 'process_tech',
  EQUIPMENT_FACILITY = 'equipment_facility',
  MANAGEMENT = 'management',
}

export const CHANGE_TYPE_OPTIONS = [
  { value: ChangeType.PROCESS_TECH, label: '工艺技术变更' },
  { value: ChangeType.EQUIPMENT_FACILITY, label: '设备设施变更' },
  { value: ChangeType.MANAGEMENT, label: '管理变更' },
]

export enum ChangeGrade {
  MAJOR = 'major',
  GENERAL = 'general',
}

export const CHANGE_GRADE_OPTIONS = [
  { value: ChangeGrade.MAJOR, label: '重大变更', color: 'red' },
  { value: ChangeGrade.GENERAL, label: '一般变更', color: 'blue' },
]

export enum ChangeDuration {
  PERMANENT = 'permanent',
  TEMPORARY = 'temporary',
  EMERGENCY = 'emergency',
}

export const CHANGE_DURATION_OPTIONS = [
  { value: ChangeDuration.PERMANENT, label: '永久性' },
  { value: ChangeDuration.TEMPORARY, label: '临时性' },
  { value: ChangeDuration.EMERGENCY, label: '紧急', color: 'red' },
]

export enum EhsChangeStatus {
  DRAFT = 'draft',
  UNDER_REVIEW = 'under_review',
  APPROVED = 'approved',
  REJECTED = 'rejected',
  IN_PROGRESS = 'in_progress',
  COMMISSIONED = 'commissioned',
  CLOSED = 'closed',
}

export const EHS_CHANGE_STATUS_OPTIONS = [
  { value: EhsChangeStatus.DRAFT, label: '草稿', color: 'default' },
  { value: EhsChangeStatus.UNDER_REVIEW, label: '审核中', color: 'processing' },
  { value: EhsChangeStatus.APPROVED, label: '已批准', color: 'green' },
  { value: EhsChangeStatus.REJECTED, label: '已驳回', color: 'red' },
  { value: EhsChangeStatus.IN_PROGRESS, label: '实施中', color: 'orange' },
  { value: EhsChangeStatus.COMMISSIONED, label: '已投用', color: 'cyan' },
  { value: EhsChangeStatus.CLOSED, label: '已关闭', color: 'default' },
]

export enum RiskLevel {
  LEVEL_1 = 'level_1',
  LEVEL_2 = 'level_2',
  LEVEL_3 = 'level_3',
  LEVEL_4 = 'level_4',
}

export const RISK_LEVEL_OPTIONS = [
  { value: RiskLevel.LEVEL_1, label: '一级/重大风险', color: 'red' },
  { value: RiskLevel.LEVEL_2, label: '二级/较大风险', color: 'orange' },
  { value: RiskLevel.LEVEL_3, label: '三级/一般风险', color: 'yellow' },
  { value: RiskLevel.LEVEL_4, label: '四级/低风险', color: 'blue' },
]

export enum RiskAssessmentMethod {
  LEC = 'LEC',
  LS = 'LS',
  JHA = 'JHA',
  HAZOP = 'HAZOP',
  FMEA = 'FMEA',
  SCL = 'SCL',
  PHA = 'PHA',
  LOPA = 'LOPA',
  OTHER = 'other',
}

export const RISK_ASSESSMENT_METHOD_OPTIONS = [
  { value: RiskAssessmentMethod.LEC, label: 'LEC评价法' },
  { value: RiskAssessmentMethod.LS, label: 'LS风险矩阵' },
  { value: RiskAssessmentMethod.JHA, label: 'JHA工作危害分析' },
  { value: RiskAssessmentMethod.HAZOP, label: 'HAZOP分析' },
  { value: RiskAssessmentMethod.FMEA, label: 'FMEA失效模式分析' },
  { value: RiskAssessmentMethod.SCL, label: 'SCL安全检查表' },
  { value: RiskAssessmentMethod.PHA, label: 'PHA预先危险性分析' },
  { value: RiskAssessmentMethod.LOPA, label: 'LOPA保护层分析' },
  { value: RiskAssessmentMethod.OTHER, label: '其他' },
]

export enum ApprovalDecision {
  PENDING = 'pending',
  APPROVED = 'approved',
  REJECTED = 'rejected',
}

export const APPROVAL_DECISION_OPTIONS = [
  { value: ApprovalDecision.PENDING, label: '待审批', color: 'default' },
  { value: ApprovalDecision.APPROVED, label: '同意', color: 'green' },
  { value: ApprovalDecision.REJECTED, label: '驳回', color: 'red' },
]

export enum ActionItemStatus {
  PENDING = 'pending',
  IN_PROGRESS = 'in_progress',
  COMPLETED = 'completed',
}

export const ACTION_ITEM_STATUS_OPTIONS = [
  { value: ActionItemStatus.PENDING, label: '待完成' },
  { value: ActionItemStatus.IN_PROGRESS, label: '进行中' },
  { value: ActionItemStatus.COMPLETED, label: '已完成' },
]

export enum PSSRResult {
  PASS = 'pass',
  FAIL = 'fail',
  NA = 'na',
}

export const PSSR_RESULT_OPTIONS = [
  { value: PSSRResult.PASS, label: '通过', color: 'green' },
  { value: PSSRResult.FAIL, label: '不通过', color: 'red' },
  { value: PSSRResult.NA, label: '不适用', color: 'default' },
]

// JSON sub-record interfaces
export type {
  EhsChange,
  EhsChangeFormData,
  EhsChangeQueryParams,
  RiskAssessmentItem,
  PSSRChecklistItem,
  ApprovalChainItem,
  ActionItem,
  VerificationData,
  ClosureData,
} from './contracts'
