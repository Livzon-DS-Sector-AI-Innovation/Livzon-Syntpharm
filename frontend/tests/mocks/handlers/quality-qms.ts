import { http, HttpResponse, type HttpHandler } from 'msw'
import type { components } from '@/types/generated/schema'
import type { InspectionTableDetail, TableListItem } from '@/types/inspection-table'
import { mockTypedGet, type RequestRecorder } from '../../utils/typed-msw'

type Schemas = components['schemas']

// ── 检验台账默认夹具（IQC / IPQC / FQC / 取样 / 留样 / 稳定性 / 检验标准）──

export const DEFAULT_IQC_ITEMS: Schemas['IQCInspectionListResponse'][] = [
  {
    id: 'iqc-1',
    inspection_no: 'IQC-202603-001',
    source_type: 'purchase_inbound',
    source_no: 'PO-2026-088',
    material_code: 'RM-001',
    material_name: '枸橼酸铋钾原料',
    material_category: 'raw_material',
    batch_no: 'RM260301',
    supplier_name: '华南化工有限公司',
    inspection_date: '2026-03-10',
    inspector_name: '赵检',
    status: 'final_approved',
    inspection_conclusion: 'qualified',
    created_at: '2026-03-10T09:00:00Z',
  },
]

export const DEFAULT_IPQC_ITEMS: Schemas['IPQCInspectionListResponse'][] = [
  {
    id: 'ipqc-1',
    inspection_no: 'IPQC-202603-001',
    batch_no: 'ILP260301',
    product_code: 'INT-ILP',
    product_name: '艾普拉唑中间体',
    product_specification: '中间体A',
    process_stage: '缩合反应',
    sampling_point: '反应釜取样口',
    sampling_time: '2026-03-11T10:30:00Z',
    inspector_name: '孙检',
    status: 'qa_final_approved',
    inspection_conclusion: 'qualified',
    batch_locked: false,
    created_at: '2026-03-11T10:30:00Z',
  },
]

export const DEFAULT_FQC_ITEMS: Schemas['FQCInspectionResponse'][] = [
  {
    id: 'fqc-1',
    inspection_no: 'FQC-202603-001',
    batch_no: 'ILP260301',
    product_code: 'API-ILP',
    product_name: '艾普拉唑成品',
    production_workshop: '精烘包车间',
    inspection_date: '2026-03-15',
    inspector_name: '周检',
    status: 'released',
    inspection_conclusion: 'qualified',
    release_status: 'released',
    batch_locked: false,
    warehouse_isolation: false,
    reinspection_applied: false,
    created_at: '2026-03-15T11:00:00Z',
    updated_at: '2026-03-15T12:00:00Z',
    items: [],
  },
]

export const DEFAULT_SAMPLING_ORDERS: Schemas['SamplingOrderListResponse'][] = [
  {
    id: 'smp-1',
    order_no: 'SMP-202603-001',
    source_type: 'purchase_inbound',
    source_no: 'IN-2026-019',
    material_code: 'RM-001',
    material_name: '枸橼酸原料',
    material_category: 'raw_material',
    batch_no: 'RM260305',
    sampling_source: 'purchased_material',
    sampling_date: '2026-03-12',
    sampler_name: '吴取样',
    status: 'approved',
    sampling_result: 'normal',
    created_at: '2026-03-12T08:00:00Z',
  },
]

export const DEFAULT_RETENTION_ITEMS: Schemas['SampleRetentionLedgerResponse'][] = [
  {
    id: 'ret-1',
    sampling_item_id: 'smp-item-1',
    sampling_order_id: 'smp-1',
    order_no: 'SMP-202603-001',
    sample_no: 'RET-202603-001',
    material_code: 'RM-001',
    material_name: '枸橼酸留样',
    batch_no: 'RM260305',
    retention_count: 3,
    retention_location: '留样室 A-02 柜',
    retention_date: '2026-03-12',
    expiry_date: '2028-03-12',
    retention_status: 'retained',
    disposal_date: null,
    disposal_method: null,
    disposal_remark: null,
    remark: null,
    created_at: '2026-03-12T09:00:00Z',
  },
]

export const DEFAULT_STABILITY_STUDIES: Schemas['StabilityStudyListResponse'][] = [
  {
    id: 'stb-1',
    study_no: 'STB-2026-001',
    product_code: 'API-ILP',
    product_name: '艾普拉唑长期稳定性',
    batch_no: 'ILP260301',
    study_type: 'long_term',
    status: 'active',
    start_date: '2026-01-01',
    end_date: '2029-01-01',
    expiry_date: '2029-01-01',
    developer_name: '郑研发',
    study_conclusion: null,
    created_at: '2026-01-01T08:00:00Z',
  },
]

export const DEFAULT_STABILITY_STUDY_DETAIL: Schemas['StabilityStudyResponse'] = {
  id: 'stb-1',
  study_no: 'STB-2026-001',
  product_code: 'API-ILP',
  product_name: '艾普拉唑长期稳定性',
  product_category: '原料药',
  batch_no: 'ILP260301',
  batch_quantity: '50kg',
  packaging_spec: '铝箔袋/纸板桶',
  study_type: 'long_term',
  temperature: '25±2℃',
  humidity: '60±10%',
  start_date: '2026-01-01',
  end_date: '2029-01-01',
  expiry_date: '2029-01-01',
  sample_intervals: [0, 3, 6, 12],
  status: 'active',
  developer_name: '郑研发',
  created_at: '2026-01-01T08:00:00Z',
  updated_at: '2026-01-01T08:00:00Z',
  sample_nodes: [],
}

export const DEFAULT_STABILITY_SAMPLE_NODES: Schemas['StabilitySampleNodeResponse'][] = [
  {
    id: 'node-1',
    stability_study_id: 'stb-1',
    node_no: 1,
    node_month: 3,
    node_name: '第3个月取样点',
    planned_date: '2026-04-01',
    actual_date: null,
    status: 'pending',
    remark: null,
    reminder_sent: false,
    reminder_date: null,
    inspection_id: null,
    inspection_no: null,
    inspection_status: null,
    inspection_conclusion: null,
    created_at: '2026-01-01T08:00:00Z',
    updated_at: '2026-01-01T08:00:00Z',
  },
]

export const DEFAULT_INSPECTION_STANDARDS: Schemas['InspectionStandardResponse'][] = [
  {
    id: 'std-1',
    standard_no: 'QS-RM-001',
    material_code: 'RM-001',
    material_name: '枸橼酸铋钾质量标准',
    cas_no: '57644-54-9',
    material_category: 'raw_material',
    pharmacopeia: 'ChP',
    version: 'V2.0',
    effective_date: '2026-01-01',
    obsolete_date: null,
    sop_no: 'SOP-QC-012',
    attachment_urls: null,
    notes: null,
    status: 'effective',
    is_obsolete: false,
    obsolete_reason: null,
    source_version: null,
    created_at: '2026-01-01T08:00:00Z',
    updated_at: '2026-01-01T08:00:00Z',
    items: [],
  },
]

// ── 仪器校准 & 试剂默认夹具 ────────────────────────────────────

export const DEFAULT_INSTRUMENTS: Schemas['InstrumentListRow'][] = [
  {
    id: 'ins-1',
    instrument_no: 'QC-HPLC-001',
    instrument_name: '安捷伦高效液相色谱仪',
    model: '1260 Infinity II',
    manufacturer: 'Agilent',
    category: 'chromatography',
    serial_no: 'SN-1260-881',
    location: '精密仪器室 201',
    is_active: true,
    status: 'active',
    created_at: '2025-06-01T08:00:00Z',
    updated_at: '2026-03-01T08:00:00Z',
    valid_until: '2027-01-01',
    is_overdue: false,
  },
]

export const DEFAULT_INSTRUMENT_DETAIL: Schemas['InstrumentResponse'] = {
  ...DEFAULT_INSTRUMENTS[0],
  category: 'chromatography',
  status: 'active',
  created_at: '2025-06-01T08:00:00Z',
  updated_at: '2026-03-01T08:00:00Z',
  manufacture_date: '2024-05-01',
  remark: '主检HPLC设备',
}

export const DEFAULT_CALIBRATION_RULES: Schemas['CalibrationRuleResponse'][] = [
  {
    id: 'rule-1',
    instrument_id: 'ins-1',
    calibration_method: 'external',
    calibration_cycle: 12,
    calibration_unit: 'month',
    calibration_agency: '广东省计量科学研究院',
    internal_calibrator_name: null,
    warning_days: 30,
    is_active: true,
    last_calibration_date: '2026-01-01',
    next_calibration_date: '2027-01-01',
    created_at: '2026-01-01T08:00:00Z',
    updated_at: '2026-01-01T08:00:00Z',
  },
]

export const DEFAULT_CALIBRATION_RECORDS: Schemas['CalibrationRecordListItem'][] = [
  {
    id: 'cal-1',
    calibration_no: 'CAL-2026-001',
    instrument_id: 'ins-1',
    rule_id: 'rule-1',
    instrument_no: 'QC-HPLC-001',
    instrument_name: '安捷伦高效液相色谱仪',
    calibration_date: '2026-01-01',
    valid_until: '2027-01-01',
    calibration_method: 'external',
    calibration_result: 'qualified',
    status: 'active',
    certificate_no: 'CERT-2026-881',
    created_at: '2026-01-02T08:00:00Z',
  },
]

export const DEFAULT_CALIBRATION_RECORD_DETAIL: Schemas['app__modules__quality__qms__instrument_schemas__CalibrationRecordResponse'] = {
  ...DEFAULT_CALIBRATION_RECORDS[0],
  calibration_method: 'external',
  calibration_result: 'qualified',
  status: 'active',
  valid_from: '2026-01-01',
  is_scheduled: true,
  calibrator_name: '计量工程师',
  updated_at: '2026-01-02T08:00:00Z',
}

export const DEFAULT_REMINDER_RECORDS: Schemas['ReminderRecordItem'][] = [
  {
    id: 'cal-1',
    instrument_id: 'ins-1',
    instrument_no: 'QC-HPLC-001',
    instrument_name: '安捷伦高效液相色谱仪',
    valid_until: '2027-01-01',
    days_until_expiry: 7,
  },
]

export const DEFAULT_INSTRUMENT_REMINDER_CONFIGS: Schemas['ReminderConfigResponse'][] = [
  {
    id: 'rcfg-1',
    name: '仪器校准飞书群提醒',
    feishu_app_id: 'cli_ins_001',
    feishu_app_secret: '****secret',
    chat_id: 'oc_instrument_group',
    receive_id_type: 'chat_id',
    remind_30_days: true,
    remind_14_days: true,
    remind_7_days: true,
    remind_overdue: true,
    is_active: true,
    created_at: '2026-01-01T08:00:00Z',
    updated_at: '2026-01-01T08:00:00Z',
  },
]

export const DEFAULT_REAGENTS: Schemas['ReagentResponse'][] = [
  {
    id: 'reag-1',
    reagent_label_urls: [],
    reagent_name: '色谱纯甲醇',
    arrival_date: '2026-03-01',
    production_date: '2026-01-15',
    lot_no: 'METH-202601',
    incoming_lot_no: '20260301-01',
    expiration_date: '2027-01-15',
    specification: '4L/瓶',
    category: '试剂',
    reagent_no: 'B 023',
    content: '≥99.9%',
    manufacturer: '默克化工',
    quantity: 12,
    unit: '瓶',
    status: 'available',
    created_by: 'u-qc',
    created_at: '2026-03-01T09:00:00Z',
    updated_at: '2026-03-01T09:00:00Z',
  },
]

// ── 原料检验数据表（后端 inspection_table_api.py 尚未挂载至 OpenAPI router，故无法通过 mockTypedGet 绑定 schema；类型复用业务层定义）──

export type LegacyInspectionTableItem = TableListItem
export type LegacyInspectionTableDetail = InspectionTableDetail

export const DEFAULT_INSPECTION_TABLES: LegacyInspectionTableItem[] = [
  {
    id: 'tbl-1',
    table_name: '枸橼酸铋钾入厂检验记录表',
    table_description: '按药典方法记录外观与含量',
    row_count: 1,
    is_active: true,
    created_at: '2026-03-01T08:00:00Z',
  },
]

export const DEFAULT_INSPECTION_TABLE_DETAIL: LegacyInspectionTableDetail = {
  ...DEFAULT_INSPECTION_TABLES[0],
  columns_config: [
    { key: 'batch_no', label: '批号', type: 'text' },
    { key: 'result', label: '检测结果', type: 'text' },
  ],
  template_name: '枸橼酸铋钾模板.docx',
  rows: [
    {
      id: 101,
      table_id: 'tbl-1',
      row_data: { batch_no: 'RM260301', result: '99.7%（合格）' },
      sort_order: 0,
      created_at: '2026-03-01T08:00:00Z',
    },
  ],
}

export interface QualityQmsHandlerOverrides {
  iqcItems?: Schemas['IQCInspectionListResponse'][]
  iqcTotal?: number
  ipqcItems?: Schemas['IPQCInspectionListResponse'][]
  ipqcTotal?: number
  fqcItems?: Schemas['FQCInspectionResponse'][]
  fqcTotal?: number
  samplingOrders?: Schemas['SamplingOrderListResponse'][]
  samplingTotal?: number
  retentionItems?: Schemas['SampleRetentionLedgerResponse'][]
  retentionTotal?: number
  stabilityStudies?: Schemas['StabilityStudyListResponse'][]
  stabilityTotal?: number
  stabilityDetail?: Schemas['StabilityStudyResponse']
  stabilityNodes?: Schemas['StabilitySampleNodeResponse'][]
  standards?: Schemas['InspectionStandardResponse'][]
  standardsTotal?: number
  instruments?: Schemas['InstrumentListRow'][]
  instrumentsTotal?: number
  instrumentDetail?: Schemas['InstrumentResponse']
  calibrationRules?: Schemas['CalibrationRuleResponse'][]
  calibrationRecords?: Schemas['CalibrationRecordListItem'][]
  calibrationRecordsTotal?: number
  instrumentReminderConfigs?: Schemas['ReminderConfigResponse'][]
  reagents?: Schemas['ReagentResponse'][]
  reagentsTotal?: number
  inspectionTables?: LegacyInspectionTableItem[]
  inspectionTableDetail?: LegacyInspectionTableDetail
}

export function createQualityQmsHandlers(
  recorder?: RequestRecorder,
  overrides: QualityQmsHandlerOverrides = {},
): HttpHandler[] {
  const iqcItems = overrides.iqcItems ?? DEFAULT_IQC_ITEMS
  const ipqcItems = overrides.ipqcItems ?? DEFAULT_IPQC_ITEMS
  const fqcItems = overrides.fqcItems ?? DEFAULT_FQC_ITEMS
  const samplingOrders = overrides.samplingOrders ?? DEFAULT_SAMPLING_ORDERS
  const retentionItems = overrides.retentionItems ?? DEFAULT_RETENTION_ITEMS
  const stabilityStudies = overrides.stabilityStudies ?? DEFAULT_STABILITY_STUDIES
  const standards = overrides.standards ?? DEFAULT_INSPECTION_STANDARDS
  const instruments = overrides.instruments ?? DEFAULT_INSTRUMENTS
  const calRecords = overrides.calibrationRecords ?? DEFAULT_CALIBRATION_RECORDS
  const reagents = overrides.reagents ?? DEFAULT_REAGENTS
  const tables = overrides.inspectionTables ?? DEFAULT_INSPECTION_TABLES

  return [
    // IQC / IPQC / FQC / 取样 / 留样 / 稳定性
    mockTypedGet(
      '/api/v1/quality/iqc/inspections',
      ({ url }) => ({
        items: iqcItems,
        total: overrides.iqcTotal ?? iqcItems.length,
        page: Number(url.searchParams.get('page') ?? '1'),
        page_size: Number(url.searchParams.get('page_size') ?? '20'),
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/ipqc/inspections',
      ({ url }) => ({
        items: ipqcItems,
        total: overrides.ipqcTotal ?? ipqcItems.length,
        page: Number(url.searchParams.get('page') ?? '1'),
        page_size: Number(url.searchParams.get('page_size') ?? '20'),
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/fqc/inspections',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: {
          items: fqcItems,
          total: overrides.fqcTotal ?? fqcItems.length,
          page: Number(url.searchParams.get('page') ?? '1'),
          page_size: Number(url.searchParams.get('page_size') ?? '20'),
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/sampling/orders',
      ({ url }) => ({
        items: samplingOrders,
        total: overrides.samplingTotal ?? samplingOrders.length,
        page: Number(url.searchParams.get('page') ?? '1'),
        page_size: Number(url.searchParams.get('page_size') ?? '20'),
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/sampling/retention-ledger',
      ({ url }) => ({
        items: retentionItems,
        total: overrides.retentionTotal ?? retentionItems.length,
        page: Number(url.searchParams.get('page') ?? '1'),
        page_size: Number(url.searchParams.get('page_size') ?? '20'),
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/stability/studies/{study_id}/sample-nodes',
      () => ({
        code: 200,
        message: 'success',
        data: overrides.stabilityNodes ?? DEFAULT_STABILITY_SAMPLE_NODES,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/stability/studies/{study_id}',
      () => ({
        code: 200,
        message: 'success',
        data: overrides.stabilityDetail ?? DEFAULT_STABILITY_STUDY_DETAIL,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/stability/studies',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: {
          items: stabilityStudies,
          total: overrides.stabilityTotal ?? stabilityStudies.length,
          page: Number(url.searchParams.get('page') ?? '1'),
          page_size: Number(url.searchParams.get('page_size') ?? '20'),
        },
      }),
      recorder,
    ),

    // 检验标准
    mockTypedGet(
      '/api/v1/quality/standards',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: standards,
        meta: {
          page: Number(url.searchParams.get('page') ?? '1'),
          page_size: Number(url.searchParams.get('page_size') ?? '20'),
          total: overrides.standardsTotal ?? standards.length,
        },
      }),
      recorder,
    ),

    // 仪器校准（静态路由先于 {instrument_id}）
    mockTypedGet(
      '/api/v1/quality/instrument/reminder-config',
      () => {
        const items = overrides.instrumentReminderConfigs ?? DEFAULT_INSTRUMENT_REMINDER_CONFIGS
        return { code: 200, message: 'success', data: { items, total: items.length } }
      },
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/instrument/record/for-reminder',
      () => ({
        code: 200,
        message: 'success',
        data: {
          overdue: [],
          upcoming: DEFAULT_REMINDER_RECORDS,
          total_overdue: 0,
          total_upcoming: DEFAULT_REMINDER_RECORDS.length,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/instrument/rules',
      () => ({
        code: 200,
        message: 'success',
        data: overrides.calibrationRules ?? DEFAULT_CALIBRATION_RULES,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/instrument/records/{record_id}',
      () => ({ code: 200, message: 'success', data: DEFAULT_CALIBRATION_RECORD_DETAIL }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/instrument/records',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: {
          items: calRecords,
          total: overrides.calibrationRecordsTotal ?? calRecords.length,
          page: Number(url.searchParams.get('page') ?? '1'),
          page_size: Number(url.searchParams.get('page_size') ?? '20'),
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/instrument/{instrument_id}',
      () => ({
        code: 200,
        message: 'success',
        data: overrides.instrumentDetail ?? DEFAULT_INSTRUMENT_DETAIL,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/instrument',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: {
          items: instruments,
          total: overrides.instrumentsTotal ?? instruments.length,
          page: Number(url.searchParams.get('page') ?? '1'),
          page_size: Number(url.searchParams.get('page_size') ?? '20'),
        },
      }),
      recorder,
    ),

    // 试剂台账（静态 /list 先于 /{reagent_id}）
    mockTypedGet(
      '/api/v1/quality/reagent/list',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: {
          items: reagents,
          total: overrides.reagentsTotal ?? reagents.length,
          page: Number(url.searchParams.get('page') ?? '1'),
          page_size: Number(url.searchParams.get('page_size') ?? '20'),
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/reagent/{reagent_id}',
      () => ({ code: 200, message: 'success', data: reagents[0] ?? null }),
      recorder,
    ),

    // 原料检验数据表（后端 inspection_table_api.py 尚未挂载到 api/router.py 的遗留端点）
    http.get('*/api/v1/quality/inspection-table/:id', ({ request }) => {
      const url = new URL(request.url)
      recorder?.requests.push({ method: 'GET', pathname: url.pathname, searchParams: url.searchParams })
      return HttpResponse.json({
        code: 200,
        message: 'success',
        data: overrides.inspectionTableDetail ?? DEFAULT_INSPECTION_TABLE_DETAIL,
      })
    }),
    http.get('*/api/v1/quality/inspection-table', ({ request }) => {
      const url = new URL(request.url)
      recorder?.requests.push({ method: 'GET', pathname: url.pathname, searchParams: url.searchParams })
      return HttpResponse.json({
        code: 200,
        message: 'success',
        data: {
          items: tables,
          total: tables.length,
          page: Number(url.searchParams.get('page') ?? '1'),
          page_size: Number(url.searchParams.get('page_size') ?? '10'),
        },
      })
    }),
  ]
}
