import type { HttpHandler } from 'msw'
import type { components } from '@/types/generated/schema'
import type {
  DashboardData as RegulatoryDashboardData,
  DocumentDetail as RegulatoryDocumentDetail,
  RegulatoryDocument,
  SummaryStats as RegulatorySummaryStats,
} from '@/types/regulatory-tracker'
import { mockTypedGet, type RequestRecorder } from '../../utils/typed-msw'
import { createSharedAuthHandlers, type SharedAuthOptions } from './shared'

type Schemas = components['schemas']

export type ProjectSchema = Schemas['ProjectResponse']
export type ProjectKpiSchema = Schemas['ProjectKpiResponse']
export type ProgressLogSchema = Schemas['ProgressLogResponse']
export type DrugWithStageSchema = Schemas['DrugWithStageResponse']
export type DrugPredictionSchema = Schemas['DrugPredictionResponse']
export type AuthorizationLetterListItemSchema = Schemas['AuthorizationLetterListItem']
export type AuthorizationLetterFilterOptionsSchema = Schemas['AuthorizationLetterFilterOptions']
export type ProductInfoSchema = Schemas['ProductInfo']
export type AuthorizationLetterTrailSchema = Schemas['AuthorizationLetterTrailItem']
export type ReferenceStandardListItemSchema = Schemas['ReferenceStandardListItem']
export type DomesticApprovalSchema = Schemas['DomesticApprovalResponse']
export type OverseasApprovalSchema = Schemas['OverseasApprovalResponse']
export type InternationalReviewSchema = Schemas['InternationalReviewResponse']
export type CoppCertificateSchema = Schemas['CoppCertificateResponse']
export type WcCertificateSchema = Schemas['WcCertificateResponse']
export type LedgerSummarySchema = Schemas['LedgerSummary']
export type ReviewingDrugItemSchema = Schemas['ReviewingDrugItem']
export type ProductDossierListSchema = Schemas['ProductDossierListResponse']
export type ProductDossierSchema = Schemas['ProductDossierResponse']
export type ChapterSchema = Schemas['ChapterResponse']
export type DocxTranslationTaskSchema = Schemas['DocxTranslationTaskRecord']
export type DocxTranslationTaskDetailSchema = Schemas['DocxTranslationTaskDetailData']
export type DocxGlossaryTermSchema = Schemas['DocxGlossaryTermResponse']

export function buildRegistrationProject(overrides?: Partial<ProjectSchema>): ProjectSchema {
  return {
    id: 'reg-proj-1',
    drug_id: 'drug-1',
    project_no: 'REG-2026-001',
    name: '头孢曲松钠国内登记项目',
    product_name: '头孢曲松钠',
    market: '中国',
    registration_type: '原料药登记',
    status: 'in_progress',
    pre_stage: 'dossier_prep',
    stage_completed_at: {},
    planned_submission_date: '2026-12-30',
    acceptance_number: 'CYHS2600001',
    submitted_at: null,
    accepted_at: null,
    approved_at: null,
    expected_completion_at: '2027-06-30',
    owner_id: 'user-reg-1',
    owner: '陈注册',
    latest_progress: '已完成工艺验证资料整理',
    latest_log: null,
    created_at: '2026-01-10T08:00:00Z',
    updated_at: '2026-12-10T08:00:00Z',
    ...overrides,
  }
}

export function buildProjectKpi(overrides?: Partial<ProjectKpiSchema>): ProjectKpiSchema {
  return {
    pre_submission: 4,
    accepted_reviewing: 6,
    due_soon: 2,
    approved: 9,
    ...overrides,
  }
}

export function buildProgressLog(overrides?: Partial<ProgressLogSchema>): ProgressLogSchema {
  return {
    id: 'log-1',
    project_id: 'reg-proj-1',
    log_type: 'manual',
    content: '已提交稳定性6个月研究数据复核',
    created_by: 'user-reg-1',
    created_by_name: '陈注册',
    created_at: '2026-12-15T10:00:00Z',
    ...overrides,
  }
}

export function buildDrug(overrides?: Partial<DrugWithStageSchema>): DrugWithStageSchema {
  return {
    id: 'drug-1',
    name: '注射用头孢曲松钠',
    type: '化学原料药',
    acceptance_date: '2026-06-01',
    acceptance_number: 'CYHS2600001',
    registration_number: 'Y20260000123',
    current_node: 3,
    created_at: '2026-06-01T08:00:00Z',
    updated_at: '2026-12-01T08:00:00Z',
    nodes: [
      {
        id: 'node-1',
        drug_id: 'drug-1',
        node_index: 1,
        actual_date: '2026-06-01',
        skipped: false,
        resume_review_date: null,
        created_at: '2026-06-01T08:00:00Z',
        updated_at: '2026-06-01T08:00:00Z',
      },
    ],
    stage: {
      current_node_index: 3,
      current_node_name: '专业审评',
      progress_status: 'review',
      completed_nodes: 2,
      total_nodes: 10,
      approved: false,
      approved_date: null,
      show_in_queue: true,
    },
    ...overrides,
  }
}

export function buildDrugPrediction(overrides?: Partial<DrugPredictionSchema>): DrugPredictionSchema {
  return {
    drug_id: 'drug-1',
    total_nodes: 10,
    completed_nodes: 2,
    current_node_index: 3,
    days_in_current_node: 18,
    estimated_approval_date: '2027-04-15',
    nodes: [
      {
        node_index: 1,
        node_name: '受理',
        status: 'completed',
        actual_date: '2026-06-01',
        estimated_date: '2026-06-01',
        estimated_range: null,
        delta_days: 0,
      },
      {
        node_index: 3,
        node_name: '专业审评',
        status: 'in_progress',
        actual_date: null,
        estimated_date: '2027-01-20',
        estimated_range: ['2027-01-10', '2027-01-30'],
        delta_days: null,
      },
    ],
    ...overrides,
  }
}

export function buildAuthorizationLetter(
  overrides?: Partial<AuthorizationLetterListItemSchema>,
): AuthorizationLetterListItemSchema {
  return {
    id: 'letter-1',
    product_name: '盐酸万古霉素',
    registration_number: 'Y20250000456',
    preparation_unit: '华东医药制剂有限公司',
    preparation_name: '注射用盐酸万古霉素',
    administration_route: '静脉注射',
    output_file_name: '授权书_盐酸万古霉素.docx',
    created_by: 'user-reg-1',
    created_by_name: '陈注册',
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
    ...overrides,
  }
}

export function buildReferenceStandard(
  overrides?: Partial<ReferenceStandardListItemSchema>,
): ReferenceStandardListItemSchema {
  return {
    id: 'rs-1',
    drug_name: '阿托伐他汀钙',
    reference_substance_name: '阿托伐他汀钙对照品',
    batch_number: 'RS-2026-08',
    manufacturer: '中检院',
    output_file_name: '对照品说明表_阿托伐他汀钙.docx',
    created_at: '2026-12-05T10:00:00Z',
    ...overrides,
  }
}

export function buildLedgerSummary(overrides?: Partial<LedgerSummarySchema>): LedgerSummarySchema {
  return {
    domestic_count: 28,
    overseas_count: 15,
    overseas_countries: 9,
    international_review_count: 7,
    copp_count: 11,
    wc_count: 6,
    reviewing_count: 5,
    planned_count: 4,
    domestic_new_this_year: 3,
    overseas_new_this_year: 2,
    copp_new_this_year: 2,
    wc_new_this_year: 1,
    expiring_certificates: [],
    expired_count: 0,
    expiring_soon_count: 2,
    ...overrides,
  }
}

export function buildDomesticApproval(overrides?: Partial<DomesticApprovalSchema>): DomesticApprovalSchema {
  return {
    id: 'dom-1',
    product_name: '头孢曲松钠',
    certificate_name: '原料药登记批准通知书',
    batch_no: 'DOM-2026-01',
    issuing_authority: '国家药监局',
    issue_date: '2025-05-01',
    valid_until: '2030-05-01',
    product_scope: '无菌原料药',
    quality_standard: 'ChP 2025',
    registration_no: 'Y20250000101',
    is_expired: '否',
    production_workshop: '101车间',
    product_validity: '36个月',
    storage_condition: '密闭阴凉保存',
    created_at: '2025-05-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  }
}

export function buildOverseasApproval(overrides?: Partial<OverseasApprovalSchema>): OverseasApprovalSchema {
  return {
    id: 'ovs-1',
    product_name: '盐酸万古霉素',
    certificate_name: 'EU CEP 证书',
    batch_no: 'CEP-2026-009',
    issuing_authority: 'EDQM',
    issue_date: '2025-08-01',
    valid_until: '2030-08-01',
    product_scope: '欧盟市场',
    quality_standard: 'Ph.Eur. 11',
    is_expired: '否',
    production_workshop: '201车间',
    product_validity: '36个月',
    storage_condition: '2-8℃',
    created_at: '2025-08-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  }
}

export function buildRegulatoryDocument(overrides?: Partial<RegulatoryDocument>): RegulatoryDocument {
  return {
    id: 'reg-doc-1',
    sourceId: 'src-nmpa',
    channelId: 'ch-guideline',
    documentId: 'CDE-2026-0088',
    title: '化学原料药再注册技术指导原则（征求意见稿）',
    publishDate: '2026-12-20',
    statusText: '征求意见中',
    classification: '指导原则',
    originalUrl: 'https://www.cde.org.cn/example/0088',
    isNew: false,
    isRead: true,
    firstFoundAt: '2026-12-20T09:00:00Z',
    lastCheckedAt: '2026-12-21T09:00:00Z',
    createdAt: '2026-12-20T09:00:00Z',
    aiSummary: '明确原料药再注册申报资料清单与变更关联要求',
    aiKeyPoints: {
      impact_level: 'high',
      regulation_type: '指导原则',
      lifecycle_impacts: ['再注册'],
      departments: ['注册', 'QA'],
      ctd_sections: ['3.2.S'],
      recommended_actions: ['评估现有再注册项目资料缺口'],
      notification_required: true,
    },
    aiRelevanceScore: 0.92,
    aiAnalyzedAt: '2026-12-20T09:10:00Z',
    aiAnalysisStatus: 'completed',
    impact_level: 'high',
    impact_score: 0.92,
    notification_required: true,
    documentCategory: 'attention',
    documentCategoryName: '重点关注',
    ...overrides,
  }
}

export function buildRegulatoryDashboard(
  overrides?: Partial<RegulatoryDashboardData>,
): RegulatoryDashboardData {
  return {
    todayNewCount: 4,
    todayNewHighImpact: 2,
    todayNewGeneralCount: 2,
    attentionCount: 9,
    weekTotal: 17,
    weekHighImpact: 5,
    sourceStatus: [
      {
        code: 'cde',
        name: '国家药审中心 CDE',
        lastSyncTime: '2026-12-22T07:00:00Z',
        lastSyncStatus: 'success',
      },
    ],
    priorityDocuments: [
      {
        id: 'reg-doc-1',
        title: '化学原料药再注册技术指导原则（征求意见稿）',
        sourceName: '国家药审中心 CDE',
        regulationType: '指导原则',
        publishDate: '2026-12-20',
        aiSummary: '明确原料药再注册申报资料清单与变更关联要求',
        aiRelevanceScore: 0.92,
        aiKeyPoints: { impact_level: 'high', regulation_type: '指导原则' },
        documentCategory: 'attention',
        documentCategoryName: '重点关注',
        originalUrl: 'https://www.cde.org.cn/example/0088',
        impactLevel: 'high',
      },
    ],
    trend7Days: [
      { date: '2026-12-21', count: 3 },
      { date: '2026-12-22', count: 4 },
    ],
    byClassification: { 指导原则: 6, 公告: 5 },
    ...overrides,
  }
}

export function buildRegulatoryDocumentDetail(
  overrides?: Partial<RegulatoryDocumentDetail>,
): RegulatoryDocumentDetail {
  return {
    ...buildRegulatoryDocument(),
    sourceName: '国家药审中心 CDE',
    detailText: '为进一步规范化学原料药再注册技术要求，制定本指导原则。',
    relatedDocuments: [
      {
        ...buildRegulatoryDocument({
          id: 'reg-doc-rel-1',
          title: '原料药变更研究技术指导原则',
          publishDate: '2026-10-12',
        }),
      },
    ],
    ...overrides,
  }
}

export function buildDocxTask(overrides?: Partial<DocxTranslationTaskSchema>): DocxTranslationTaskSchema {
  return {
    id: 'task-1',
    job_ref: 'job-ref-1',
    status: 'done',
    source_count: 1,
    success_count: 1,
    fail_count: 0,
    first_source_filename: '3.2.S.2.2_Manufacturing_Process.docx',
    source_lang: 'en',
    target_lang: 'zh',
    mode: 'bilingual',
    elapsed_seconds: 12.5,
    total_file_size: 40960,
    created_at: '2026-12-20T10:00:00Z',
    created_by_name: '陈注册',
    can_delete: true,
    can_retranslate: true,
    ...overrides,
  }
}

export function buildDocxGlossaryTerm(overrides?: Partial<DocxGlossaryTermSchema>): DocxGlossaryTermSchema {
  return {
    id: 'term-1',
    term_en: 'Active Pharmaceutical Ingredient',
    term_zh: '活性药物成分（原料药）',
    is_enabled: true,
    source: 'manual',
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    ...overrides,
  }
}

export function buildProductDossierListItem(
  overrides?: Partial<ProductDossierListSchema>,
): ProductDossierListSchema {
  return {
    id: 'dossier-1',
    product_name: '美罗培南原料药',
    sterile_type: '无菌',
    manufacturer: '丽珠合成制药',
    status: 'draft',
    parse_status: 'completed',
    chapter_count: 14,
    created_at: '2026-12-01T08:00:00Z',
    updated_at: '2026-12-10T08:00:00Z',
    ...overrides,
  }
}

export function buildProductDossierDetail(overrides?: Partial<ProductDossierSchema>): ProductDossierSchema {
  return {
    ...buildProductDossierListItem(),
    template_original_product_name: '模板品种A',
    template_original_manufacturer: '原模板厂商',
    parse_error: null,
    source_templates_path: '/templates/dossier-1',
    working_path: '/working/dossier-1',
    assets_path: '/assets/dossier-1',
    outputs_path: '/outputs/dossier-1',
    ...overrides,
  }
}

export function buildChapter(overrides?: Partial<ChapterSchema>): ChapterSchema {
  return {
    id: 'chap-1',
    parent_id: null,
    chapter_code: '3.2.S.1',
    chapter_title: '基本信息',
    level: 1,
    sort_order: 1,
    has_content: true,
    has_assets: false,
    asset_count: 0,
    source_file: '3.2.S.1.docx',
    working_file: '3.2.S.1_work.docx',
    children: [],
    ...overrides,
  }
}

export interface RegistrationHandlersOptions {
  projects?: ProjectSchema[]
  projectKpi?: ProjectKpiSchema
  projectLogs?: ProgressLogSchema[]
  drugs?: DrugWithStageSchema[]
  drugPrediction?: DrugPredictionSchema
  authorizationLetters?: AuthorizationLetterListItemSchema[]
  authorizationProducts?: ProductInfoSchema[]
  authorizationFilterOptions?: AuthorizationLetterFilterOptionsSchema
  authorizationTrails?: AuthorizationLetterTrailSchema[]
  referenceStandards?: ReferenceStandardListItemSchema[]
  ledgerSummary?: LedgerSummarySchema
  domesticApprovals?: DomesticApprovalSchema[]
  overseasApprovals?: OverseasApprovalSchema[]
  internationalReviews?: InternationalReviewSchema[]
  coppCertificates?: CoppCertificateSchema[]
  wcCertificates?: WcCertificateSchema[]
  reviewingDrugs?: ReviewingDrugItemSchema[]
  regulatoryDashboard?: RegulatoryDashboardData
  regulatorySummary?: RegulatorySummaryStats
  regulatoryDocuments?: RegulatoryDocument[]
  regulatoryDocumentDetail?: RegulatoryDocumentDetail
  docxTasks?: DocxTranslationTaskSchema[]
  docxRunningTasks?: DocxTranslationTaskSchema[]
  docxTaskDetail?: DocxTranslationTaskDetailSchema
  docxGlossaryTerms?: DocxGlossaryTermSchema[]
  dossiers?: ProductDossierListSchema[]
  dossierDetail?: ProductDossierSchema
  chapterTree?: ChapterSchema[]
  auth?: SharedAuthOptions
}

export function createRegistrationHandlers(
  recorder?: RequestRecorder,
  options: RegistrationHandlersOptions = {},
): HttpHandler[] {
  const projects = options.projects ?? [buildRegistrationProject()]
  const projectKpi = options.projectKpi ?? buildProjectKpi()
  const projectLogs = options.projectLogs ?? [buildProgressLog()]
  const drugs = options.drugs ?? [buildDrug()]
  const drugPrediction = options.drugPrediction ?? buildDrugPrediction()
  const authorizationLetters = options.authorizationLetters ?? [buildAuthorizationLetter()]
  const authorizationProducts = options.authorizationProducts ?? [
    { product_name: '盐酸万古霉素', registration_number: 'Y20250000456' },
  ]
  const authorizationFilterOptions = options.authorizationFilterOptions ?? {
    products: ['盐酸万古霉素'],
    years: [2026],
  }
  const authorizationTrails = options.authorizationTrails ?? [
    {
      id: 'trail-1',
      letter_id: 'letter-1',
      action: 'generate',
      detail: '使用标准模板生成授权书',
      created_by: 'user-reg-1',
      created_by_name: '陈注册',
      created_at: '2026-12-01T10:00:00Z',
    },
  ]
  const referenceStandards = options.referenceStandards ?? [buildReferenceStandard()]
  const ledgerSummary = options.ledgerSummary ?? buildLedgerSummary()
  const domesticApprovals = options.domesticApprovals ?? [buildDomesticApproval()]
  const overseasApprovals = options.overseasApprovals ?? [buildOverseasApproval()]
  const internationalReviews = options.internationalReviews ?? []
  const coppCertificates = options.coppCertificates ?? []
  const wcCertificates = options.wcCertificates ?? []
  const reviewingDrugs = options.reviewingDrugs ?? []
  const regulatoryDashboard = options.regulatoryDashboard ?? buildRegulatoryDashboard()
  const regulatorySummary = options.regulatorySummary ?? {
    totalCount: 25,
    todayNewCount: 4,
    unreadNewCount: 2,
    lastSyncTime: '2026-12-22T07:00:00Z',
    lastSyncStatus: 'success',
  }
  const regulatoryDocuments = options.regulatoryDocuments ?? [buildRegulatoryDocument()]
  const regulatoryDocumentDetail = options.regulatoryDocumentDetail ?? buildRegulatoryDocumentDetail()
  const docxTasks = options.docxTasks ?? [buildDocxTask()]
  // 默认无 running 任务，避免触发 3s/5s 轮询定时器
  const docxRunningTasks = options.docxRunningTasks ?? []
  const docxTaskDetail = options.docxTaskDetail ?? {
    task: docxTasks[0] ?? buildDocxTask(),
    files: [
      {
        id: 'file-1',
        source_filename: '3.2.S.2.2_Manufacturing_Process.docx',
        output_filename: '3.2.S.2.2_Manufacturing_Process_bilingual.docx',
        output_kind: 'bilingual',
        success: true,
        success_rate: 100,
        translated_units: 42,
        total_units: 42,
        file_size: 46080,
        error: null,
      },
    ],
    warnings: [],
  }
  const docxGlossaryTerms = options.docxGlossaryTerms ?? [buildDocxGlossaryTerm()]
  const dossiers = options.dossiers ?? [buildProductDossierListItem()]
  const dossierDetail = options.dossierDetail ?? buildProductDossierDetail()
  const chapterTree = options.chapterTree ?? [buildChapter()]

  return [
    ...createSharedAuthHandlers(recorder, {
      permissions: ['registration:admin:read', 'platform:module-setting:manage'],
      moduleContacts: {
        module_code: 'registration',
        module_name: '注册管理',
        delegates: [],
        owners: [],
      },
      ...options.auth,
    }),

    // ── 授权书与标准物质说明书 ──
    mockTypedGet(
      '/api/v1/registration/authorization-letters/products',
      () => ({
        code: 200,
        message: 'success',
        data: authorizationProducts,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/registration/authorization-letters/filter-options',
      () => ({
        code: 200,
        message: 'success',
        data: authorizationFilterOptions,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/registration/authorization-letters/{letter_id}/trails',
      () => ({
        code: 200,
        message: 'success',
        data: authorizationTrails,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/registration/authorization-letters',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: authorizationLetters,
        meta: {
          page: Number(url.searchParams.get('page') ?? 1),
          page_size: Number(url.searchParams.get('page_size') ?? 20),
          total: authorizationLetters.length,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/registration/reference-standards',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: referenceStandards,
        meta: {
          page: Number(url.searchParams.get('page') ?? 1),
          page_size: Number(url.searchParams.get('page_size') ?? 20),
          total: referenceStandards.length,
        },
      }),
      recorder,
    ),

    // ── 注册项目 ──
    mockTypedGet(
      '/api/v1/registration/projects/kpi',
      () => ({
        code: 200,
        message: 'success',
        data: projectKpi,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/registration/projects/{project_id}/logs',
      () => ({
        code: 200,
        message: 'success',
        data: projectLogs,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/registration/projects/',
      () => ({
        code: 200,
        message: 'success',
        data: projects,
      }),
      recorder,
    ),

    // ── 申报审评进度 ──
    mockTypedGet(
      '/api/v1/registration/drugs/nodes',
      () => ({
        code: 200,
        message: 'success',
        data: [
          { index: 1, name: '受理', days: 5 },
          { index: 3, name: '专业审评', days: 120 },
        ],
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/registration/drugs/{drug_id}/prediction',
      ({ params }) => ({
        code: 200,
        message: 'success',
        data: { ...drugPrediction, drug_id: String(params.drug_id ?? drugPrediction.drug_id) },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/registration/drugs',
      () => ({
        code: 200,
        message: 'success',
        data: drugs,
      }),
      recorder,
    ),

    // ── 注册台账 ──
    mockTypedGet(
      '/api/v1/registration/ledger/summary',
      () => ({
        code: 200,
        message: 'success',
        data: ledgerSummary,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/registration/ledger/domestic-approvals',
      () => ({
        code: 200,
        message: 'success',
        data: domesticApprovals,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/registration/ledger/overseas-approvals',
      () => ({
        code: 200,
        message: 'success',
        data: overseasApprovals,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/registration/ledger/international-reviews',
      () => ({
        code: 200,
        message: 'success',
        data: internationalReviews,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/registration/ledger/copp-certificates',
      () => ({
        code: 200,
        message: 'success',
        data: coppCertificates,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/registration/ledger/wc-certificates',
      () => ({
        code: 200,
        message: 'success',
        data: wcCertificates,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/registration/ledger/reviewing',
      () => ({
        code: 200,
        message: 'success',
        data: reviewingDrugs,
      }),
      recorder,
    ),

    // ── 法规跟踪 ──
    mockTypedGet(
      '/api/v1/registration/regulatory-tracker/dashboard',
      () => ({
        code: 200,
        message: 'success',
        data: regulatoryDashboard,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/registration/regulatory-tracker/summary',
      () => ({
        code: 200,
        message: 'success',
        data: regulatorySummary,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/registration/regulatory-documents/{doc_id}/detail',
      () => ({
        code: 200,
        message: 'success',
        data: regulatoryDocumentDetail,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/registration/regulatory-documents',
      ({ url }) => {
        const page = Number(url.searchParams.get('page') ?? 1)
        const pageSize = Number(url.searchParams.get('pageSize') ?? 50)
        return {
          code: 200,
          message: 'success',
          data: {
            items: regulatoryDocuments,
            total: regulatoryDocuments.length,
            page,
            pageSize,
            totalPages: Math.max(1, Math.ceil(regulatoryDocuments.length / pageSize)),
          },
        }
      },
      recorder,
    ),
    mockTypedGet(
      '/api/v1/registration/sync-jobs',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: {
          items: [],
          total: 0,
          page: Number(url.searchParams.get('page') ?? 1),
          pageSize: Number(url.searchParams.get('pageSize') ?? 20),
          totalPages: 0,
        },
      }),
      recorder,
    ),

    // ── 文档翻译 ──
    mockTypedGet(
      '/api/v1/registration/docx-translator/tasks/{task_id}',
      () => ({
        code: 200,
        message: 'success',
        data: docxTaskDetail,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/registration/docx-translator/tasks',
      ({ url }) => {
        const isRunningMine =
          url.searchParams.get('status') === 'running' && url.searchParams.get('mine') === 'true'
        const list = isRunningMine ? docxRunningTasks : docxTasks
        return {
          code: 200,
          message: 'success',
          data: list,
          meta: {
            page: Number(url.searchParams.get('page') ?? 1),
            page_size: Number(url.searchParams.get('page_size') ?? 20),
            total: list.length,
          },
        }
      },
      recorder,
    ),
    mockTypedGet(
      '/api/v1/registration/docx-translator/jobs',
      () => ({
        code: 200,
        message: 'success',
        data: { items: [] },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/registration/docx-translator/glossary',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: docxGlossaryTerms,
        meta: {
          page: Number(url.searchParams.get('page') ?? 1),
          page_size: Number(url.searchParams.get('page_size') ?? 20),
          total: docxGlossaryTerms.length,
        },
      }),
      recorder,
    ),

    // ── 申报资料撰写 ──
    mockTypedGet(
      '/api/v1/registration/dossier-writer/products/{dossier_id}/chapters',
      () => ({
        code: 200,
        message: 'success',
        data: chapterTree,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/registration/dossier-writer/products/{dossier_id}',
      () => ({
        code: 200,
        message: 'success',
        data: dossierDetail,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/registration/dossier-writer/products',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: {
          items: dossiers,
          total: dossiers.length,
          skip: Number(url.searchParams.get('skip') ?? 0),
          limit: Number(url.searchParams.get('limit') ?? 100),
        },
      }),
      recorder,
    ),
  ]
}
