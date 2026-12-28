import type { HttpHandler } from 'msw'
import type { components } from '@/types/generated/schema'
import { mockTypedGet, type RequestRecorder } from '../../utils/typed-msw'

export type HazardReportSchema = components['schemas']['HazardReportResponse']
export type HazardStatsSchema = components['schemas']['HazardStatsResponse']
export type HazardCategorySchema = components['schemas']['HazardCategoryResponse']
export type DepartmentLeaderSchema = components['schemas']['DepartmentLeaderResponse']
export type DepartmentSafetyOfficerSchema = components['schemas']['DepartmentSafetyOfficerResponse']
export type AccidentSchema = components['schemas']['AccidentResponse']
export type SafetyCheckSchema = components['schemas']['SafetyCheckResponse']
export type ContractorSchema = components['schemas']['ContractorResponse']
export type ContractorWorkRecordSchema = components['schemas']['ContractorWorkRecordResponse']
export type EhsChangeSchema = components['schemas']['EhsChangeResponse']
export type KnowledgeArticleSchema = components['schemas']['SafetyKnowledgeArticleResponse']
export type PptHistoryDataSchema = components['schemas']['SafetyKnowledgePptHistoryData']
export type OhHazardMonitorSchema = components['schemas']['OhHazardMonitorResponse']
export type OhHealthExamSchema = components['schemas']['OhHealthExamResponse']
export type SafetyTrainingSchema = components['schemas']['SafetyTrainingResponse']
export type TrainingRecordSchema = components['schemas']['TrainingRecordResponse']
export type OperationRegulationSchema = components['schemas']['OperationRegulationResponse']
export type RegulationRevisionSchema = components['schemas']['RegulationRevisionResponse']
export type RegulationStagesSchema = components['schemas']['RegulationStagesResponse']
export type WorkActivityHazardSchema = components['schemas']['WorkActivityHazardResponse']
export type EquipmentFacilityHazardSchema = components['schemas']['EquipmentFacilityHazardResponse']
export type RiskGradingOptionsSchema = components['schemas']['RiskGradingOptions']
export type DailyRiskReportSchema = components['schemas']['DailyRiskReportResponse']
export type HazardRiskOptionSchema = components['schemas']['HazardRiskOption']
export type SpecialOperationReportSchema = components['schemas']['SpecialOperationReportResponse']
export type SpecialOperationLedgerStatsSchema = components['schemas']['SpecialOperationLedgerStats']
export type SpecialOperationPersonnelSchema = components['schemas']['SpecialOperationPersonnelResponse']
export type SpecialOperationPermitSchema = components['schemas']['SpecialOperationPermitResponse']
export type AIWorkflowConfigSchema = components['schemas']['AIWorkflowConfigResponse']
export type ScheduledTaskSchema = components['schemas']['ScheduledTaskResponse']
export type ScheduledTaskLogSchema = components['schemas']['ScheduledTaskLogResponse']
export type DataSourceOptionSchema = components['schemas']['DataSourceOption']
export type FeishuChatSchema = components['schemas']['FeishuChatItem']
export type DirectoryDepartmentSchema = components['schemas']['DirectoryDepartmentNode']

export function buildHazardReport(overrides?: Partial<HazardReportSchema>): HazardReportSchema {
  return {
    id: 'haz-001',
    hazard_no: 'HZ-2026-001',
    inspection_name: '一车间月度安全巡检',
    inspection_category: '日常检查',
    hazard_type: 'unsafe_condition',
    hazard_level: 'serious',
    hazard_category: '机械防护',
    description: '离心机皮带防护罩螺栓松动缺失',
    discovered_by: 'user-inspector-1',
    discovered_by_name: '张安全',
    discovered_at: '2026-12-10T09:00:00Z',
    department: '一车间',
    safety_officer_id: 'user-officer-1',
    safety_officer_name: '李安环',
    rectification_responsible_person: 'user-resp-1',
    rectification_responsible_person_name: '王班长',
    rectification_responsible_person_ids: ['user-resp-1'],
    rectification_responsible_person_names: '王班长',
    rectification_progress_note: '备件已领用，待停机安装',
    capa_measures: '增设防松螺母并纳入点检表',
    rectification_reply: '已完成防护罩紧固与点检复核',
    deadline: '2026-12-25',
    rectification_status: 'in_progress',
    status: 'in_progress',
    verify_level_1_status: 'pending',
    verify_level_2_status: 'pending',
    verify_level_3_status: 'pending',
    ai_node_progress: 'completed',
    overall_status: 'in_progress',
    script1_review_status: 'approved',
    script2_review_status: 'approved',
    ai_review_status: 'approved',
    ai_generated: false,
    created_at: '2026-12-10T09:05:00Z',
    updated_at: '2026-12-12T10:00:00Z',
    ...overrides,
  }
}

export function buildHazardStats(overrides?: Partial<HazardStatsSchema>): HazardStatsSchema {
  return {
    total: 18,
    pending_review: 2,
    pending: 4,
    in_progress: 5,
    replied: 3,
    verifying: 1,
    rejected: 1,
    closed: 5,
    overdue: 2,
    ...overrides,
  }
}

export function buildHazardCategory(overrides?: Partial<HazardCategorySchema>): HazardCategorySchema {
  return {
    id: 'cat-001',
    name: '机械防护',
    sort_order: 1,
    is_builtin: true,
    ...overrides,
  }
}

export function buildAccident(overrides?: Partial<AccidentSchema>): AccidentSchema {
  return {
    id: 'acc-001',
    accident_no: 'ACC-2026-001',
    accident_type: 'near_miss',
    accident_level: 'general',
    happened_at: '2026-12-08T14:30:00Z',
    location: '二车间溶剂回收区',
    department: '二车间',
    description: '管道法兰轻微渗漏，已紧急切断阀门处置',
    reported_by: '赵巡检',
    reported_at: '2026-12-08T14:45:00Z',
    status: 'reported',
    created_at: '2026-12-08T14:50:00Z',
    updated_at: '2026-12-08T15:00:00Z',
    ...overrides,
  }
}

export function buildSafetyCheck(overrides?: Partial<SafetyCheckSchema>): SafetyCheckSchema {
  return {
    id: 'chk-001',
    check_no: 'CHK-2026-001',
    check_type: 'special',
    check_date: '2026-12-11T08:30:00Z',
    inspector_name: '陈检查',
    department: '动力车间',
    location: '锅炉房东侧',
    result: 'qualified',
    rectification_required: false,
    inspector_confirmed: true,
    safety_officer_confirmed: false,
    status: 'reviewed',
    created_at: '2026-12-11T09:00:00Z',
    updated_at: '2026-12-11T10:00:00Z',
    ...overrides,
  }
}

export function buildContractor(overrides?: Partial<ContractorSchema>): ContractorSchema {
  return {
    id: 'con-001',
    contractor_no: 'CON-2026-001',
    company_name: '珠海精工安装工程有限公司',
    contact_person: '周经理',
    contact_phone: '13800001111',
    qualification_type: 'installation',
    qualification_level: 'grade_a',
    training_status: 'passed',
    safety_performance_score: 94,
    blacklisted: false,
    status: 'active',
    created_at: '2026-12-01T08:00:00Z',
    updated_at: '2026-12-10T08:00:00Z',
    ...overrides,
  }
}

export function buildContractorWorkRecord(
  overrides?: Partial<ContractorWorkRecordSchema>,
): ContractorWorkRecordSchema {
  return {
    id: 'cwr-001',
    contractor_id: 'con-001',
    work_content: '三车间冷凝器管道保温施工',
    work_location: '三车间二层平台',
    planned_start: '2026-12-15T08:00:00Z',
    planned_end: '2026-12-18T17:00:00Z',
    safety_briefing_done: true,
    status: 'in_progress',
    created_at: '2026-12-14T10:00:00Z',
    updated_at: '2026-12-15T08:30:00Z',
    ...overrides,
  }
}

export function buildEhsChange(overrides?: Partial<EhsChangeSchema>): EhsChangeSchema {
  return {
    id: 'moc-001',
    change_no: 'MOC-2026-001',
    title: '合成一车间反应釜惰性气体保护改造',
    change_type: 'process',
    change_grade: 'major',
    change_duration: 'permanent',
    department: '合成一车间',
    applicant_id: 'user-applicant-1',
    status: 'under_review',
    created_at: '2026-12-05T09:00:00Z',
    updated_at: '2026-12-10T11:00:00Z',
    ...overrides,
  }
}

export function buildKnowledgeArticle(
  overrides?: Partial<KnowledgeArticleSchema>,
): KnowledgeArticleSchema {
  return {
    id: 'kb-001',
    title: '危险化学品企业特殊作业安全规范 GB 30871-2022',
    category: 'standards',
    content: '特殊作业许可、气体分析与监护人职责要求',
    summary: '涵盖八大特殊作业审批、检测与监护全流程要求',
    tags: 'GB30871,特殊作业',
    author: 'EHS法规组',
    status: 'published',
    view_count: 128,
    version: 2,
    created_at: '2026-12-01T08:00:00Z',
    updated_at: '2026-12-12T08:00:00Z',
    ...overrides,
  }
}

export function buildOhHazardMonitor(
  overrides?: Partial<OhHazardMonitorSchema>,
): OhHazardMonitorSchema {
  return {
    id: 'ohm-001',
    monitor_no: 'OHM-2026-001',
    workplace: '精烘包车间',
    location: '洁净区离心岗位',
    detection_type: 'periodic',
    detection_agency: '广东省职防院',
    detection_date: '2026-12-09T09:00:00Z',
    inspector_name: '林检测',
    status: 'completed',
    created_at: '2026-12-09T10:00:00Z',
    updated_at: '2026-12-10T10:00:00Z',
    ...overrides,
  }
}

export function buildOhHealthExam(overrides?: Partial<OhHealthExamSchema>): OhHealthExamSchema {
  return {
    id: 'ohe-001',
    exam_no: 'OHE-2026-001',
    employee_name: '吴操作',
    department: '精烘包车间',
    job_position: '离心操作工',
    exam_type: 'on_job',
    exam_date: '2026-12-07T08:30:00Z',
    exam_agency: '珠海市职业病防治院',
    overall_conclusion: 'normal',
    status: 'completed',
    created_at: '2026-12-07T12:00:00Z',
    updated_at: '2026-12-08T12:00:00Z',
    ...overrides,
  }
}

export function buildSafetyTraining(overrides?: Partial<SafetyTrainingSchema>): SafetyTrainingSchema {
  return {
    id: 'trn-001',
    training_no: 'TRN-2026-001',
    training_name: '2026年度受限空间应急演练专项培训',
    training_type: 'special',
    training_mode: 'offline',
    training_level: 'company',
    trainer_name: '钱教官',
    training_date: '2026-12-14T14:00:00Z',
    duration_hours: 4,
    department: '安全环保部',
    exam_passing_score: 80,
    status: 'in_progress',
    created_at: '2026-12-01T08:00:00Z',
    updated_at: '2026-12-14T14:30:00Z',
    ...overrides,
  }
}

export function buildTrainingRecord(overrides?: Partial<TrainingRecordSchema>): TrainingRecordSchema {
  return {
    id: 'tr-001',
    training_id: 'trn-001',
    employee_name: '冯学员',
    department: '合成二车间',
    position: '班长',
    attendance: true,
    score: 92,
    passed: true,
    certificate_no: 'CERT-2026-088',
    certificate_expiry: '2026-12-30T00:00:00Z',
    certificate_status: 'expiring_soon',
    created_at: '2026-12-14T16:00:00Z',
    updated_at: '2026-12-14T16:00:00Z',
    ...overrides,
  }
}

export function buildOperationRegulation(
  overrides?: Partial<OperationRegulationSchema>,
): OperationRegulationSchema {
  return {
    id: 'reg-001',
    regulation_no: 'SOP-AQ-001',
    regulation_name: '加氢反应釜安全操作规程',
    position: '加氢操作岗',
    status: 'reviewed',
    content: '# 1. 目的\n规范加氢反应釜安全操作。\n# 2. 岗位安全管理职责\n操作工执行巡检。',
    created_at: '2026-11-20T08:00:00Z',
    updated_at: '2026-12-10T09:00:00Z',
    ...overrides,
  }
}

export function buildRegulationRevision(
  overrides?: Partial<RegulationRevisionSchema>,
): RegulationRevisionSchema {
  return {
    id: 'rev-001',
    revision_no: 'REV-2026-001',
    regulation_id: 'reg-001',
    regulation_name: '加氢反应釜安全操作规程',
    revision_time: '2026-12-12T10:00:00Z',
    revision_type: 'manual',
    revision_scope: 'minor',
    review_opinion: 'pending',
    reviser_name: '卫工程师',
    created_at: '2026-12-12T10:00:00Z',
    updated_at: '2026-12-12T10:00:00Z',
    ...overrides,
  }
}

export function buildWorkActivityHazard(
  overrides?: Partial<WorkActivityHazardSchema>,
): WorkActivityHazardSchema {
  return {
    id: 'wah-001',
    position_location: '101车间反应岗',
    area_activity: '反应釜投料作业',
    hazard_name_or_event: '甲苯挥发遇静电闪燃',
    possible_harm: '火灾、灼烫及中毒窒息',
    hazard_type: '火灾爆炸',
    likelihood_l: '3',
    exposure_e: '6',
    consequence_c: '15',
    risk_value_d: '270',
    evaluation_grade: 2,
    evaluation_grade_label: '2级',
    control_measures: ['engineering', 'ppe'],
    residual_risk: 'level_3',
    residual_risk_label: '三级（一般风险）',
    control_level: '一车间',
    execution_level: 'workshop',
    created_at: '2026-12-01T08:00:00Z',
    updated_at: '2026-12-10T08:00:00Z',
    ...overrides,
  }
}

export function buildEquipmentFacilityHazard(
  overrides?: Partial<EquipmentFacilityHazardSchema>,
): EquipmentFacilityHazardSchema {
  return {
    id: 'efh-001',
    equipment_facility_tag: 'R-101 搪玻璃反应釜',
    inspection_item: '安全阀及爆破片完整性检查',
    inspection_standard: '在检定有效期内，铅封完好无泄漏',
    nonconformity_consequence: '超压泄放失效导致容器破裂',
    likelihood_l: 3,
    severity_s: 'C',
    risk_evaluation_r: 12,
    evaluation_grade: 2,
    evaluation_grade_label: '二级',
    current_control_measures: ['periodic_inspection'],
    improvement_measures: ['interlock_alarm'],
    residual_risk: 'level_3',
    residual_risk_label: '三级（一般风险）',
    control_level: '一车间',
    execution_level: 'workshop',
    remarks: '年度定检重点项',
    created_at: '2026-12-01T08:00:00Z',
    updated_at: '2026-12-10T08:00:00Z',
    ...overrides,
  }
}

export function buildRiskGradingOptions(
  overrides?: Partial<RiskGradingOptionsSchema>,
): RiskGradingOptionsSchema {
  return {
    departments: ['一车间', '二车间'],
    control_measures: [
      { value: 'engineering', label: '工程技术措施' },
      { value: 'ppe', label: '个体防护措施' },
    ],
    equipment_measures: [
      { value: 'periodic_inspection', label: '定期校验与巡检' },
      { value: 'interlock_alarm', label: '联锁报警保护' },
    ],
    residual_risks: [
      { value: 'level_1', label: '一级（重大风险）' },
      { value: 'level_2', label: '二级（较大风险）' },
      { value: 'level_3', label: '三级（一般风险）' },
    ],
    work_activity_execution_levels: [
      { value: 'workshop', label: '车间级' },
      { value: 'team', label: '班组级' },
    ],
    equipment_execution_levels: [
      { value: 'workshop', label: '车间、部门' },
      { value: 'team', label: '班组长' },
    ],
    likelihood_levels: [1, 2, 3, 4, 5],
    severity_levels: ['A', 'B', 'C', 'D', 'E'],
    safety_risk_matrix: {
      '3': [3, 6, 12, 15, 18],
    },
    grade_thresholds: [
      { grade: 1, lower_bound: '320' },
      { grade: 2, lower_bound: '160' },
      { grade: 3, lower_bound: '70' },
    ],
    equipment_grade_bands: [
      { grade: 1, label: '一级', min_r: 20 },
      { grade: 2, label: '二级', min_r: 12 },
      { grade: 3, label: '三级', min_r: 6 },
    ],
    likelihood_range: { min: '0.1', max: '10' },
    exposure_range: { min: '0.5', max: '10' },
    consequence_range: { min: '1', max: '100' },
    min_risk_value: '20',
    ...overrides,
  }
}

export function buildDailyRiskReport(
  overrides?: Partial<DailyRiskReportSchema>,
): DailyRiskReportSchema {
  return {
    id: 'drr-001',
    report_no: 'DRR-2026-001',
    report_date: '2026-12-22',
    report_type: 'regular',
    department: '合成一车间',
    location: '溶媒罐区北侧',
    operation_description: '离心机清洗与氮气置换作业',
    risk_level: '二级',
    responsible_person: '蒋主管',
    applicant_name: '蒋主管',
    operator_count: 3,
    planned_start_time: '2026-12-22T09:00:00Z',
    planned_end_time: '2026-12-22T12:00:00Z',
    status: 'submitted',
    created_at: '2026-12-22T07:30:00Z',
    updated_at: '2026-12-22T08:00:00Z',
    ...overrides,
  }
}

export function buildSpecialOperationReport(
  overrides?: Partial<SpecialOperationReportSchema>,
): SpecialOperationReportSchema {
  return {
    id: 'sor-001',
    report_no: 'SOR-2026-001',
    operation_type: 'hot_work',
    operation_level: 'grade1',
    department: '维修车间',
    location: '公用工程管廊 3 号位',
    work_description: '蒸汽支管法兰氩弧焊补焊作业',
    risk_level: '二级',
    work_leader_name: '沈师傅',
    guardian_name: '韩监护',
    is_critical: true,
    planned_start_time: '2026-12-22T08:30:00Z',
    planned_end_time: '2026-12-22T16:30:00Z',
    status: 'approved',
    created_at: '2026-12-21T16:00:00Z',
    updated_at: '2026-12-22T07:00:00Z',
    ...overrides,
  }
}

export function buildSpecialOperationPersonnel(
  overrides?: Partial<SpecialOperationPersonnelSchema>,
): SpecialOperationPersonnelSchema {
  return {
    id: 'sop-001',
    personnel_no: 'SP-001',
    name: '杨焊工',
    department: '维修车间',
    certificate_type: 'hot_work',
    certificate_number: 'TZ-2026-9901',
    issuing_authority: '广东省应急管理厅',
    issue_date: '2024-05-01',
    expiry_date: '2027-05-01',
    status: 'active',
    created_at: '2026-10-01T08:00:00Z',
    updated_at: '2026-12-01T08:00:00Z',
    ...overrides,
  }
}

export function buildSpecialOperationPermit(
  overrides?: Partial<SpecialOperationPermitSchema>,
): SpecialOperationPermitSchema {
  return {
    id: 'prm-001',
    permit_no: 'PRM-2026-001',
    operation_type: 'confined_space',
    operation_level: 'special',
    location: '废水调节池 2 号井',
    work_description: '池底淤泥清理作业',
    safety_briefing_confirmed: true,
    status: 'approved',
    created_at: '2026-12-20T08:00:00Z',
    updated_at: '2026-12-21T08:00:00Z',
    ...overrides,
  }
}

export function buildAIWorkflowConfig(
  overrides?: Partial<AIWorkflowConfigSchema>,
): AIWorkflowConfigSchema {
  return {
    id: 'wf-001',
    module_code: 'hazard',
    workflow_name: '隐患智能分析工作流',
    workflow_description: '自动判定重大隐患并生成整改建议',
    trigger_event: '隐患登记提交后自动触发',
    is_enabled: true,
    script_configs: [],
    sort_order: 1,
    notes: '默认启用',
    created_at: '2026-11-01T08:00:00Z',
    updated_at: '2026-12-01T08:00:00Z',
    ...overrides,
  }
}

export function buildScheduledTask(overrides?: Partial<ScheduledTaskSchema>): ScheduledTaskSchema {
  return {
    id: 'task-001',
    name: '每日安全风险简报推送',
    description: '每天早班前推送当日隐患与特殊作业汇总',
    cron_expression: '0 8 * * *',
    cron_desc: '每天上午 8 点',
    feishu_chat_id: 'oc_safety_daily',
    feishu_chat_name: 'EHS安全管理群',
    header_color: 'blue',
    data_sources: [{ key: 'hazards', label: '未关闭隐患', enabled: true }],
    card_template: '**每日安全简报**\n- 未关闭隐患: {{ hazards }}',
    is_enabled: true,
    last_run_at: '2026-12-22T00:00:00Z',
    last_run_status: 'success',
    last_error: null,
    next_run_at: '2026-12-23T00:00:00Z',
    created_at: '2026-11-01T08:00:00Z',
    updated_at: '2026-12-22T00:00:00Z',
    ...overrides,
  }
}

export function buildScheduledTaskLog(
  overrides?: Partial<ScheduledTaskLogSchema>,
): ScheduledTaskLogSchema {
  return {
    id: 'log-001',
    task_id: 'task-001',
    started_at: '2026-12-22T00:00:00Z',
    completed_at: '2026-12-22T00:00:02Z',
    status: 'success',
    data_snapshot: { hazards: 4 },
    card_content: '简报已发送',
    feishu_msg_id: 'om_msg_001',
    error_message: null,
    duration_ms: 1850,
    created_at: '2026-12-22T00:00:02Z',
    ...overrides,
  }
}

export interface SafetyMockOptions {
  hazards?: HazardReportSchema[]
  hazardsTotal?: number
  hazardDetail?: HazardReportSchema
  hazardStats?: HazardStatsSchema
  hazardCategories?: HazardCategorySchema[]
  departmentLeader?: DepartmentLeaderSchema
  departmentSafetyOfficer?: DepartmentSafetyOfficerSchema
  accidents?: AccidentSchema[]
  accidentsTotal?: number
  checks?: SafetyCheckSchema[]
  checksTotal?: number
  contractors?: ContractorSchema[]
  contractorsTotal?: number
  contractorWorkRecords?: ContractorWorkRecordSchema[]
  ehsChanges?: EhsChangeSchema[]
  ehsChangesTotal?: number
  knowledgeArticles?: KnowledgeArticleSchema[]
  knowledgeArticlesTotal?: number
  pptHistory?: PptHistoryDataSchema
  ohMonitors?: OhHazardMonitorSchema[]
  ohMonitorsTotal?: number
  ohExams?: OhHealthExamSchema[]
  ohExamsTotal?: number
  trainings?: SafetyTrainingSchema[]
  trainingsTotal?: number
  trainingRecords?: TrainingRecordSchema[]
  trainingCertificates?: TrainingRecordSchema[]
  trainingCertificatesTotal?: number
  expiringCertificates?: TrainingRecordSchema[]
  regulations?: OperationRegulationSchema[]
  regulationsTotal?: number
  regulationDetail?: OperationRegulationSchema
  regulationStages?: RegulationStagesSchema
  revisions?: RegulationRevisionSchema[]
  revisionsTotal?: number
  workActivityHazards?: WorkActivityHazardSchema[]
  workActivityHazardsTotal?: number
  equipmentFacilityHazards?: EquipmentFacilityHazardSchema[]
  equipmentFacilityHazardsTotal?: number
  riskGradingOptions?: RiskGradingOptionsSchema
  dailyRiskReports?: DailyRiskReportSchema[]
  dailyRiskReportsTotal?: number
  hazardRiskOptions?: HazardRiskOptionSchema[]
  specialOperationReports?: SpecialOperationReportSchema[]
  specialOperationReportsTotal?: number
  specialOperationLedgerStats?: SpecialOperationLedgerStatsSchema[]
  specialOperationPersonnel?: SpecialOperationPersonnelSchema[]
  specialOperationPersonnelTotal?: number
  specialOperationPermits?: SpecialOperationPermitSchema[]
  aiWorkflowConfigs?: AIWorkflowConfigSchema[]
  scheduledTasks?: ScheduledTaskSchema[]
  scheduledTasksTotal?: number
  scheduledTaskDetail?: ScheduledTaskSchema | null
  scheduledTaskLogs?: ScheduledTaskLogSchema[]
  dataSourceOptions?: DataSourceOptionSchema[]
  feishuChats?: FeishuChatSchema[]
  directoryDepartments?: DirectoryDepartmentSchema[]
}

/** 安全管理（safety）模块类型化 MSW handlers。静态路由均排在参数化路由之前。 */
export function createSafetyHandlers(
  recorder?: RequestRecorder,
  options: SafetyMockOptions = {},
): HttpHandler[] {
  const hazards = options.hazards ?? [buildHazardReport()]
  const hazardDetail = options.hazardDetail ?? hazards[0] ?? buildHazardReport()
  const hazardStats = options.hazardStats ?? buildHazardStats()
  const hazardCategories = options.hazardCategories ?? [buildHazardCategory()]
  const accidents = options.accidents ?? [buildAccident()]
  const checks = options.checks ?? [buildSafetyCheck()]
  const contractors = options.contractors ?? [buildContractor()]
  const contractorWorkRecords = options.contractorWorkRecords ?? [buildContractorWorkRecord()]
  const ehsChanges = options.ehsChanges ?? [buildEhsChange()]
  const knowledgeArticles = options.knowledgeArticles ?? [buildKnowledgeArticle()]
  const ohMonitors = options.ohMonitors ?? [buildOhHazardMonitor()]
  const ohExams = options.ohExams ?? [buildOhHealthExam()]
  const trainings = options.trainings ?? [buildSafetyTraining()]
  const trainingRecords = options.trainingRecords ?? [buildTrainingRecord()]
  const trainingCertificates = options.trainingCertificates ?? [buildTrainingRecord()]
  const expiringCertificates = options.expiringCertificates ?? [buildTrainingRecord()]
  const regulations = options.regulations ?? [buildOperationRegulation()]
  const regulationDetail = options.regulationDetail ?? regulations[0] ?? buildOperationRegulation()
  const revisions = options.revisions ?? [buildRegulationRevision()]
  const workActivityHazards = options.workActivityHazards ?? [buildWorkActivityHazard()]
  const equipmentFacilityHazards = options.equipmentFacilityHazards ?? [
    buildEquipmentFacilityHazard(),
  ]
  const riskGradingOptions = options.riskGradingOptions ?? buildRiskGradingOptions()
  const dailyRiskReports = options.dailyRiskReports ?? [buildDailyRiskReport()]
  const hazardRiskOptions: HazardRiskOptionSchema[] = options.hazardRiskOptions ?? [
    {
      id: 'hro-001',
      hazard_id_no: 'HI-2026-001',
      department: '合成一车间',
      position: '反应岗',
      production_step: '投料置换',
      inherent_risk_level: '二级',
    },
  ]
  const specialOperationReports = options.specialOperationReports ?? [buildSpecialOperationReport()]
  const specialOperationLedgerStats: SpecialOperationLedgerStatsSchema[] =
    options.specialOperationLedgerStats ?? [
      { operation_type: 'hot_work', count: 6, critical_count: 2 },
      { operation_type: 'confined_space', count: 3, critical_count: 1 },
    ]
  const specialOperationPersonnel = options.specialOperationPersonnel ?? [
    buildSpecialOperationPersonnel(),
  ]
  const specialOperationPermits = options.specialOperationPermits ?? [buildSpecialOperationPermit()]
  const aiWorkflowConfigs = options.aiWorkflowConfigs ?? [buildAIWorkflowConfig()]
  const scheduledTasks = options.scheduledTasks ?? [buildScheduledTask()]
  const scheduledTaskDetail =
    options.scheduledTaskDetail !== undefined
      ? options.scheduledTaskDetail
      : (scheduledTasks[0] ?? buildScheduledTask())
  const scheduledTaskLogs = options.scheduledTaskLogs ?? [buildScheduledTaskLog()]
  const dataSourceOptions: DataSourceOptionSchema[] = options.dataSourceOptions ?? [
    {
      key: 'hazards',
      label: '未关闭隐患',
      description: '统计当前未关闭的隐患数量',
      default_enabled: true,
    },
    {
      key: 'special_ops',
      label: '当日特殊作业',
      description: '汇总当日计划执行的八大特殊作业',
      default_enabled: false,
    },
  ]
  const feishuChats: FeishuChatSchema[] = options.feishuChats ?? [
    { chat_id: 'oc_safety_daily', name: 'EHS安全管理群' },
    { chat_id: 'oc_workshop_1', name: '合成一车间群' },
  ]
  const directoryDepartments: DirectoryDepartmentSchema[] = options.directoryDepartments ?? [
    {
      id: 'dept-1',
      code: 'WS01',
      name: '一车间',
      level: 1,
      order: 1,
      path_names: ['丽珠合成制药', '一车间'],
      children: [],
    },
  ]

  return [
    // ── HR 部门树（风控台账筛选依赖） ──
    mockTypedGet(
      '/api/v1/hr/directory/departments',
      () => ({
        code: 200,
        message: 'success',
        data: { items: directoryDepartments },
      }),
      recorder,
    ),

    // ── 隐患台账（静态路由在前） ──
    mockTypedGet(
      '/api/v1/safety/hazards/stats',
      () => ({
        code: 200,
        message: 'success',
        data: hazardStats,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/hazards/department-leader',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: options.departmentLeader ?? {
          department: url.searchParams.get('department_name') || '一车间',
          leader_id: 'user-leader-1',
          leader_name: '郑主任',
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/hazards/department-safety-officer',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: options.departmentSafetyOfficer ?? {
          department: url.searchParams.get('department_name') || '一车间',
          safety_officer_id: 'user-officer-1',
          safety_officer_name: '李安环',
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/hazards',
      () => ({
        code: 200,
        message: 'success',
        data: hazards,
        meta: { page: 1, page_size: 20, total: options.hazardsTotal ?? hazards.length },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/hazards/{hazard_id}',
      () => ({
        code: 200,
        message: 'success',
        data: hazardDetail,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/hazard-categories',
      () => ({
        code: 200,
        message: 'success',
        data: hazardCategories,
      }),
      recorder,
    ),

    // ── 事故 / 安全检查 / 承包商 / EHS 变更 ──
    mockTypedGet(
      '/api/v1/safety/accidents',
      () => ({
        code: 200,
        message: 'success',
        data: accidents,
        meta: { page: 1, page_size: 20, total: options.accidentsTotal ?? accidents.length },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/accidents/{accident_id}',
      () => ({
        code: 200,
        message: 'success',
        data: accidents[0] ?? buildAccident(),
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/checks',
      () => ({
        code: 200,
        message: 'success',
        data: checks,
        meta: { page: 1, page_size: 20, total: options.checksTotal ?? checks.length },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/checks/{check_id}',
      () => ({
        code: 200,
        message: 'success',
        data: checks[0] ?? buildSafetyCheck(),
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/contractors/{contractor_id}/work-records',
      () => ({
        code: 200,
        message: 'success',
        data: contractorWorkRecords,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/contractors',
      () => ({
        code: 200,
        message: 'success',
        data: contractors,
        meta: { page: 1, page_size: 20, total: options.contractorsTotal ?? contractors.length },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/contractors/{contractor_id}',
      () => ({
        code: 200,
        message: 'success',
        data: contractors[0] ?? buildContractor(),
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/ehs-changes',
      () => ({
        code: 200,
        message: 'success',
        data: ehsChanges,
        meta: { page: 1, page_size: 20, total: options.ehsChangesTotal ?? ehsChanges.length },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/ehs-changes/{change_id}',
      () => ({
        code: 200,
        message: 'success',
        data: ehsChanges[0] ?? buildEhsChange(),
      }),
      recorder,
    ),

    // ── 知识库 / 职业健康 / 培训与证书 ──
    mockTypedGet(
      '/api/v1/safety/knowledge-articles/{article_id}/ppt-history',
      () => ({
        code: 200,
        message: 'success',
        data: options.pptHistory ?? { records: [], total: 0 },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/knowledge-articles',
      () => ({
        code: 200,
        message: 'success',
        data: knowledgeArticles,
        meta: {
          page: 1,
          page_size: 200,
          total: options.knowledgeArticlesTotal ?? knowledgeArticles.length,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/knowledge-articles/{article_id}',
      () => ({
        code: 200,
        message: 'success',
        data: knowledgeArticles[0] ?? buildKnowledgeArticle(),
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/oh-hazard-monitors',
      () => ({
        code: 200,
        message: 'success',
        data: ohMonitors,
        meta: { page: 1, page_size: 20, total: options.ohMonitorsTotal ?? ohMonitors.length },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/oh-hazard-monitors/{monitor_id}',
      () => ({
        code: 200,
        message: 'success',
        data: ohMonitors[0] ?? buildOhHazardMonitor(),
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/oh-health-exams',
      () => ({
        code: 200,
        message: 'success',
        data: ohExams,
        meta: { page: 1, page_size: 20, total: options.ohExamsTotal ?? ohExams.length },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/oh-health-exams/{exam_id}',
      () => ({
        code: 200,
        message: 'success',
        data: ohExams[0] ?? buildOhHealthExam(),
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/training-certificates/expiring',
      () => ({
        code: 200,
        message: 'success',
        data: expiringCertificates,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/training-certificates',
      () => ({
        code: 200,
        message: 'success',
        data: trainingCertificates,
        meta: {
          page: 1,
          page_size: 20,
          total: options.trainingCertificatesTotal ?? trainingCertificates.length,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/trainings/{training_id}/records',
      () => ({
        code: 200,
        message: 'success',
        data: trainingRecords,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/trainings',
      () => ({
        code: 200,
        message: 'success',
        data: trainings,
        meta: { page: 1, page_size: 20, total: options.trainingsTotal ?? trainings.length },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/trainings/{training_id}',
      () => ({
        code: 200,
        message: 'success',
        data: trainings[0] ?? buildSafetyTraining(),
      }),
      recorder,
    ),

    // ── 安全操作规程与修订 ──
    mockTypedGet(
      '/api/v1/safety/regulations/{regulation_id}/stages',
      ({ params }) => ({
        code: 200,
        message: 'success',
        data: options.regulationStages ?? {
          regulation_id: String(params.regulation_id ?? 'reg-001'),
          regulation_name: regulationDetail.regulation_name,
          stages: [{ stage_name: '投料阶段', safety_count: 2, operation_count: 3 }],
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/regulations',
      () => ({
        code: 200,
        message: 'success',
        data: regulations,
        meta: { page: 1, page_size: 20, total: options.regulationsTotal ?? regulations.length },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/regulations/{regulation_id}',
      () => ({
        code: 200,
        message: 'success',
        data: regulationDetail,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/revisions',
      () => ({
        code: 200,
        message: 'success',
        data: revisions,
        meta: { page: 1, page_size: 20, total: options.revisionsTotal ?? revisions.length },
      }),
      recorder,
    ),

    // ── 风险分级管控台账（作业活动 + 设备设施） ──
    mockTypedGet(
      '/api/v1/safety/enums/risk-grading',
      () => ({
        code: 200,
        message: 'success',
        data: riskGradingOptions,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/work-activity-hazards',
      () => ({
        code: 200,
        message: 'success',
        data: workActivityHazards,
        meta: {
          page: 1,
          page_size: 20,
          total: options.workActivityHazardsTotal ?? workActivityHazards.length,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/equipment-facility-hazards',
      () => ({
        code: 200,
        message: 'success',
        data: equipmentFacilityHazards,
        meta: {
          page: 1,
          page_size: 20,
          total: options.equipmentFacilityHazardsTotal ?? equipmentFacilityHazards.length,
        },
      }),
      recorder,
    ),

    // ── 每日风险作业报备 & 八大特殊作业 & 人员资质 ──
    mockTypedGet(
      '/api/v1/safety/hazard-identifications/risk-options',
      () => ({
        code: 200,
        message: 'success',
        data: hazardRiskOptions,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/daily-risk-reports',
      () => ({
        code: 200,
        message: 'success',
        data: dailyRiskReports,
        meta: {
          page: 1,
          page_size: 20,
          total: options.dailyRiskReportsTotal ?? dailyRiskReports.length,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/daily-risk-reports/{report_id}',
      () => ({
        code: 200,
        message: 'success',
        data: dailyRiskReports[0] ?? buildDailyRiskReport(),
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/special-operation-ledger/stats',
      () => ({
        code: 200,
        message: 'success',
        data: specialOperationLedgerStats,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/special-operation-ledger',
      () => ({
        code: 200,
        message: 'success',
        data: specialOperationReports,
        meta: {
          page: 1,
          page_size: 20,
          total: options.specialOperationReportsTotal ?? specialOperationReports.length,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/special-operation-reports',
      () => ({
        code: 200,
        message: 'success',
        data: specialOperationReports,
        meta: {
          page: 1,
          page_size: 20,
          total: options.specialOperationReportsTotal ?? specialOperationReports.length,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/special-operation-reports/{report_id}',
      () => ({
        code: 200,
        message: 'success',
        data: specialOperationReports[0] ?? buildSpecialOperationReport(),
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/special-operation-personnel',
      () => ({
        code: 200,
        message: 'success',
        data: specialOperationPersonnel,
        meta: {
          page: 1,
          page_size: 20,
          total: options.specialOperationPersonnelTotal ?? specialOperationPersonnel.length,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/special-operation-personnel/{personnel_id}',
      () => ({
        code: 200,
        message: 'success',
        data: specialOperationPersonnel[0] ?? buildSpecialOperationPersonnel(),
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/special-operation-permits',
      () => ({
        code: 200,
        message: 'success',
        data: specialOperationPermits,
        meta: { page: 1, page_size: 20, total: specialOperationPermits.length },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/special-operation-permits/{permit_id}',
      () => ({
        code: 200,
        message: 'success',
        data: specialOperationPermits[0] ?? buildSpecialOperationPermit(),
      }),
      recorder,
    ),

    // ── AI 工作流配置 & 定时任务（静态路由在前） ──
    mockTypedGet(
      '/api/v1/safety/ai-workflow-configs',
      () => ({
        code: 200,
        message: 'success',
        data: aiWorkflowConfigs,
        meta: { page: 1, page_size: 500, total: aiWorkflowConfigs.length },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/scheduled-tasks/data-source-options',
      () => ({
        code: 200,
        message: 'success',
        data: dataSourceOptions,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/scheduled-tasks/feishu-chats',
      () => ({
        code: 200,
        message: 'success',
        data: feishuChats,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/scheduled-tasks/{task_id}/logs',
      () => ({
        code: 200,
        message: 'success',
        data: scheduledTaskLogs,
        meta: { page: 1, page_size: 20, total: scheduledTaskLogs.length },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/scheduled-tasks',
      () => ({
        code: 200,
        message: 'success',
        data: scheduledTasks,
        meta: { page: 1, page_size: 20, total: options.scheduledTasksTotal ?? scheduledTasks.length },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/safety/scheduled-tasks/{task_id}',
      () => ({
        code: 200,
        message: 'success',
        data: scheduledTaskDetail,
      }),
      recorder,
    ),
  ]
}
