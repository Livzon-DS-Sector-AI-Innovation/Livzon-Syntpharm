/**
 * RD Project 模块类型定义（绑定 OpenAPI Generated Types）
 */

import type { components } from '@/types/generated/schema'

export type RdProjectStage = 'initiation' | 'route_dev' | 'optimization' | 'pilot' | 'validation' | 'filing'
export type RdProjectStatus = 'initiation' | 'active' | 'completed' | 'on_hold' | 'terminated'
export type RdProjectPriority = 'low' | 'normal' | 'high' | 'urgent'
export type RdMilestoneType = 'gate_review' | 'decision' | 'achievement'
export type RdMilestoneDecision = 'go' | 'no_go' | 'hold' | 'conditional'
export type RdTrackType = 'impurity' | 'crystal_form' | 'stability' | 'quality_standard' | 'custom'
export type RdTrackStatus = 'active' | 'paused' | 'completed' | 'closed'
export type RdFindingType = 'identification' | 'classification' | 'control_strategy' | 'characterization'
export type RdFindingConfidence = 'preliminary' | 'confirmed' | 'final'

export type RdProject = components['schemas']['RdProjectResponse']
export type RdMilestone = components['schemas']['RdMilestoneResponse']
export type RdStageRecord = components['schemas']['RdStageRecordResponse']
export type RdResearchFinding = components['schemas']['RdResearchFindingResponse']
export type RdTrackConclusionVersion = components['schemas']['ConclusionVersionItem']
export type RdResearchTrack = components['schemas']['RdResearchTrackResponse'] & {
  findings?: RdResearchFinding[]
  conclusion_history?: RdTrackConclusionVersion[]
}

export type StageTransitionCheck = components['schemas']['StageTransitionCheckResult']
export type StageTransitionResult = components['schemas']['StageTransitionResult']

export const STAGE_LABELS: Record<RdProjectStage, string> = {
  initiation: '立项管理',
  route_dev: '打通路线',
  optimization: '工艺优化',
  pilot: '中试研究',
  validation: '工艺验证',
  filing: '注册申报',
}

export const STAGE_ORDER: RdProjectStage[] = ['initiation', 'route_dev', 'optimization', 'pilot', 'validation', 'filing']

/** 研发阶段选项（表单下拉与列表筛选共用，取值域与后端 current_stage 一致） */
export const STAGE_OPTIONS: { value: RdProjectStage; label: string }[] = STAGE_ORDER.map((value) => ({
  value,
  label: STAGE_LABELS[value],
}))

export const STATUS_LABELS: Record<RdProjectStatus, string> = {
  initiation: '未启动',
  active: '进行中',
  completed: '已完成',
  on_hold: '已暂停',
  terminated: '已终止',
}

/** 项目状态选项（表单下拉与列表筛选共用，取值域与后端 RdProjectStatus 一致） */
export const STATUS_OPTIONS: { value: RdProjectStatus; label: string }[] = (
  ['initiation', 'active', 'completed', 'on_hold', 'terminated'] as RdProjectStatus[]
).map((value) => ({ value, label: STATUS_LABELS[value] }))

export const TRACK_TYPE_LABELS: Record<RdTrackType, string> = {
  impurity: '杂质研究',
  crystal_form: '晶型研究',
  stability: '稳定性考察',
  quality_standard: '质量标准',
  custom: '其他',
}

// ===== 中试研究 / 工艺验证 / 申报资料 =====

export type RdPilotStudy = components['schemas']['RdPilotStudyResponse']
export type RdProcessValidation = components['schemas']['RdProcessValidationResponse']
export type RdRegistrationFiling = components['schemas']['RdRegistrationFilingResponse']

// ===== 阶段交付物类型 =====

export type RdDeliverableStatus = 'draft' | 'in_progress' | 'completed' | 'approved'
export type RdStageDeliverable = components['schemas']['RdStageDeliverableResponse']

// 18 种交付物类型配置（与后端 DELIVERABLE_TYPES 同步）
export const DELIVERABLE_TYPES: Record<RdProjectStage, { type: string; label: string }[]> = {
  initiation: [
    { type: 'literature_review', label: '技术调研报告' },
    { type: 'development_plan', label: '研发总方案' },
  ],
  route_dev: [
    { type: 'route_confirmation', label: '工艺路线确认报告' },
    { type: 'safety_assessment', label: '工艺安全评估报告' },
    { type: 'impurity_analysis', label: '理论杂质分析' },
  ],
  optimization: [
    { type: 'optimization_plan', label: '小试工艺优化方案' },
    { type: 'optimization_report', label: '小试工艺优化报告' },
    { type: 'scale_up_summary', label: '公斤级放大总结报告' },
  ],
  pilot: [
    { type: 'pilot_plan', label: '中试方案' },
    { type: 'pilot_report', label: '中试报告' },
    { type: 'supplier_development', label: '供应商开发报告' },
  ],
  validation: [
    { type: 'validation_plan', label: '工艺验证方案' },
    { type: 'validation_report', label: '工艺验证报告' },
    { type: 'cleaning_procedure', label: '清洁操作规程和记录' },
    { type: 'cleaning_validation', label: '清洁验证总结报告' },
  ],
  filing: [
    { type: 'structure_confirmation', label: '原料药结构确证报告' },
    { type: 'crystal_form_study', label: '晶型和粒度研究报告' },
    { type: 'impurity_study', label: '杂质研究报告' },
  ],
}

export const DELIVERABLE_STATUS_LABELS: Record<RdDeliverableStatus, string> = {
  draft: '草稿',
  in_progress: '编写中',
  completed: '已完成',
  approved: '已批准',
}

// ===== 实验记录类型 =====

export type RdExperimentType = 'reaction' | 'crystallization' | 'purification' | 'analysis' | 'stability' | 'other'
export type RdExperimentStatus = 'planned' | 'in_progress' | 'completed' | 'failed'
export type RdExperimentLog = components['schemas']['RdExperimentLogResponse']

export const EXPERIMENT_TYPE_LABELS: Record<RdExperimentType, string> = {
  reaction: '反应实验',
  crystallization: '结晶实验',
  purification: '纯化实验',
  analysis: '分析检测',
  stability: '稳定性实验',
  other: '其他',
}

export const EXPERIMENT_STATUS_LABELS: Record<RdExperimentStatus, string> = {
  planned: '计划中',
  in_progress: '进行中',
  completed: '已完成',
  failed: '失败',
}

// ===== 研发报告类型 =====

export type RdReportType = 'summary' | 'stage' | 'annual' | 'final' | 'custom'
export type RdReportStatus = 'draft' | 'in_progress' | 'reviewed' | 'approved'
export type RdReport = components['schemas']['RdReportResponse']

export const REPORT_TYPE_LABELS: Record<RdReportType, string> = {
  summary: '研发总结报告',
  stage: '阶段报告',
  annual: '年度报告',
  final: '结题报告',
  custom: '自定义报告',
}

export const REPORT_STATUS_LABELS: Record<RdReportStatus, string> = {
  draft: '草稿',
  in_progress: '编写中',
  reviewed: '已审核',
  approved: '已批准',
}

// ===== 立项申请类型 =====

export type RdReviewStatus = 'pending' | 'approved' | 'rejected'
export type RdApprovalStatus = 'pending' | 'approved' | 'rejected'
export type RdInitiation = components['schemas']['RdInitiationResponse']

export const REVIEW_STATUS_LABELS: Record<RdReviewStatus, string> = {
  pending: '待评审',
  approved: '已通过',
  rejected: '已驳回',
}

export const APPROVAL_STATUS_LABELS: Record<RdApprovalStatus, string> = {
  pending: '待批准',
  approved: '已批准',
  rejected: '已驳回',
}

// ===== 交付物模板类型 =====

export type RdDeliverableTemplate = components['schemas']['RdDeliverableTemplateResponse']

// ===== AI 报告生成类型 =====

export type RdReportGenerateRequest = components['schemas']['RdReportGenerateRequest']
export type RdReportGenerateResponse = components['schemas']['ResearchReportJobResult']
