import { http, HttpResponse, type HttpHandler } from 'msw'
import type { components } from '@/types/generated/schema'
import { mockTypedGet, mockTypedPost, mockTypedPut, type RequestRecorder } from '../../utils/typed-msw'
import { createSharedAuthHandlers, type SharedAuthOptions } from './shared'

export type StatsOverviewSchema = components['schemas']['StatsOverviewResponse']
export type ProjectProgressItemSchema = components['schemas']['ProjectProgressItem']
export type RdDeliverableTemplateSchema = components['schemas']['RdDeliverableTemplateResponse']
export type IchRecordSchema = components['schemas']['IchRecordResponse']
export type RdProjectSchema = components['schemas']['RdProjectResponse']
export type RdMilestoneSchema = components['schemas']['RdMilestoneResponse']
export type RdStageRecordSchema = components['schemas']['RdStageRecordResponse']
export type RdResearchTrackSchema = components['schemas']['RdResearchTrackResponse']
export type ResearchTrackListItemSchema = components['schemas']['ResearchTrackListItem']
export type RdResearchFindingSchema = components['schemas']['RdResearchFindingResponse']
export type RdInitiationSchema = components['schemas']['RdInitiationResponse']
export type RdProcessValidationSchema = components['schemas']['RdProcessValidationResponse']
export type RdRegistrationFilingSchema = components['schemas']['RdRegistrationFilingResponse']
export type RdStageDeliverableSchema = components['schemas']['RdStageDeliverableResponse']
export type RdReportSchema = components['schemas']['RdReportResponse']
export type ResearchRouteSchema = components['schemas']['ResearchRouteResponse']
export type OptimizationSchema = components['schemas']['OptimizationResponse']
export type PilotWorkflowSchema = components['schemas']['PilotWorkflowResponse']
export type PilotWorkflowStepSchema = components['schemas']['PilotWorkflowStepResponse']

export function buildStatsOverview(overrides?: Partial<StatsOverviewSchema>): StatsOverviewSchema {
  return {
    projects: {
      total: 6,
      by_stage: { initiation: 2, route_dev: 2, optimization: 1, filing: 1 },
      by_status: { active: 5, completed: 1 },
    },
    tracks: {
      total: 9,
      by_type: { impurity: 4, crystal_form: 3, stability: 2 },
    },
    experiments: { total: 24 },
    deliverables: {
      total: 18,
      by_status: { completed: 12, draft: 6 },
    },
    ...overrides,
  }
}

export function buildProjectProgressItem(
  overrides?: Partial<ProjectProgressItemSchema>,
): ProjectProgressItemSchema {
  return {
    id: 'rd-proj-1',
    name: '奥美拉唑肠溶原料药',
    current_stage: 'optimization',
    status: 'active',
    progress: 65,
    start_date: '2026-01-15',
    target_filing_date: '2027-06-30',
    ...overrides,
  }
}

export function buildDeliverableTemplate(
  overrides?: Partial<RdDeliverableTemplateSchema>,
): RdDeliverableTemplateSchema {
  return {
    id: 'tpl-rd-1',
    name: '小试工艺优化报告标准模板',
    deliverable_type: 'optimization_report',
    stage: 'optimization',
    description: '用于工艺优化阶段汇总实验数据与参数范围',
    template_content: '# 小试工艺优化报告\n\n## 1. 实验设计',
    template_structure: null,
    is_active: true,
    creator_id: 'user-rd-1',
    created_at: '2026-11-01T08:00:00Z',
    updated_at: '2026-12-01T08:00:00Z',
    ...overrides,
  }
}

export function buildIchRecord(overrides?: Partial<IchRecordSchema>): IchRecordSchema {
  return {
    id: 'ich-rec-1',
    filename: '阿托伐他汀钙合成工艺规程.docx',
    route: 'oral',
    q3c_result: {
      type: 'Q3C',
      text_length: 4200,
      steps_count: 3,
      solvents_found: [
        {
          name_en: 'Ethanol',
          name_cn: '乙醇',
          class: 'Class 3',
          limit_ppm: 5000,
          pde_mg_day: 50,
          found_in_text: true,
        },
      ],
      total_solvents: 1,
      summary: { class_1: 0, class_2: 0, class_3: 1, unknown: 0 },
      report: '# Q3C 报告',
    },
    q3d_result: {
      type: 'Q3D',
      text_length: 4200,
      steps_count: 3,
      elements_found: [
        {
          symbol: 'Pd',
          source: '钯碳催化剂',
          intentionally_added: true,
          assessment_required: true,
          q3d_class: 'Class 2B',
          oral_pde: 100,
          oral_assess: true,
          parenteral_assess: false,
          inhalation_assess: false,
          cutaneous_assess: false,
          notes: '催化氢化步骤引入',
          found_in_text: true,
          needs_assessment: true,
        },
      ],
      total_elements: 1,
      needs_assessment: 1,
      summary: { class_1: 0, class_2a: 0, class_2b: 1, class_3: 0, other: 0 },
      report: '# Q3D 报告',
    },
    llm_used: true,
    notes: null,
    created_at: '2026-12-10T10:00:00Z',
    ...overrides,
  }
}

export function buildRdProject(overrides?: Partial<RdProjectSchema>): RdProjectSchema {
  return {
    id: 'rd-proj-1',
    name: '头孢呋辛酯原料药',
    api_name: 'Cefuroxime Axetil',
    cas_number: '64544-07-6',
    molecular_formula: 'C20H22N4O10S',
    molecular_weight: 510.47,
    indication: '广谱抗生素',
    project_type: 'generic',
    priority: 'high',
    project_manager_id: 'user-rd-1',
    start_date: '2026-02-01',
    target_filing_date: '2027-08-01',
    actual_filing_date: null,
    current_stage: 'initiation',
    status: 'active',
    overall_progress: 35,
    notes: '重点仿制药项目',
    created_at: '2026-02-01T08:00:00Z',
    updated_at: '2026-12-10T08:00:00Z',
    created_by: 'user-rd-1',
    updated_by: 'user-rd-1',
    ...overrides,
  }
}

export function buildRdMilestone(overrides?: Partial<RdMilestoneSchema>): RdMilestoneSchema {
  return {
    id: 'ms-1',
    project_id: 'rd-proj-1',
    title: '立项技术可行性评审',
    milestone_type: 'gate_review',
    stage: 'initiation',
    status: 'completed',
    planned_date: '2026-03-15',
    actual_date: '2026-03-14',
    decision: 'go',
    decision_rationale: '路线清晰，风险可控',
    created_at: '2026-02-10T08:00:00Z',
    updated_at: '2026-03-14T16:00:00Z',
    ...overrides,
  }
}

export function buildRdStageRecord(overrides?: Partial<RdStageRecordSchema>): RdStageRecordSchema {
  return {
    id: 'stage-rec-1',
    project_id: 'rd-proj-1',
    stage: 'initiation',
    version: 1,
    status: 'completed',
    input_summary: null,
    input_references: null,
    output_summary: null,
    deliverables: null,
    gate_review_status: 'approved',
    gate_reviewed_at: '2026-03-20T10:00:00Z',
    gate_reviewed_by: 'user-rd-lead',
    started_at: '2026-02-01T08:00:00Z',
    completed_at: '2026-03-20T10:00:00Z',
    created_at: '2026-02-01T08:00:00Z',
    updated_at: '2026-03-20T10:00:00Z',
    ...overrides,
  }
}

export function buildRdResearchTrack(
  overrides?: Partial<RdResearchTrackSchema>,
): RdResearchTrackSchema {
  return {
    id: 'track-1',
    project_id: 'rd-proj-1',
    type: 'impurity',
    name: '基因毒性杂质亚硝胺控制研究',
    description: '评估合成步骤中亚硝胺生成风险',
    priority: 'high',
    owner_id: 'user-rd-1',
    status: 'active',
    current_conclusion: '控制在 0.05 ppm 以下',
    conclusion_version: 2,
    conclusion_confidence: 'confirmed',
    active_stages: ['route_dev', 'optimization'],
    created_at: '2026-04-01T08:00:00Z',
    updated_at: '2026-12-01T08:00:00Z',
    ...overrides,
  }
}

export function buildResearchTrackListItem(
  overrides?: Partial<ResearchTrackListItemSchema>,
): ResearchTrackListItemSchema {
  return {
    ...buildRdResearchTrack(),
    project_name: '头孢呋辛酯原料药',
    ...overrides,
  }
}

export function buildRdResearchFinding(
  overrides?: Partial<RdResearchFindingSchema>,
): RdResearchFindingSchema {
  return {
    id: 'finding-1',
    track_id: 'track-1',
    stage_record_id: 'stage-rec-1',
    finding_type: 'control_strategy',
    data: null,
    conclusion: '采用水相淬灭可显著降低副产物',
    confidence: 'confirmed',
    experiment_date: '2026-11-20',
    operator: '王研发',
    experiment_conditions: null,
    materials_used: null,
    equipment_used: null,
    spectra_refs: null,
    analytical_results: null,
    observations: '收率提升 3.2%',
    attachments: null,
    notes: null,
    version: 1,
    created_at: '2026-11-20T09:00:00Z',
    updated_at: '2026-11-20T09:00:00Z',
    created_by: 'user-rd-1',
    updated_by: 'user-rd-1',
    ...overrides,
  }
}

export function buildRdInitiation(overrides?: Partial<RdInitiationSchema>): RdInitiationSchema {
  return {
    id: 'init-1',
    project_id: 'rd-proj-1',
    project_background: '新一代口服头孢原料药国产替代立项',
    market_analysis: '国内市场年增速 12%',
    technical_feasibility: '已有成熟中间体供应链',
    resource_requirements: { personnel: '4人', equipment: '高压釜', budget: '180万' },
    timeline_plan: { start: '2026-Q1', target_filing: '2027-Q3' },
    risk_assessment: { technical: '晶型控制', mitigation: '在线PAT监测' },
    expected_outcomes: '完成CDE原料药登记',
    applicant_id: 'user-rd-1',
    application_date: '2026-02-05',
    review_status: 'approved',
    reviewer_id: 'user-rd-lead',
    review_date: '2026-02-15',
    review_comments: '同意立项',
    review_score: 9,
    approval_status: 'approved',
    approver_id: 'user-vp',
    approval_date: '2026-02-20',
    approval_comments: '批准启动',
    attachments: null,
    notes: '优先保障资源',
    created_at: '2026-02-05T08:00:00Z',
    updated_at: '2026-02-20T08:00:00Z',
    ...overrides,
  }
}

export function buildRdProcessValidation(
  overrides?: Partial<RdProcessValidationSchema>,
): RdProcessValidationSchema {
  return {
    id: 'val-1',
    project_id: 'rd-proj-1',
    stage_record_id: null,
    validation_protocol: { scope: '连续三批商业化规模验证' },
    validation_batches: { batch_list: 'VP-2026-001/002/003' },
    statistical_analysis: { cpk_results: '含量 Cpk=1.62' },
    validation_conclusion: '三批工艺验证全部符合质量标准，工艺稳健可控',
    status: 'completed',
    notes: '已归档验证报告',
    created_at: '2026-10-01T08:00:00Z',
    updated_at: '2026-11-15T08:00:00Z',
    ...overrides,
  }
}

export function buildRdRegistrationFiling(
  overrides?: Partial<RdRegistrationFilingSchema>,
): RdRegistrationFilingSchema {
  return {
    id: 'filing-1',
    project_id: 'rd-proj-1',
    stage_record_id: null,
    ctd_structure: { module3_quality: '3.2.S 已完成编写' },
    filing_progress: { regulatory_agency: 'CDE', current_status: '已递交' },
    supplementary_docs: { deficiency_responses: '无发补' },
    status: 'submitted',
    notes: '已取得受理号 CXHS2600123',
    created_at: '2026-11-01T08:00:00Z',
    updated_at: '2026-12-01T08:00:00Z',
    ...overrides,
  }
}

export function buildRdStageDeliverable(
  overrides?: Partial<RdStageDeliverableSchema>,
): RdStageDeliverableSchema {
  return {
    id: 'deliv-1',
    project_id: 'rd-proj-1',
    stage: 'initiation',
    deliverable_type: 'literature_review',
    title: '技术调研报告',
    status: 'completed',
    version: 'v1.2',
    file_url: '/files/lit-review.pdf',
    file_name: '技术调研报告_v1.2.pdf',
    file_size: 204800,
    content: '# 技术调研报告正文',
    owner_id: 'user-rd-1',
    created_by: 'user-rd-1',
    updated_by: 'user-rd-1',
    created_at: '2026-02-18T08:00:00Z',
    updated_at: '2026-02-25T08:00:00Z',
    ...overrides,
  }
}

export function buildRdReport(overrides?: Partial<RdReportSchema>): RdReportSchema {
  return {
    id: 'rpt-1',
    project_id: 'rd-proj-1',
    title: '头孢呋辛酯工艺开发阶段总结报告',
    report_type: 'stage',
    stage: 'optimization',
    status: 'reviewed',
    version: 'v2.0',
    content: '完整工艺开发总结正文',
    summary: '收率稳定在 88% 以上，单杂低于 0.08%',
    key_findings: { summary: '关键参数已锁定' },
    recommendations: '建议转入中试放大',
    author_id: 'user-rd-1',
    reviewer_id: 'user-rd-lead',
    reviewed_at: '2026-12-05T08:00:00Z',
    notes: null,
    created_at: '2026-12-01T08:00:00Z',
    updated_at: '2026-12-05T08:00:00Z',
    ...overrides,
  }
}

export function buildResearchRoute(
  overrides?: Partial<ResearchRouteSchema>,
): ResearchRouteSchema {
  return {
    id: 'route-1',
    project_id: 'rd-proj-1',
    route_no: 'RT-2026-001',
    name: '绿色催化氢化合成路线',
    source: 'pdf',
    source_reference: 'US2025012345A1',
    description: '三步一锅法缩短工期',
    status: 'in_progress',
    current_module: 'trial',
    literature_sources: [],
    candidate_routes: [],
    selected_route_ids: [],
    experiment_plans: [],
    experiments: [],
    assessment: null,
    deliverables: [],
    start_date: '2026-05-01',
    end_date: null,
    created_at: '2026-05-01T08:00:00Z',
    updated_at: '2026-12-01T08:00:00Z',
    created_by: 'user-rd-1',
    ...overrides,
  }
}

export function buildOptimization(overrides?: Partial<OptimizationSchema>): OptimizationSchema {
  return {
    id: 'opt-1',
    project_id: 'rd-proj-1',
    source_route_id: 'route-1',
    name: '低温缩合工艺参数优化',
    description: '考察温度、滴加速率与摩尔比对收率的影响',
    status: 'in_progress',
    current_module: 'doe',
    doe_experiment: null,
    impurity_study: null,
    crystal_form_study: null,
    quality_standard_set: null,
    scale_up_study: null,
    start_date: '2026-07-01',
    end_date: null,
    created_at: '2026-07-01T08:00:00Z',
    updated_at: '2026-12-01T08:00:00Z',
    ...overrides,
  }
}

export function buildPilotWorkflowStep(
  overrides?: Partial<PilotWorkflowStepSchema>,
): PilotWorkflowStepSchema {
  return {
    id: 'wf-step-1',
    workflow_id: 'wf-1',
    step_order: 1,
    step_code: 'param_extraction',
    step_name: '工艺参数提取',
    status: 'completed',
    input_data: null,
    output_data: { temperature: '25℃' },
    error_message: null,
    started_at: '2026-12-01T09:00:00Z',
    completed_at: '2026-12-01T09:02:00Z',
    created_at: '2026-12-01T09:00:00Z',
    updated_at: '2026-12-01T09:02:00Z',
    ...overrides,
  }
}

export function buildPilotWorkflow(overrides?: Partial<PilotWorkflowSchema>): PilotWorkflowSchema {
  return {
    id: 'wf-1',
    project_id: 'rd-proj-1',
    product_name: '米诺环素盐酸盐中试放大',
    scale_up_ratio: 50,
    equipment_type: '搪瓷反应釜',
    equipment_volume: 500,
    input_document_path: '/uploads/minocycline_sop.docx',
    input_context: null,
    status: 'completed',
    final_report: {
      conclusion: '中试放大工艺稳定，传热满足安全边界',
      sections: [{ title: '物料衡算', content: '总收率 86.4%' }],
    },
    created_at: '2026-12-01T08:00:00Z',
    updated_at: '2026-12-02T08:00:00Z',
    created_by: 'user-rd-1',
    updated_by: 'user-rd-1',
    steps: [buildPilotWorkflowStep()],
    ...overrides,
  }
}

export type SaOverviewSchema = components['schemas']['OverviewResponse']
export type SaReactionReadSchema = components['schemas']['ReactionRead']
export type SaReactionDetailSchema = components['schemas']['ReactionDetail']
export type SaMaterialReadSchema = components['schemas']['MaterialRead']
export type SaThermalGradingSchema = components['schemas']['GbtThermalResult']
export type SaSdsFileSchema = components['schemas']['SdsFileRead']
export type SaRegulatoryListSchema = components['schemas']['RegulatoryListRead']
export type SaRegulatoryHitSchema = components['schemas']['RegulatoryHitRead']
export type SaRegulatoryHitPageSchema = components['schemas']['RegulatoryHitPage']
export type SaOverallRatingSchema = components['schemas']['OverallRatingRead']
export type SaTemplateFileInfoSchema = components['schemas']['TemplateFileInfo']
export type SaDuplicateGroupSchema = components['schemas']['DuplicateGroupRead']

export function buildSaReactionRead(overrides?: Partial<SaReactionReadSchema>): SaReactionReadSchema {
  return {
    id: 'sa-reaction-1',
    project_id: 'rd-proj-1',
    step_no: 1,
    step_name: '缩合反应',
    equation_text: 'CCO + CCO -> CCOCCO',
    equation_format: 'cdxml',
    equation_object_key: null,
    equation_structure: null,
    is_balanced: true,
    balance_message: '已配平',
    process_description: '加入乙醇与催化剂，保温反应 2 小时。',
    process_object_key: null,
    process_file_name: null,
    status: 'assessed',
    latest_grade: 'low',
    latest_run_id: null,
    assessed_at: '2026-12-20T09:00:00Z',
    notes: null,
    created_at: '2026-12-01T08:00:00Z',
    updated_at: '2026-12-20T09:00:00Z',
    thermal_waived: false,
    thermal_waive_reason: null,
    ...overrides,
  }
}

export function buildSaMaterialRead(overrides?: Partial<SaMaterialReadSchema>): SaMaterialReadSchema {
  return {
    id: 'sa-material-1',
    reaction_id: 'sa-reaction-1',
    role: 'reactant',
    name: '乙醇',
    alias: null,
    cas_number: '64-17-5',
    molecular_formula: 'C2H6O',
    molecular_weight: 46.07,
    equivalents: 1,
    mass: 100,
    is_limiting: true,
    sort_order: 0,
    notes: null,
    smiles: 'CCO',
    iupac_name: 'ethanol',
    structure: null,
    regulatory_lists: [],
    has_sds: false,
    ...overrides,
  }
}

export function buildSaReactionDetail(
  overrides?: Partial<SaReactionDetailSchema>,
): SaReactionDetailSchema {
  return {
    ...buildSaReactionRead(),
    materials: [buildSaMaterialRead()],
    thermal: null,
    feeding_risks: [],
    waste_streams: [],
    latest_run_status: 'succeeded',
    latest_run_error: null,
    ...overrides,
  }
}

export function buildSaOverview(overrides?: Partial<SaOverviewSchema>): SaOverviewSchema {
  return {
    stats: {
      project_total: 1,
      reaction_total: 1,
      high_risk_total: 0,
      pending_total: 0,
    },
    items: [
      {
        project_id: 'rd-proj-1',
        project_name: '奥美拉唑肠溶原料药',
        cas_number: '73590-58-6',
        reaction_count: 1,
        assessed_count: 1,
        max_grade: 'low',
        last_assessed_at: '2026-12-20T09:00:00Z',
        reactions: [buildSaReactionRead()],
      },
    ],
    ...overrides,
  }
}

export function buildSaThermalGrading(
  overrides?: Partial<SaThermalGradingSchema>,
): SaThermalGradingSchema {
  return {
    has_params: false,
    params: null,
    ratings: [],
    risk_grade: null,
    mtsr_over_mtt: false,
    missing: [],
    note: '热释放评级（不含投料风险与 HAZOP）',
    ...overrides,
  }
}

export function buildSaSdsFile(overrides?: Partial<SaSdsFileSchema>): SaSdsFileSchema {
  return {
    id: 'sa-sds-1',
    cas_number: '64-17-5',
    file_name: '乙醇 SDS.pdf',
    file_size: 1024,
    object_key: 'safety-assessment/rd-proj-1/sa-reaction-1/sds.pdf',
    status: 'done',
    product_name: '乙醇',
    signal_word: '危险',
    ghs_codes: ['H225'],
    hazard_statements: ['高度易燃液体和蒸气'],
    physical_state: '液体',
    is_flammable: true,
    is_toxic: false,
    is_corrosive: false,
    is_explosive: false,
    flash_point: '12',
    boiling_point: '78',
    lel: '3.3',
    uel: '19',
    error: null,
    created_at: '2026-12-10T08:00:00Z',
    ...overrides,
  }
}

export function buildSaRegulatoryList(
  overrides?: Partial<SaRegulatoryListSchema>,
): SaRegulatoryListSchema {
  return {
    id: 'sa-list-1',
    code: 'precursor',
    name: '易制毒化学品',
    authority: '国务院',
    version: '2026',
    description: '易制毒化学品名录',
    is_active: true,
    sort_order: 0,
    source: 'seed',
    entry_count: 12,
    ...overrides,
  }
}

export function buildSaRegulatoryHit(
  overrides?: Partial<SaRegulatoryHitSchema>,
): SaRegulatoryHitSchema {
  return {
    id: 'sa-hit-1',
    list_id: 'sa-list-1',
    cas_number: '67-64-1',
    material_name: '丙酮',
    matched_item: '丙酮',
    category: '第二类',
    limit_value: '限量',
    source: 'seed',
    ...overrides,
  }
}

export function buildSaRegulatoryHitPage(
  overrides?: Partial<SaRegulatoryHitPageSchema>,
): SaRegulatoryHitPageSchema {
  const items = overrides?.items ?? [buildSaRegulatoryHit()]
  return {
    items,
    total: items.length,
    page: 1,
    page_size: 20,
    ...overrides,
  }
}

export function buildSaOverallRating(
  overrides?: Partial<SaOverallRatingSchema>,
): SaOverallRatingSchema {
  return {
    reaction_id: 'sa-reaction-1',
    overall_grade: 'low',
    heat_grade: 'low',
    hazop_grade: null,
    hazard_level: null,
    hazop_top_band: null,
    hazop_counts: {},
    has_thermal: false,
    has_hazop: false,
    hazop_deviations: 0,
    thermal_waived: false,
    note: '综合等级 = 热释放（风险矩阵）等级',
    ...overrides,
  }
}

export function buildSaTemplateFileInfo(
  overrides?: Partial<SaTemplateFileInfoSchema>,
): SaTemplateFileInfoSchema {
  return {
    id: 'sa-template-1',
    name: '反应安全评估报告模板',
    deliverable_type: 'safety_assessment',
    file_name: '反应安全评估报告模板.docx',
    file_size: 20480,
    file_object_key: 'safety-assessment/templates/sa-template.docx',
    updated_at: '2026-12-15T08:00:00Z',
    ...overrides,
  }
}

export function buildSaDuplicateGroup(
  overrides?: Partial<SaDuplicateGroupSchema>,
): SaDuplicateGroupSchema {
  return {
    key: '64-17-5',
    cas_number: '64-17-5',
    name: '乙醇',
    same_role: true,
    members: [
      {
        id: 'sa-material-1',
        name: '乙醇',
        cas_number: '64-17-5',
        role: 'reactant',
        role_label: '反应物',
        mass: 100,
        equivalents: 1,
      },
    ],
    ...overrides,
  }
}

export interface ResearchHandlerOptions {
  auth?: SharedAuthOptions
  statsOverview?: StatsOverviewSchema
  projectProgress?: ProjectProgressItemSchema[]
  deliverableTemplates?: RdDeliverableTemplateSchema[]
  saTemplate?: SaTemplateFileInfoSchema
  safetyOverview?: SaOverviewSchema
  saReactions?: SaReactionReadSchema[]
  saReactionDetail?: SaReactionDetailSchema
  saThermalGrading?: SaThermalGradingSchema
  saSdsFiles?: SaSdsFileSchema[]
  saRegulatoryLists?: SaRegulatoryListSchema[]
  saRegulatoryHits?: SaRegulatoryHitSchema[]
  saRegulatoryHitPage?: SaRegulatoryHitPageSchema
  saOverallRating?: SaOverallRatingSchema
  saDuplicateGroups?: SaDuplicateGroupSchema[]
  ichRecords?: IchRecordSchema[]
  ichDetail?: IchRecordSchema
  rdProjects?: RdProjectSchema[]
  rdProjectDetail?: RdProjectSchema
  milestones?: RdMilestoneSchema[]
  stages?: RdStageRecordSchema[]
  projectTracks?: RdResearchTrackSchema[]
  allTracks?: ResearchTrackListItemSchema[]
  findings?: RdResearchFindingSchema[]
  initiations?: RdInitiationSchema[]
  validations?: RdProcessValidationSchema[]
  filings?: RdRegistrationFilingSchema[]
  deliverables?: RdStageDeliverableSchema[]
  reports?: RdReportSchema[]
  routes?: ResearchRouteSchema[]
  optimizations?: OptimizationSchema[]
  pilotWorkflows?: PilotWorkflowSchema[]
  pilotWorkflowDetail?: PilotWorkflowSchema
}

/**
 * 阶段交付物附件上传 handlers（multipart/form-data 不走 JSON 类型化 helper）。
 * 同时记录请求，便于数据接线测试断言 FormData 字段与上传路径。
 */
function uploadHandlers(recorder?: RequestRecorder): HttpHandler[] {
  return [
    http.post('/api/v1/research/rd-stage-deliverables/upload', ({ request }) => {
      const url = new URL(request.url)
      recorder?.requests.push({
        method: request.method,
        pathname: url.pathname,
        searchParams: url.searchParams,
      })
      return HttpResponse.json({
        code: 200,
        message: 'success',
        data: {
          file_url: '/api/v1/research/rd-stage-deliverables/deliverable-1/download',
          file_name: 'upload.pdf',
          file_size: 0,
          deliverable_id: 'deliverable-1',
        },
      })
    }),
    http.post('/api/v1/research/rd-stage-deliverables/:deliverable_id/upload', ({ request, params }) => {
      const url = new URL(request.url)
      recorder?.requests.push({
        method: request.method,
        pathname: url.pathname,
        searchParams: url.searchParams,
      })
      return HttpResponse.json({
        code: 200,
        message: 'success',
        data: {
          file_url: `/api/v1/research/rd-stage-deliverables/${params.deliverable_id}/download`,
          file_name: 'upload.docx',
          file_size: 0,
        },
      })
    }),
  ]
}

/** 研发管理（research）类型化 MSW handlers（全部基于 `@/types/generated/schema`）。 */
export function createResearchHandlers(
  recorder?: RequestRecorder,
  options: ResearchHandlerOptions = {},
): HttpHandler[] {
  const statsOverview = options.statsOverview ?? buildStatsOverview()
  const projectProgress = options.projectProgress ?? [buildProjectProgressItem()]
  const deliverableTemplates = options.deliverableTemplates ?? [buildDeliverableTemplate()]
  const saTemplate = options.saTemplate ?? buildSaTemplateFileInfo()
  const safetyOverview = options.safetyOverview ?? buildSaOverview()
  const saReactions = options.saReactions ?? [buildSaReactionRead()]
  const saReactionDetail = options.saReactionDetail ?? buildSaReactionDetail()
  const saThermalGrading = options.saThermalGrading ?? buildSaThermalGrading()
  const saSdsFiles = options.saSdsFiles ?? [buildSaSdsFile()]
  const saRegulatoryLists = options.saRegulatoryLists ?? [buildSaRegulatoryList()]
  const saRegulatoryHits = options.saRegulatoryHits ?? [buildSaRegulatoryHit()]
  const saRegulatoryHitPage =
    options.saRegulatoryHitPage ?? buildSaRegulatoryHitPage({ items: saRegulatoryHits })
  const saOverallRating = options.saOverallRating ?? buildSaOverallRating()
  const saDuplicateGroups = options.saDuplicateGroups ?? []
  const ichRecords = options.ichRecords ?? [buildIchRecord()]
  const ichDetail = options.ichDetail ?? ichRecords[0] ?? buildIchRecord()
  const rdProjects = options.rdProjects ?? [buildRdProject()]
  const rdProjectDetail = options.rdProjectDetail ?? rdProjects[0] ?? buildRdProject()
  const milestones = options.milestones ?? [buildRdMilestone()]
  const stages = options.stages ?? [buildRdStageRecord()]
  const projectTracks = options.projectTracks ?? [buildRdResearchTrack()]
  const allTracks = options.allTracks ?? [buildResearchTrackListItem()]
  const findings = options.findings ?? [buildRdResearchFinding()]
  const initiations = options.initiations ?? [buildRdInitiation()]
  const validations = options.validations ?? [buildRdProcessValidation()]
  const filings = options.filings ?? [buildRdRegistrationFiling()]
  const deliverables = options.deliverables ?? [buildRdStageDeliverable()]
  const reports = options.reports ?? [buildRdReport()]
  const routes = options.routes ?? [buildResearchRoute()]
  const optimizations = options.optimizations ?? [buildOptimization()]
  const pilotWorkflows = options.pilotWorkflows ?? [buildPilotWorkflow()]
  const pilotWorkflowDetail =
    options.pilotWorkflowDetail ?? pilotWorkflows[0] ?? buildPilotWorkflow()

  return [
    ...createSharedAuthHandlers(recorder, options.auth),
    mockTypedGet(
      '/api/v1/research/stats/overview',
      () => ({ code: 200, message: 'success', data: statsOverview }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/research/stats/project-progress',
      () => ({ code: 200, message: 'success', data: projectProgress }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/research/deliverable-templates',
      () => ({ code: 200, message: 'success', data: deliverableTemplates }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/research/deliverable-templates/safety-assessment/template',
      () => ({ code: 200, message: 'success', data: saTemplate }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/research/safety-assessment/overview',
      () => ({ code: 200, message: 'success', data: safetyOverview }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/research/safety-assessment/projects/{project_id}/reactions',
      () => ({ code: 200, message: 'success', data: saReactions }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/research/safety-assessment/reactions/{reaction_id}',
      () => ({ code: 200, message: 'success', data: saReactionDetail }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/research/safety-assessment/reactions/{reaction_id}/thermal/grading',
      () => ({ code: 200, message: 'success', data: saThermalGrading }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/research/safety-assessment/reactions/{reaction_id}/sds',
      () => ({ code: 200, message: 'success', data: saSdsFiles }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/research/safety-assessment/reactions/{reaction_id}/regulatory-hits',
      () => ({ code: 200, message: 'success', data: saRegulatoryHits }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/research/safety-assessment/reactions/{reaction_id}/overall-rating',
      () => ({ code: 200, message: 'success', data: saOverallRating }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/research/safety-assessment/regulatory/lists',
      () => ({ code: 200, message: 'success', data: saRegulatoryLists }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/research/safety-assessment/regulatory/lists/{list_id}/hits',
      () => ({ code: 200, message: 'success', data: saRegulatoryHitPage }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/research/safety-assessment/reactions/{reaction_id}/materials/duplicates',
      () => ({ code: 200, message: 'success', data: saDuplicateGroups }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/research/ich/records',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: ichRecords,
        meta: {
          page: Number(url.searchParams.get('page') ?? 1),
          page_size: Number(url.searchParams.get('page_size') ?? 10),
          total: ichRecords.length,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/research/ich/records/{record_id}',
      () => ({ code: 200, message: 'success', data: ichDetail }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/research/rd-projects',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: rdProjects,
        meta: {
          page: Number(url.searchParams.get('page') ?? 1),
          page_size: Number(url.searchParams.get('page_size') ?? 20),
          total: rdProjects.length,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/research/rd-projects/{project_id}',
      () => ({ code: 200, message: 'success', data: rdProjectDetail }),
      recorder,
    ),
    // 新建 / 更新研发项目：写操作的请求体由 recorder 捕获，用于断言提交字段（如 status）
    mockTypedPost(
      '/api/v1/research/rd-projects',
      () => ({ code: 200, message: '创建成功', data: rdProjectDetail }),
      recorder,
    ),
    mockTypedPut(
      '/api/v1/research/rd-projects/{project_id}',
      () => ({ code: 200, message: '更新成功', data: rdProjectDetail }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/research/projects/{project_id}/milestones',
      () => ({ code: 200, message: 'success', data: milestones }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/research/projects/{project_id}/stages',
      () => ({ code: 200, message: 'success', data: stages }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/research/projects/{project_id}/tracks',
      () => ({ code: 200, message: 'success', data: projectTracks }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/research/tracks/{track_id}/findings',
      () => ({ code: 200, message: 'success', data: findings }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/research/tracks',
      () => ({ code: 200, message: 'success', data: allTracks }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/research/initiations',
      () => ({ code: 200, message: 'success', data: initiations }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/research/process-validations',
      () => ({ code: 200, message: 'success', data: validations }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/research/registration-filings',
      () => ({ code: 200, message: 'success', data: filings }),
      recorder,
    ),
    // 阶段交付物附件上传（一步创建上传 / 覆盖上传）
    ...uploadHandlers(recorder),
    mockTypedGet(
      '/api/v1/research/rd-stage-deliverables',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: deliverables,
        meta: {
          page: Number(url.searchParams.get('page') ?? 1),
          page_size: Number(url.searchParams.get('page_size') ?? 20),
          total: deliverables.length,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/research/reports',
      () => ({ code: 200, message: 'success', data: reports }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/research/routes',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: routes,
        meta: {
          page: Number(url.searchParams.get('page') ?? 1),
          page_size: Number(url.searchParams.get('page_size') ?? 20),
          total: routes.length,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/research/optimizations',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: optimizations,
        meta: {
          page: Number(url.searchParams.get('page') ?? 1),
          page_size: Number(url.searchParams.get('page_size') ?? 20),
          total: optimizations.length,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/research/pilot/workflow',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: pilotWorkflows.map((wf) => ({
          id: wf.id,
          product_name: wf.product_name,
          scale_up_ratio: wf.scale_up_ratio,
          equipment_type: wf.equipment_type,
          equipment_volume: wf.equipment_volume,
          status: wf.status,
          created_at: wf.created_at,
          step_count: wf.steps?.length ?? 0,
          completed_step_count: (wf.steps ?? []).filter((s) => s.status === 'completed').length,
        })),
        meta: {
          page: Number(url.searchParams.get('page') ?? 1),
          page_size: Number(url.searchParams.get('page_size') ?? 20),
          total: pilotWorkflows.length,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/research/pilot/workflow/{workflow_id}',
      () => ({ code: 200, message: 'success', data: pilotWorkflowDetail }),
      recorder,
    ),
  ]
}
