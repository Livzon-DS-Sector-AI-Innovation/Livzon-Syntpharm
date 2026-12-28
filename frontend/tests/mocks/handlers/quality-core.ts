import type { HttpHandler } from 'msw'
import type { components } from '@/types/generated/schema'
import { mockTypedGet, type RequestRecorder } from '../../utils/typed-msw'

type Schemas = components['schemas']

// ── CPV 默认夹具 ───────────────────────────────────────────────

export const DEFAULT_CPV_PRODUCTS: Schemas['CpvProductListResponse'][] = [
  {
    id: 'cpv-prod-1',
    name: '艾普拉唑原料药',
    qc_product_id: 'qc-prod-1',
    specification: '10mg/片',
    process_version: 'V3.2',
    status: 'active',
    description: '持续工艺确认主品种',
    created_at: '2026-01-10T08:00:00Z',
    updated_at: '2026-03-20T08:00:00Z',
    created_by: 'u-qa',
    updated_by: 'u-qa',
    abbr: 'ILP',
    std_codes: ['CP2025', 'USP43'],
    batch_count: 18,
    cqa_item_count: 6,
    cpp_parameter_count: 4,
    cqa_parameter_count: 6,
    cpp_batch_count: 18,
    cqa_batch_count: 18,
    last_batch_no: 'ILP260301',
    avg_value: 99.6,
    cpk_value: 1.68,
    abnormal_batch_count: 1,
  },
]

export const DEFAULT_CPV_PRODUCT: Schemas['CpvProductResponse'] = {
  id: 'cpv-prod-1',
  name: '艾普拉唑原料药',
  qc_product_id: 'qc-prod-1',
  specification: '10mg/片',
  process_version: 'V3.2',
  status: 'active',
  description: '持续工艺确认主品种',
  created_at: '2026-01-10T08:00:00Z',
  updated_at: '2026-03-20T08:00:00Z',
  created_by: 'u-qa',
  updated_by: 'u-qa',
}

export const DEFAULT_CPV_PARAMETERS: Schemas['CpvParameterResponse'][] = [
  {
    id: 'cpp-param-1',
    product_id: 'cpv-prod-1',
    parameter_type: 'CPP',
    name: '反应温度',
    code: 'TEMP-01',
    unit: '℃',
    lower_limit: 55,
    upper_limit: 65,
    control_lower: 57,
    control_upper: 63,
    target_value: 60,
    is_enabled: true,
    sort_order: 1,
    created_at: '2026-01-10T08:00:00Z',
    updated_at: '2026-01-10T08:00:00Z',
  },
]

export const DEFAULT_CPV_WIDE_BATCHES: Schemas['CpvBatchWideResponse'][] = [
  {
    id: 'cpp-batch-1',
    batch_no: 'ILP260301',
    production_date: '2026-03-01',
    data_type: 'CPP',
    source: 'manual',
    parameters: {
      'cpp-param-1': { value: 60.2, judge: 'normal' },
    },
    has_abnormal: false,
  },
  {
    id: 'cpp-batch-2',
    batch_no: 'ILP260302',
    production_date: '2026-03-08',
    data_type: 'CPP',
    source: 'manual',
    parameters: {
      'cpp-param-1': { value: 61.1, judge: 'normal' },
    },
    has_abnormal: false,
  },
]

export const DEFAULT_CPV_OVERVIEW: Schemas['CpvOverview'] = {
  cqa: {
    batch_count: 18,
    standard_code: 'CP2025',
    rows: [
      {
        name: '含量测定',
        order: 1,
        item_count: 1,
        is_quant: true,
        item_id: 'qc-item-1',
        item_name: '含量',
        cp: 1.82,
        cpk: 1.68,
        grade: 'excellent',
        reason: null,
        qual_total: 0,
        qual_ok: 0,
        qual_bad: 0,
      },
    ],
  },
  cpp: {
    batch_count: 2,
    rows: [
      {
        id: 'cpp-param-1',
        name: '反应温度',
        unit: '℃',
        lower_limit: 55,
        upper_limit: 65,
        control_lower: 57,
        control_upper: 63,
        last_value: '61.1',
        last_batch_no: 'ILP260302',
        over_control: 0,
        over_internal: 0,
        status: 'normal',
      },
    ],
  },
}

const DEFAULT_CQA_ITEM: Schemas['CpvCqaItem'] = {
  id: 'qc-item-1',
  name: '含量',
  unit: '%',
  value_type: 'quant',
  is_quant: true,
  usl: 102,
  lsl: 98,
  internal_upper: 101.5,
  internal_lower: 98.5,
  stage: null,
  sub_label: null,
  sort_order: 1,
}

export const DEFAULT_CPV_CQA_CHIPS: Schemas['CpvCqaChipsData'] = {
  standard_code: 'CP2025',
  standard_id: 'qc-std-1',
  standards: [{ id: 'qc-std-1', code: 'CP2025' }],
  chips: [
    {
      name: '含量测定',
      order: 1,
      item_count: 1,
      items: [DEFAULT_CQA_ITEM],
    },
  ],
}

export const DEFAULT_CPV_CQA_ANALYSIS: Schemas['CpvCqaAnalysis'] = {
  cqa_name: '含量测定',
  standard_code: 'CP2025',
  standard_id: 'qc-std-1',
  item: DEFAULT_CQA_ITEM,
  items: [DEFAULT_CQA_ITEM],
  stats: {
    sample_count: 2,
    minimum: 99.4,
    maximum: 99.8,
    median: 99.6,
    mean: 99.6,
    std_dev: 0.2,
    usl: 102,
    lsl: 98,
    internal_upper: 101.5,
    internal_lower: 98.5,
    cp: 1.82,
    cpk: 1.68,
    grade: 'excellent',
    grade_reason: null,
    over_internal_count: 0,
    over_legal_count: 0,
    trend_direction: 'stable',
    missing_date_count: 0,
  },
  series: [
    { batch_no: 'ILP260301', production_date: '2026-03-01', value: 99.4, actual_value: '99.4%', judge: 'normal' },
    { batch_no: 'ILP260302', production_date: '2026-03-08', value: 99.8, actual_value: '99.8%', judge: 'normal' },
  ],
  qual_items: [],
  qual_rows: [],
  batch_count: 2,
  truncated: false,
  missing_date_count: 0,
}

// ── 偏差台账与部门联系人默认夹具 ───────────────────────────────

export const DEFAULT_DEPARTMENT_CONTACTS: Schemas['DepartmentContactItem'][] = [
  {
    id: 'dc-1',
    department: '合成车间',
    dept_head_id: 'u-dept-1',
    dept_head_name: '张工',
    dept_head_avatar: null,
    production_head_id: 'u-prod-1',
    production_head_name: '李主管',
    production_head_avatar: null,
    quality_head_id: 'u-qa-1',
    quality_head_name: '王经理',
    quality_head_avatar: null,
    qa_reviewer_id: 'u-qar-1',
    qa_reviewer_name: '赵QA',
    qa_reviewer_avatar: null,
    qa_head_id: 'u-qah-1',
    qa_head_name: '钱部长',
    qa_head_avatar: null,
    qa_staff_ids: [],
    qa_staff_names: [],
    qa_staff_avatars: [],
    gmp_staff_ids: [],
    gmp_staff_names: [],
    gmp_staff_avatars: [],
    additional_contacts: [],
    additional_contact_names: [],
    additional_contact_avatars: [],
    is_production_workshop: true,
    updated_at: '2026-03-10T09:00:00Z',
  },
]

export const DEFAULT_DEVIATION_NOTIFY: Schemas['NotifySettingsItem'] = {
  enabled: true,
  chat_id: 'oc_quality_dev_group',
  events: {
    flow: true,
    ai_done: true,
    overdue: true,
    weekly: true,
    gmp_group: false,
  },
}

export const DEFAULT_DEVIATION_STATISTICS: Schemas['LedgerStatisticsData'] = {
  total: 12,
  pending: 4,
  returned: 1,
  closed: 7,
  overdue: 2,
  today_review_count: 3,
  department_distribution: [
    { name: '合成车间', count: 8 },
    { name: '精烘包车间', count: 4 },
  ],
  status_distribution: [
    { status: 'investigating', label: '调查中', count: 4 },
    { status: 'closed', label: '已关闭', count: 7 },
  ],
  step_breakdown: [
    { step: 'investigation', label: '调查阶段', role_label: '调查人', status: 'investigating', count: 4 },
  ],
}

export const DEFAULT_DEVIATION_ITEMS: Schemas['LedgerItem'][] = [
  {
    id: 'dev-1',
    code: 'DEV-2026-001',
    final_code: null,
    display_code: 'DEV-2026-001',
    title: '合成釜温度短时超限偏差',
    department: '合成车间',
    discovery_date: '2026-03-12',
    status: 'investigating',
    status_label: '调查中',
    is_overdue: false,
    overdue_days: 0,
    current_handler: '张工',
    current_handlers: [{ id: 'u-dept-1', name: '张工', avatar_url: null }],
    deviation_level: 'minor',
    level_label: '次要偏差',
    reporter_name: '陈员',
    reporter: { id: 'u-rep-1', name: '陈员', avatar_url: null },
    handler_names: ['张工'],
    handlers: [{ id: 'u-dept-1', name: '张工', avatar_url: null }],
    returned_step: null,
    returned_step_label: null,
    returned_by: null,
    returned_by_name: null,
    returned_at: null,
    returned_from_step: null,
    returned_from_step_label: null,
    can_delete: true,
    can_manage_edit: false,
    created_at: '2026-03-12T08:30:00Z',
  },
]

export const DEFAULT_DEVIATION_DETAIL: Schemas['LedgerDetail'] = {
  ...DEFAULT_DEVIATION_ITEMS[0],
  discovery_location: '一车间 3 号反应釜',
  affected_items: '艾普拉唑中间体',
  batch_number: 'ILP260312',
  description: '反应阶段夹套水温波动，温度短暂达到 65.8℃。',
  needs_cross_dept_review: false,
  can_operate: true,
  can_early_close: false,
  viewer_is_quality_head: false,
  viewer_is_superuser: false,
  editable: true,
  can_edit_investigation: true,
  can_edit_cross_dept: false,
  can_delete_attachment: true,
  ai_analysis_saved: false,
  can_upload_report: true,
  default_analysis_type: 'full',
  attachments: [],
  investigation_records: [],
  investigation_drafts: [],
  cross_dept_reviewers: [],
}

// ── 质量检验报表（QC Report）默认夹具 ──────────────────────────

export const DEFAULT_QC_PRODUCTS: Schemas['QcProductListItem'][] = [
  {
    id: 'qc-prod-1',
    name: '艾普拉唑原料药',
    abbr: 'ILP',
    category: '原料药',
    quality_standard: 'CP2025',
    standard_count: 2,
    standard_codes: ['CP2025', 'USP43'],
    status: 'active',
    last_inspected_at: '2026-03-20T10:00:00Z',
    batch_count: 25,
    normal_count: 23,
    oos_count: 1,
    internal_count: 1,
    trend_count: 0,
    pending_count: 0,
    pass_rate: 96,
    top_level: 'oos',
  },
]

export const DEFAULT_QC_PRODUCT: Schemas['QcProductResponse'] = {
  id: 'qc-prod-1',
  name: '艾普拉唑原料药',
  abbr: 'ILP',
  category: '原料药',
  quality_standard: 'CP2025',
  source_file_name: 'ILP检验台账.xlsx',
  status: 'active',
  last_inspected_at: '2026-03-20T10:00:00Z',
  created_at: '2026-01-05T08:00:00Z',
  updated_at: '2026-03-20T10:00:00Z',
}

export const DEFAULT_QC_ATTENTION_BATCHES: Schemas['QcAttentionBatch'][] = [
  {
    product_id: 'qc-prod-1',
    product_name: '艾普拉唑原料药',
    batch_id: 'qc-batch-1',
    batch_no: 'ILP260301',
    level: 'oos',
    reason: '有关物质超法定限值',
  },
]

export const DEFAULT_QC_STANDARDS: Schemas['QcStandardResponse'][] = [
  {
    id: 'qc-std-1',
    product_id: 'qc-prod-1',
    code: 'CP2025',
    name: '中国药典 2025',
    version: '2025',
    is_default: true,
    sort_order: 1,
    cqa_item_count: 1,
  },
  {
    id: 'qc-std-2',
    product_id: 'qc-prod-1',
    code: 'USP43',
    name: '美国药典 USP43',
    version: '43',
    is_default: false,
    sort_order: 2,
    cqa_item_count: 1,
  },
]

export const DEFAULT_QC_ITEMS: Schemas['QcItemResponse'][] = [
  {
    id: 'qc-item-1',
    product_id: 'qc-prod-1',
    standard_id: 'qc-std-1',
    is_applicable: true,
    item_no: 1,
    item_name: '含量测定',
    standard_item_name: '含量',
    standard_source: 'CP2025',
    column_group_start: null,
    sub_label: null,
    value_type: 'numeric',
    unit: '%',
    legal_text: '98.0~102.0%',
    internal_text: '98.5~101.5%',
    sigma_text: null,
    source_column: 'D',
    is_record_only: false,
    sigma_basis_period: null,
    sigma_updated_by: null,
    sigma_updated_at: null,
    sort_order: 1,
    is_enabled: true,
    cqa_group: '含量测定',
    is_cqa: true,
  },
]

export const DEFAULT_QC_BATCH_PAGE: Schemas['QcBatchPageData'] = {
  total: 25,
  page: 1,
  page_size: 20,
  items: [
    {
      id: 'qc-batch-1',
      batch_no: 'ILP260301',
      standard_id: 'qc-std-1',
      level: 'normal',
      note: '正常放行',
      entered_by_name: '周检',
      source: 'import',
      created_at: '2026-03-01T10:00:00Z',
      values: { 'qc-item-1': '99.6%' },
      levels: { 'qc-item-1': 'normal' },
    },
  ],
}

export const DEFAULT_QC_STATS: Schemas['QcStatsResponse'] = {
  total: 25,
  oos: 1,
  internal: 1,
  trend: 0,
  normal: 23,
  skip: 0,
  pending: 0,
}

// ── 试剂库存提醒默认夹具（模块配置页签）───────────────────────

export const DEFAULT_REAGENT_REMINDER_CONFIG: Schemas['ReagentReminderConfigData'] = {
  feishu_app_id: 'cli_quality_reagent',
  feishu_app_secret: '****secret',
  feishu_chat_id: 'oc_reagent_alert',
  low_stock_threshold: 3,
  is_enabled: true,
  last_remind_time: '2026-03-20T08:00:00Z',
  last_remind_content: '2 项低库存试剂',
}

export const DEFAULT_REAGENT_LOW_STOCK: Schemas['LowStockItem'][] = [
  {
    reagent_name: '色谱纯乙腈',
    count: 2,
    statuses: '低库存',
    units: '瓶',
    latest_arrival: '2026-03-01',
    is_enabled: true,
  },
]

export interface QualityCoreHandlerOverrides {
  cpvProducts?: Schemas['CpvProductListResponse'][]
  cpvProduct?: Schemas['CpvProductResponse']
  cpvParameters?: Schemas['CpvParameterResponse'][]
  cpvWideBatches?: Schemas['CpvBatchWideResponse'][]
  cpvWideTotal?: number
  cpvOverview?: Schemas['CpvOverview'] | null
  cpvCqaChips?: Schemas['CpvCqaChipsData']
  cpvCqaAnalysis?: Schemas['CpvCqaAnalysis']
  departmentContacts?: Schemas['DepartmentContactItem'][]
  deviationNotify?: Schemas['NotifySettingsItem']
  deviationStatistics?: Schemas['LedgerStatisticsData']
  deviationItems?: Schemas['LedgerItem'][]
  deviationTotal?: number
  deviationDetail?: Schemas['LedgerDetail']
  qcProducts?: Schemas['QcProductListItem'][]
  qcProduct?: Schemas['QcProductResponse']
  qcAttentionBatches?: Schemas['QcAttentionBatch'][]
  qcStandards?: Schemas['QcStandardResponse'][]
  qcItems?: Schemas['QcItemResponse'][]
  qcBatches?: Schemas['QcBatchPageData']
  qcStats?: Schemas['QcStatsResponse']
  reagentReminderConfig?: Schemas['ReagentReminderConfigData'] | null
  reagentLowStock?: Schemas['LowStockItem'][]
}

export function createQualityCoreHandlers(
  recorder?: RequestRecorder,
  overrides: QualityCoreHandlerOverrides = {},
): HttpHandler[] {
  const cpvProducts = overrides.cpvProducts ?? DEFAULT_CPV_PRODUCTS
  const cpvWide = overrides.cpvWideBatches ?? DEFAULT_CPV_WIDE_BATCHES
  const devItems = overrides.deviationItems ?? DEFAULT_DEVIATION_ITEMS
  const lowStock = overrides.reagentLowStock ?? DEFAULT_REAGENT_LOW_STOCK

  return [
    // CPV（静态路由先于动态参数路由）
    mockTypedGet(
      '/api/v1/quality/cpv/products',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: cpvProducts,
        meta: {
          page: Number(url.searchParams.get('page') ?? '1'),
          page_size: Number(url.searchParams.get('page_size') ?? '20'),
          total: cpvProducts.length,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/cpv/qc-products',
      () => ({ code: 200, message: 'success', data: [] }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/cpv/products/{product_id}/parameters',
      () => ({ code: 200, message: 'success', data: overrides.cpvParameters ?? DEFAULT_CPV_PARAMETERS }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/cpv/products/{product_id}/cpp',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: cpvWide,
        meta: {
          page: Number(url.searchParams.get('page') ?? '1'),
          page_size: Number(url.searchParams.get('page_size') ?? '20'),
          total: overrides.cpvWideTotal ?? cpvWide.length,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/cpv/products/{product_id}/overview',
      () => ({
        code: 200,
        message: 'success',
        data: overrides.cpvOverview === undefined ? DEFAULT_CPV_OVERVIEW : overrides.cpvOverview,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/cpv/products/{cpv_product_id}/cqa/chips',
      () => ({ code: 200, message: 'success', data: overrides.cpvCqaChips ?? DEFAULT_CPV_CQA_CHIPS }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/cpv/products/{cpv_product_id}/cqa/analysis',
      () => ({ code: 200, message: 'success', data: overrides.cpvCqaAnalysis ?? DEFAULT_CPV_CQA_ANALYSIS }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/cpv/products/{product_id}',
      () => ({ code: 200, message: 'success', data: overrides.cpvProduct ?? DEFAULT_CPV_PRODUCT }),
      recorder,
    ),

    // 部门联系人 & 偏差通知
    mockTypedGet(
      '/api/v1/quality/department-contacts/member-options',
      () => ({ code: 200, message: 'success', data: { items: [] } }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/department-contacts',
      () => {
        const items = overrides.departmentContacts ?? DEFAULT_DEPARTMENT_CONTACTS
        return { code: 200, message: 'success', data: { items, total: items.length } }
      },
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/deviation/notify',
      () => ({ code: 200, message: 'success', data: overrides.deviationNotify ?? DEFAULT_DEVIATION_NOTIFY }),
      recorder,
    ),

    // 偏差台账（静态路由先于 {ledger_id}）
    mockTypedGet(
      '/api/v1/quality/deviation/ledger/statistics',
      () => ({
        code: 200,
        message: 'success',
        data: overrides.deviationStatistics ?? DEFAULT_DEVIATION_STATISTICS,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/deviation/ledger/department-options',
      () => ({
        code: 200,
        message: 'success',
        data: {
          items: [
            { value: '合成车间', label: '合成车间' },
            { value: '精烘包车间', label: '精烘包车间' },
          ],
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/deviation/ledger/department-contact-options',
      () => ({
        code: 200,
        message: 'success',
        data: { items: [{ value: '合成车间', label: '合成车间' }] },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/deviation/ledger/status-options',
      () => ({
        code: 200,
        message: 'success',
        data: {
          items: [
            { value: 'investigating', label: '调查中' },
            { value: 'closed', label: '已关闭' },
          ],
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/deviation/ledger/{ledger_id}/attachment-comments/summary',
      () => ({ code: 200, message: 'success', data: { items: [] } }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/deviation/ledger/{ledger_id}',
      () => ({ code: 200, message: 'success', data: overrides.deviationDetail ?? DEFAULT_DEVIATION_DETAIL }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/deviation/ledger',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: {
          items: devItems,
          total: overrides.deviationTotal ?? devItems.length,
          page: Number(url.searchParams.get('page') ?? '1'),
          page_size: Number(url.searchParams.get('page_size') ?? '10'),
        },
      }),
      recorder,
    ),

    // QC Report（质量检验报表）
    mockTypedGet(
      '/api/v1/quality/qc-report/attention-batches',
      () => ({
        code: 200,
        message: 'success',
        data: overrides.qcAttentionBatches ?? DEFAULT_QC_ATTENTION_BATCHES,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/qc-report/products/{product_id}/standards',
      () => ({ code: 200, message: 'success', data: overrides.qcStandards ?? DEFAULT_QC_STANDARDS }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/qc-report/products/{product_id}/items',
      () => ({ code: 200, message: 'success', data: overrides.qcItems ?? DEFAULT_QC_ITEMS }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/qc-report/products/{product_id}/batches',
      ({ url }) => {
        const base = overrides.qcBatches ?? DEFAULT_QC_BATCH_PAGE
        return {
          code: 200,
          message: 'success',
          data: {
            ...base,
            page: Number(url.searchParams.get('page') ?? String(base.page)),
            page_size: Number(url.searchParams.get('page_size') ?? String(base.page_size)),
          },
        }
      },
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/qc-report/products/{product_id}/stats',
      () => ({ code: 200, message: 'success', data: overrides.qcStats ?? DEFAULT_QC_STATS }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/qc-report/products/{product_id}',
      () => ({ code: 200, message: 'success', data: overrides.qcProduct ?? DEFAULT_QC_PRODUCT }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/qc-report/products',
      () => ({ code: 200, message: 'success', data: overrides.qcProducts ?? DEFAULT_QC_PRODUCTS }),
      recorder,
    ),

    // 试剂库存提醒
    mockTypedGet(
      '/api/v1/quality/reagent-reminder/config',
      () => ({
        code: 200,
        message: 'success',
        data:
          overrides.reagentReminderConfig === undefined
            ? DEFAULT_REAGENT_REMINDER_CONFIG
            : overrides.reagentReminderConfig,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/reagent-reminder/low-stock',
      () => ({
        code: 200,
        message: 'success',
        data: { count: lowStock.length, items: lowStock },
      }),
      recorder,
    ),
  ]
}
