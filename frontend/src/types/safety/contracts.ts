/**
 * Safety 模块 API 契约别名：全部派生自 @/types/generated/schema，禁止手写响应/请求类型。
 * 业务组件与 actions 统一从这里（经 @/types/safety）引用。
 */

import type { components } from '@/types/generated/schema'
import type { QueryOf } from './schema'

type Schemas = components['schemas']

// Response type aliases for safety module
export type HazardIdentificationApiResponse = Schemas['HazardIdentificationApiResponse']
export type RegulationRevisionApiResponse = Schemas['RegulationRevisionApiResponse']
export type HazardVerifyNotifyData = Schemas['HazardVerifyNotifyData']
export type HazardRectificationNotifyData = Schemas['HazardRectificationNotifyData']
export type RegulationContentUpdateData = Schemas['RegulationContentUpdateData']
export type HazardAiRunData = Schemas['HazardAiRunData']
export type HazardCategoryApiResponse = Schemas['HazardCategoryApiResponse']
export type DepartmentLeaderResponse = Schemas['DepartmentLeaderResponse']
export type DepartmentSafetyOfficerResponse = Schemas['DepartmentSafetyOfficerResponse']
export type VerifyMonitorRequest = Schemas['VerifyMonitorRequest']

// ============ Schema-derived request/response types ============

export type SafetyCheck = Schemas['SafetyCheckResponse']
export type SafetyCheckFormData = Schemas['SafetyCheckCreate']
export type SafetyCheckQueryParams = QueryOf<'/api/v1/safety/checks', 'get'>

export type Accident = Schemas['AccidentResponse']
export type AccidentFormData = Schemas['AccidentCreate']
export type AccidentQueryParams = QueryOf<'/api/v1/safety/accidents', 'get'>

export type Contractor = Schemas['ContractorResponse']
export type ContractorFormData = Schemas['ContractorCreate']
export type ContractorQueryParams = QueryOf<'/api/v1/safety/contractors', 'get'>
export type ContractorWorkRecord = Schemas['ContractorWorkRecordResponse']
export type ContractorWorkRecordFormData = Schemas['ContractorWorkRecordCreate']

export type SafetyTraining = Schemas['SafetyTrainingResponse']
export type SafetyTrainingFormData = Schemas['SafetyTrainingCreate']
export type SafetyTrainingQueryParams = QueryOf<'/api/v1/safety/trainings', 'get'>
export type TrainingRecord = Schemas['TrainingRecordResponse']
export type TrainingRecordFormData = Omit<Schemas['TrainingRecordCreate'], 'training_id'> & {
  training_id?: string
}

export type OperationRegulation = Schemas['OperationRegulationResponse']
export type OperationRegulationFormData = Schemas['OperationRegulationCreate']
export type OperationRegulationQueryParams = QueryOf<'/api/v1/safety/regulations', 'get'>

export type RegulationRevision = Schemas['RegulationRevisionResponse']
export type RegulationRevisionFormData = Schemas['RegulationRevisionCreate']
export type RegulationRevisionQueryParams = QueryOf<'/api/v1/safety/revisions', 'get'>

export type SpecialOperationPersonnel = Schemas['SpecialOperationPersonnelResponse']
export type SpecialOperationPersonnelFormData = Schemas['SpecialOperationPersonnelCreate']
export type SpecialOperationPersonnelQueryParams = QueryOf<'/api/v1/safety/special-operation-personnel', 'get'>

export type SpecialOperationPermit = Schemas['SpecialOperationPermitResponse']
export type SpecialOperationPermitFormData = Schemas['SpecialOperationPermitCreate']
export type SpecialOperationPermitQueryParams = QueryOf<'/api/v1/safety/special-operation-permits', 'get'>

export type SpecialOperationReport = Schemas['SpecialOperationReportResponse']
export type SpecialOperationReportFormData = Schemas['SpecialOperationReportCreate']
export type SpecialOperationReportQueryParams = QueryOf<'/api/v1/safety/special-operation-reports', 'get'>
export type SpecialOperationLedgerQueryParams = QueryOf<'/api/v1/safety/special-operation-ledger', 'get'>
export type SpecialOperationLedgerStats = Schemas['SpecialOperationLedgerStats']

export type DailyRiskReport = Schemas['DailyRiskReportResponse']
export type DailyRiskReportFormData = Schemas['DailyRiskReportCreate']
export type DailyRiskReportQueryParams = QueryOf<'/api/v1/safety/daily-risk-reports', 'get'>

export type EhsChange = Schemas['EhsChangeResponse']
export type EhsChangeFormData = Schemas['EhsChangeCreate']
export type EhsChangeQueryParams = QueryOf<'/api/v1/safety/ehs-changes', 'get'>

export type OhHazardMonitor = Schemas['OhHazardMonitorResponse']
export type OhHazardMonitorFormData = Schemas['OhHazardMonitorCreate']
export type OhHazardMonitorQueryParams = QueryOf<'/api/v1/safety/oh-hazard-monitors', 'get'>

export type OhHealthExam = Schemas['OhHealthExamResponse']
export type OhHealthExamFormData = Schemas['OhHealthExamCreate']
export type OhHealthExamQueryParams = QueryOf<'/api/v1/safety/oh-health-exams', 'get'>

export type SafetyKnowledgeArticle = Schemas['SafetyKnowledgeArticleResponse']
export type SafetyKnowledgeArticleFormData = Schemas['SafetyKnowledgeArticleCreate']
export type SafetyKnowledgeArticleQueryParams = QueryOf<'/api/v1/safety/knowledge-articles', 'get'>

export type AIWorkflowConfig = Schemas['AIWorkflowConfigResponse']
export type ScheduledTask = Schemas['ScheduledTaskResponse']
export type ScheduledTaskFormData = Schemas['ScheduledTaskCreate']
export type ScheduledTaskLog = Schemas['ScheduledTaskLogResponse']
export type CardPreviewRequest = Schemas['CardPreviewRequest']
export type DataSourceOption = Schemas['DataSourceOption']
export type FeishuChat = Schemas['FeishuChatItem']

export type HazardReport = Omit<Schemas['HazardReportResponse'], 'hazard_type' | 'hazard_level'> & {
  hazard_type: string
  hazard_level: string
}
export type HazardReportFormData = Partial<Schemas['HazardReportCreate']> & {
  overall_status?: string
  rectification_status?: string
}
export type HazardReportQueryParams = QueryOf<'/api/v1/safety/hazards', 'get'>
export type HazardStats = Schemas['HazardStatsResponse']
export type RectificationReplyRequest = Schemas['RectificationReplyRequest']
export type ConfirmCheckRequest = Schemas['ConfirmCheckRequest']
export type VerifyLevelRequest = Schemas['VerifyLevelRequest']

export type PptGenerateRequest = Schemas['PptGenerateRequest']

export type HazardRiskOption = Schemas['HazardRiskOption']
export type RiskAssessmentItem = Schemas['RiskAssessmentItem']
export type PSSRChecklistItem = Schemas['PSSRChecklistItem']
export type SubmitVerificationRequest = Schemas['SubmitVerificationRequest']
export type DetectionResultItem = Schemas['DetectionResultItem']
export type AbnormalityRecord = Schemas['AbnormalityRecordItem']
export type AbnormalityRecordItem = Schemas['AbnormalityRecordItem']
export type ExamResultItem = Schemas['ExamResultItem']
export type LedgerQueryParseData = Schemas['LedgerQueryParseData']

// JSON 子结构：OpenAPI 已提供具体模型
export type ContractSpecialOpPersonnel = Schemas['SpecialOpPersonnelItem']
export type ContractViolation = Schemas['ViolationItem']
export type ContractEvaluation = Schemas['EvaluationData']
export type ApprovalChainItem = Schemas['ApprovalChainItem']
export type ActionItem = Schemas['ActionItem']
export type VerificationData = Schemas['VerificationDataSchema']
export type ClosureData = Schemas['ClosureDataSchema']
export type ReferenceDocsValue = Schemas['ReferenceDocsValue']
export type WorkflowStepItem = Schemas['WorkflowStepItem']

export type CardPreviewResponse = Schemas['CardPreviewResponse']
export type HazardIdentificationRunScript = Schemas['HazardIdentificationRunScript']
export type LedgerExportRequest = Schemas['LedgerExportRequest']
export type SafetyEnumsData = Schemas['SafetyEnumsApiResponse']['data']
export type TrainingCertificateQueryParams = QueryOf<'/api/v1/safety/training-certificates', 'get'>
export type HazardLedgerStatsQueryParams = QueryOf<'/api/v1/safety/hazard-identifications/ledger-stats', 'get'>
export type HazardRiskOptionQueryParams = QueryOf<'/api/v1/safety/hazard-identifications/risk-options', 'get'>
export type AIWorkflowConfigQueryParams = QueryOf<'/api/v1/safety/ai-workflow-configs', 'get'>
export type ScheduledTaskQueryParams = QueryOf<'/api/v1/safety/scheduled-tasks', 'get'>

export type AIWorkflowConfigCreate = Schemas['AIWorkflowConfigCreate']
export type AIWorkflowConfigUpdate = Schemas['AIWorkflowConfigUpdate']
export type ScheduledTaskCreate = Schemas['ScheduledTaskCreate']
export type ScheduledTaskUpdate = Schemas['ScheduledTaskUpdate']

export type UpdateActionItemStatusRequest = Schemas['UpdateActionItemStatusRequest']
export type UpdateAbnormalityStatusRequest = Schemas['UpdateAbnormalityStatusRequest']
