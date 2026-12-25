import type { HttpHandler } from 'msw'
import type { components } from '@/types/generated/schema'
import { mockTypedGet, type RequestRecorder } from '../../utils/typed-msw'

type Schemas = components['schemas']

// ── 原料报告单默认夹具 ─────────────────────────────────────────

export const DEFAULT_MATERIAL_REPORTS: Schemas['ReportListItem'][] = [
  {
    id: 'mr-1',
    report_no: 'MR-202603-001',
    template_id: 'tpl-1',
    template_name: '原料药检验报告模板',
    report_title: '枸橼酸铋钾入厂检验报告',
    report_date: '2026-03-10',
    status: 'draft',
    created_at: '2026-03-10T09:00:00Z',
  },
]

export const DEFAULT_MATERIAL_REPORT_TEMPLATES: Schemas['TemplateResponse'][] = [
  {
    id: 'tpl-1',
    template_name: '原料药检验报告模板',
    template_file_url: '/files/api_report_tpl.docx',
    template_description: '标准原料药 COA 模板',
    is_active: true,
    created_at: '2026-01-10T08:00:00Z',
    field_mapping: { material_name: '物料名称', batch_no: '批号' },
    table_fields: {
      columns: [
        { key: 'item', label: '检验项目', type: 'text' },
        { key: 'result', label: '检验结果', type: 'text' },
      ],
    },
  },
]

export const DEFAULT_MATERIAL_REPORT_DETAIL: Schemas['ReportDetailResponse'] = {
  ...DEFAULT_MATERIAL_REPORTS[0],
  static_data: { material_name: '枸橼酸铋钾', batch_no: 'RM260301' },
  items: [{ row_index: 0, item: '外观', result: '白色粉末' }],
  template: DEFAULT_MATERIAL_REPORT_TEMPLATES[0],
}

// ── 文档校验 / AI 日志 / SOP AI 默认夹具 ───────────────────────

export const DEFAULT_DOC_CHECK_RECORDS: Schemas['DocCheckResponse'][] = [
  {
    id: 'dc-rec-1',
    file_code: 'SOP-QC-001',
    file_name: '高效液相色谱仪操作规程.docx',
    file_type: 'SOP',
    check_type: 'full',
    status: 'completed',
    result_summary: '发现 1 项合规建议',
    total_problems: 1,
    risk_high: 1,
    risk_medium: 0,
    risk_low: 0,
    operator: '王QA',
    created_at: '2026-03-14T10:00:00Z',
    updated_at: '2026-03-14T10:05:00Z',
  },
]

export const DEFAULT_DOC_CHECK_DETAIL: Schemas['DocCheckDetailResponse'] = {
  ...DEFAULT_DOC_CHECK_RECORDS[0],
  problems: [
    {
      id: 'prob-1',
      main_id: 'dc-rec-1',
      problem_type: 'duplicate',
      risk_level: 'high',
      location: '第 4.2 节',
      description: '与 SOP-QC-002 柱温平衡步骤高度重复',
      source_file: 'SOP-QC-002',
      suggestion: '建议统一引用 SOP-QC-002',
      handle_status: 'pending',
      ignore_reason: null,
      operator: '王QA',
      created_at: '2026-03-14T10:05:00Z',
      updated_at: '2026-03-14T10:05:00Z',
    },
  ],
}

export const DEFAULT_AI_LOGS: Schemas['AiLogItem'][] = [
  {
    id: 'ailog-1',
    bill_no: 'REAG-2026-009',
    operate_type: '领用事由生成',
    operator: 'zhangsan',
    system_prompt: '你是质量合规助手',
    user_input: '乙腈日常液相分析领用',
    ai_response: '用于艾普拉唑成品含量测定流动相配制',
    error_message: null,
    tokens_used: 320,
    latency_ms: 480,
    created_at: '2026-03-15T14:20:00Z',
  },
]

export const DEFAULT_SOP_AI_RECORDS: Schemas['CheckMainResponse'][] = [
  {
    id: 'sop-rec-1',
    file_code: 'SOP-QA-018',
    file_name: '偏差调查管理规程.docx',
    file_type: 'docx',
    check_type: 'single',
    status: 'completed',
    result_summary: '共检出 2 个风险项',
    total_problems: 2,
    risk_high: 1,
    risk_medium: 1,
    risk_low: 0,
    operator: '李QA',
    created_at: '2026-03-16T09:00:00Z',
    updated_at: '2026-03-16T09:02:00Z',
  },
]

export const DEFAULT_SOP_AI_DETAIL: Schemas['CheckRecordDetail'] = {
  ...DEFAULT_SOP_AI_RECORDS[0],
  problems: [
    {
      id: 'sop-prob-1',
      problem_type: 'conflict',
      risk_level: 'high',
      location: '第 5.1 条',
      description: '偏差关闭时限与主规程不一致',
      suggestion: '统一为 30 个工作日',
      handle_status: 'pending',
      ignore_reason: null,
    },
  ],
}

// ── 业务静态数据（Static Data）默认夹具 ────────────────────────

export const DEFAULT_CHROM_COLUMNS: Schemas['ChromColumnResponse'][] = [
  {
    id: '1',
    col_code: 'COL-C18-001',
    col_type: 'C18',
    spec: '4.6×250mm, 5μm',
    manufacturer: 'Waters',
    serial_no: 'SN-C18-001',
    purchase_date: '2026-01-01',
    used_times: 120,
    max_use_times: 500,
    use_start_date: '2026-01-10',
    storage_cond_code: 'SC-COOL',
    col_status: 0,
    column_category: 1,
    location: '色谱柱柜 A1',
    remark: '艾普拉唑专用柱',
    created_at: '2026-01-01T08:00:00Z',
  },
]

export const DEFAULT_HPLC_REFERENCES: Schemas['HplcReferenceResponse'][] = [
  {
    id: '11',
    ref_code: 'REF-ILP-001',
    ref_name: '艾普拉唑对照品',
    project_name: '艾普拉唑',
    cas_no: '172152-36-2',
    spec: '100mg',
    purity: 99.82,
    quantity: 5,
    remaining_unit: 'mg',
    stock_status: '充足',
    open_date: '2026-02-01',
    expire_date: '2027-02-01',
    location: '对照品冰箱 1-A',
    has_coa: true,
    need_recal: false,
    ref_status: 0,
    created_at: '2026-02-01T08:00:00Z',
  },
]

export const DEFAULT_MEDIUMS: Schemas['MediumResponse'][] = [
  {
    id: '21',
    medium_code: 'MED-TSA-001',
    medium_name: '胰酪大豆胨琼脂培养基',
    medium_type: '干粉培养基',
    manufacturer: '广东环凯',
    batch_no: 'MED-202601',
    spec: '250g/瓶',
    storage_cond_code: 'SC-COOL',
    verify_status: '已验证',
    stock_num: 15,
    min_stock: 5,
    unit_code: '瓶',
    expire_date: '2027-06-01',
    status: 0,
    created_at: '2026-01-01T08:00:00Z',
  },
]

export const DEFAULT_STATIC_STANDARDS: Schemas['StandardResponse'][] = [
  {
    id: '31',
    std_code: 'STD-USP-001',
    std_name: '枸橼酸铋钾工作标准品',
    std_type: 'working',
    batch_no: 'STD-202601',
    manufacturer: '中检院',
    quantity: 8,
    min_stock: 2,
    unit_code: '支',
    storage_cond_code: 'SC-COOL',
    expire_date: '2027-05-01',
    std_status: 0,
    created_at: '2026-01-01T08:00:00Z',
  },
]

export const DEFAULT_STORAGE_CONDITIONS: Schemas['StorageConditionResponse'][] = [
  {
    id: '41',
    cond_code: 'SC-COOL',
    cond_name: '阴凉避光保存',
    temp_min: 2,
    temp_max: 8,
    humidity: '≤60%',
    status: 0,
    remark: '冷库 2~8℃',
    created_at: '2026-01-01T08:00:00Z',
  },
]

export interface QualityDocsStaticHandlerOverrides {
  materialReports?: typeof DEFAULT_MATERIAL_REPORTS
  materialReportsTotal?: number
  materialTemplates?: typeof DEFAULT_MATERIAL_REPORT_TEMPLATES
  docCheckRecords?: Schemas['DocCheckResponse'][]
  docCheckDetail?: Schemas['DocCheckDetailResponse']
  aiLogs?: Schemas['AiLogItem'][]
  aiLogsTotal?: number
  sopAiRecords?: Schemas['CheckMainResponse'][]
  sopAiTotal?: number
  sopAiDetail?: Schemas['CheckRecordDetail']
  chromColumns?: typeof DEFAULT_CHROM_COLUMNS
  chromColumnsTotal?: number
  hplcReferences?: typeof DEFAULT_HPLC_REFERENCES
  hplcReferencesTotal?: number
  hplcNeedRecal?: typeof DEFAULT_HPLC_REFERENCES
  mediums?: typeof DEFAULT_MEDIUMS
  mediumsTotal?: number
  staticStandards?: typeof DEFAULT_STATIC_STANDARDS
  staticStandardsTotal?: number
  storageConditions?: typeof DEFAULT_STORAGE_CONDITIONS
  storageConditionsTotal?: number
}

export function createQualityDocsStaticHandlers(
  recorder?: RequestRecorder,
  overrides: QualityDocsStaticHandlerOverrides = {},
): HttpHandler[] {
  const reports = overrides.materialReports ?? DEFAULT_MATERIAL_REPORTS
  const templates = overrides.materialTemplates ?? DEFAULT_MATERIAL_REPORT_TEMPLATES
  const docRecords = overrides.docCheckRecords ?? DEFAULT_DOC_CHECK_RECORDS
  const aiLogs = overrides.aiLogs ?? DEFAULT_AI_LOGS
  const sopRecords = overrides.sopAiRecords ?? DEFAULT_SOP_AI_RECORDS
  const chromColumns = overrides.chromColumns ?? DEFAULT_CHROM_COLUMNS
  const hplcRefs = overrides.hplcReferences ?? DEFAULT_HPLC_REFERENCES
  const mediums = overrides.mediums ?? DEFAULT_MEDIUMS
  const staticStds = overrides.staticStandards ?? DEFAULT_STATIC_STANDARDS
  const storageConds = overrides.storageConditions ?? DEFAULT_STORAGE_CONDITIONS

  return [
    // 原料检验报告单（静态路由先于 /{report_id}）
    mockTypedGet(
      '/api/v1/quality/material-report/statistics',
      () => {
        const byTemplate: Record<string, number> = {}
        let draftCount = 0
        let completedCount = 0
        let approvedCount = 0
        for (const r of reports) {
          if (r.status === 'draft') draftCount += 1
          else if (r.status === 'completed') completedCount += 1
          else if (r.status === 'approved') approvedCount += 1
          if (r.template_name) {
            byTemplate[r.template_name] = (byTemplate[r.template_name] ?? 0) + 1
          }
        }
        return {
          code: 200,
          message: 'success',
          data: {
            total_count: overrides.materialReportsTotal ?? reports.length,
            draft_count: draftCount,
            completed_count: completedCount,
            approved_count: approvedCount,
            by_template: byTemplate,
          },
        }
      },
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/material-report/template/{template_id}',
      () => ({ code: 200, message: 'success', data: templates[0] ?? null }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/material-report/template',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: {
          items: templates,
          total: templates.length,
          page: Number(url.searchParams.get('page') ?? '1'),
          page_size: Number(url.searchParams.get('page_size') ?? '20'),
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/material-report/{report_id}/images',
      () => ({ code: 200, message: 'success', data: [] }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/material-report/{report_id}',
      () => ({ code: 200, message: 'success', data: DEFAULT_MATERIAL_REPORT_DETAIL }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/material-report/',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: {
          items: reports,
          total: overrides.materialReportsTotal ?? reports.length,
          page: Number(url.searchParams.get('page') ?? '1'),
          page_size: Number(url.searchParams.get('page_size') ?? '20'),
        },
      }),
      recorder,
    ),

    // 文档校验记录（doc-check）
    mockTypedGet(
      '/api/v1/quality/records/{record_id}',
      () => ({
        code: 200,
        message: 'success',
        data: overrides.docCheckDetail ?? DEFAULT_DOC_CHECK_DETAIL,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/records',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: docRecords,
        meta: {
          page: Number(url.searchParams.get('page') ?? '1'),
          page_size: Number(url.searchParams.get('page_size') ?? '10'),
          total: docRecords.length,
        },
      }),
      recorder,
    ),

    // AI 交互日志
    mockTypedGet(
      '/api/v1/quality/ai/logs',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: {
          items: aiLogs,
          total: overrides.aiLogsTotal ?? aiLogs.length,
          page: Number(url.searchParams.get('page') ?? '1'),
          page_size: Number(url.searchParams.get('page_size') ?? '20'),
        },
      }),
      recorder,
    ),

    // SOP AI 校验记录
    mockTypedGet(
      '/api/v1/quality/sop-ai/records/{id}',
      () => ({
        code: 200,
        message: 'success',
        data: overrides.sopAiDetail ?? DEFAULT_SOP_AI_DETAIL,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/sop-ai/records',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: {
          items: sopRecords,
          total: overrides.sopAiTotal ?? sopRecords.length,
          page: Number(url.searchParams.get('page') ?? '1'),
          page_size: Number(url.searchParams.get('page_size') ?? '20'),
        },
      }),
      recorder,
    ),

    // 静态数据（Static Data：静态子路径先于 /{id}）
    mockTypedGet(
      '/api/v1/quality/static-data/dict/{dict_type}',
      () => ({
        code: 200,
        message: 'success',
        data: [{ label: '默认项', value: 'default' }],
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/static-data/storage-condition/options',
      () => ({
        code: 200,
        message: 'success',
        data: [{ label: '阴凉避光保存', value: 'SC-COOL' }],
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/static-data/unit/options',
      () => ({
        code: 200,
        message: 'success',
        data: [{ label: '瓶', value: 'bottle' }],
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/static-data/hplc-reference/need-recal',
      () => ({
        code: 200,
        message: 'success',
        data: overrides.hplcNeedRecal ?? [],
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/static-data/hplc-reference/{id}',
      () => ({ code: 200, message: 'success', data: hplcRefs[0] ?? null }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/static-data/hplc-reference',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: hplcRefs,
        meta: {
          page: Number(url.searchParams.get('page') ?? '1'),
          page_size: Number(url.searchParams.get('page_size') ?? '20'),
          total: overrides.hplcReferencesTotal ?? hplcRefs.length,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/static-data/chrom-column/{id}',
      () => ({ code: 200, message: 'success', data: chromColumns[0] ?? null }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/static-data/chrom-column',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: chromColumns,
        meta: {
          page: Number(url.searchParams.get('page') ?? '1'),
          page_size: Number(url.searchParams.get('page_size') ?? '20'),
          total: overrides.chromColumnsTotal ?? chromColumns.length,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/static-data/medium/stats',
      () => {
        const now = Date.now()
        const verified = mediums.filter((m) => m.verify_status === '已验证').length
        const pending = mediums.filter((m) => m.verify_status === '待验证').length
        const expired = mediums.filter(
          (m) => Boolean(m.expire_date) && new Date(m.expire_date as string).getTime() < now,
        ).length
        const lowStock = mediums.filter(
          (m) => (m.stock_num ?? 0) <= (m.min_stock ?? 0),
        ).length
        return {
          code: 200,
          message: 'success',
          data: { all: mediums.length, verified, pending, expired, lowStock },
        }
      },
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/static-data/medium/{id}',
      () => ({ code: 200, message: 'success', data: mediums[0] ?? null }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/static-data/medium',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: mediums,
        meta: {
          page: Number(url.searchParams.get('page') ?? '1'),
          page_size: Number(url.searchParams.get('page_size') ?? '20'),
          total: overrides.mediumsTotal ?? mediums.length,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/static-data/standard/stats',
      () => {
        const now = Date.now()
        const active = staticStds.filter((s) => s.std_status === 0).length
        const expired = staticStds.filter(
          (s) =>
            s.std_status === 2 ||
            (Boolean(s.expire_date) && new Date(s.expire_date as string).getTime() < now),
        ).length
        const lowStock = staticStds.filter(
          (s) => (s.quantity ?? 0) <= (s.min_stock ?? 0),
        ).length
        const national = staticStds.filter((s) => s.std_type === 'national').length
        return {
          code: 200,
          message: 'success',
          data: { all: staticStds.length, active, expired, lowStock, national },
        }
      },
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/static-data/standard/{id}',
      () => ({ code: 200, message: 'success', data: staticStds[0] ?? null }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/static-data/standard',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: staticStds,
        meta: {
          page: Number(url.searchParams.get('page') ?? '1'),
          page_size: Number(url.searchParams.get('page_size') ?? '20'),
          total: overrides.staticStandardsTotal ?? staticStds.length,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/static-data/storage-condition/{id}',
      () => ({ code: 200, message: 'success', data: storageConds[0] ?? null }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/static-data/storage-condition',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: storageConds,
        meta: {
          page: Number(url.searchParams.get('page') ?? '1'),
          page_size: Number(url.searchParams.get('page_size') ?? '20'),
          total: overrides.storageConditionsTotal ?? storageConds.length,
        },
      }),
      recorder,
    ),
  ]
}
