import type { HttpHandler } from 'msw'
import type { components } from '@/types/generated/schema'
import { mockTypedGet, type RequestRecorder } from '../../utils/typed-msw'

export type FeishuTableSchema = components['schemas']['WarehouseFeishuTableResponse']
export type FeishuRawRecordDataSchema = components['schemas']['WarehouseFeishuRawRecordData']
export type InboundRecordSchema = components['schemas']['InboundRecordResponse']
export type TankerRecordSchema = components['schemas']['TankerInboundRecordResponse']
export type InboundSyncLogSchema = components['schemas']['InboundSyncLogResponse']
export type TankerRuleSchema = components['schemas']['TankerMaterialRuleResponse']
export type MaterialMasterSchema = components['schemas']['MaterialMasterResponse']

export function buildFeishuTable(overrides?: Partial<FeishuTableSchema>): FeishuTableSchema {
  return {
    id: 'tbl-1',
    business_domain: 'finished_product',
    app_token: 'app-token-001',
    table_id: 'tblFeishu001',
    name: '成品库存台账',
    revision: 12,
    last_discovered_at: '2026-12-20T08:00:00Z',
    last_event_at: '2026-12-20T09:00:00Z',
    is_enabled: true,
    field_count: 8,
    record_count: 156,
    last_synced_at: '2026-12-20T09:30:00Z',
    sync_status: 'success',
    sync_error: null,
    ...overrides,
  }
}

export function buildFeishuDomainRecords(
  overrides?: Partial<FeishuRawRecordDataSchema>,
): FeishuRawRecordDataSchema {
  const table = buildFeishuTable()
  return {
    table,
    fields: [
      { field_id: 'fld-1', field_name: '物料名称', type: 1, property: {} },
      { field_id: 'fld-2', field_name: '批号', type: 1, property: {} },
    ],
    records: [
      {
        record_id: 'rec-1',
        fields: {
          物料名称: '阿莫西林原料成品',
          批号: 'FP-20261201',
        },
        created_time: 1764547200000,
        last_modified_time: 1764547200000,
      },
    ],
    page: 1,
    page_size: 50,
    total: 1,
    ...overrides,
  }
}

export function buildInboundRecord(overrides?: Partial<InboundRecordSchema>): InboundRecordSchema {
  return {
    id: 'inb-1',
    internal_batch_no: 'RM-202612-001',
    material_code: 'M-1001',
    material_name: '丙酮（原料级）',
    spec: '200kg/桶',
    supplier_name: '华东溶剂有限公司',
    producer_name: '扬子石化',
    supplier_batch_no: 'SUP-B-001',
    quantity: 1200,
    batch_balance: 800,
    unit: 'kg',
    warehouse_location: '原料库A区',
    material_attribute: '溶剂',
    belongs_to: '101车间',
    quality_status: '合格',
    inbound_date: '2026-12-18',
    production_date: '2026-11-01',
    expiry_date: '2028-11-01',
    retest_date: null,
    operator_name: '李库管',
    workshop_code: 'WS-101',
    feishu_record_id: 'rec-inb-1',
    source_table_id: 'tbl-inb-1',
    status: 'inbound',
    remark: null,
    last_synced_at: '2026-12-18T16:25:00Z',
    created_at: '2026-12-18T16:25:00Z',
    updated_at: '2026-12-18T16:25:00Z',
    ...overrides,
  }
}

export function buildTankerRecord(overrides?: Partial<TankerRecordSchema>): TankerRecordSchema {
  return {
    id: 'tnk-1',
    internal_batch_no: 'TK-202612-008',
    material_code: 'M-2001',
    material_name: '二氯甲烷（槽车）',
    spec: '槽车散装',
    supplier_name: '鲁西化工物流',
    producer_name: '鲁西化工',
    supplier_batch_no: 'LX-2026-88',
    quantity: 25000,
    batch_balance: 25000,
    unit: 'kg',
    warehouse_location: '溶剂罐区3#罐',
    material_attribute: '槽车溶剂',
    belongs_to: '溶剂罐区',
    quality_status: '合格',
    inbound_date: '2026-12-19',
    production_date: '2026-12-10',
    expiry_date: '2027-12-10',
    retest_date: null,
    operator_name: '赵罐区',
    workshop_code: null,
    feishu_record_id: 'rec-tnk-1',
    source_table_id: 'tbl-tnk-1',
    status: 'inbound',
    remark: null,
    last_synced_at: '2026-12-19T16:25:00Z',
    created_at: '2026-12-19T16:25:00Z',
    updated_at: '2026-12-19T16:25:00Z',
    vehicle_no: '宁A·88210挂',
    tank_no: '3#溶剂罐',
    gross_weight: 42000,
    tare_weight: 17000,
    net_weight: 25000,
    matched_rule_name: '二氯甲烷',
    ...overrides,
  }
}

export function buildInboundSyncLog(
  overrides?: Partial<InboundSyncLogSchema>,
): InboundSyncLogSchema {
  return {
    id: 'log-1',
    direction: 'feishu_to_inbound',
    trigger_type: 'scheduled',
    status: 'success',
    total_count: 15,
    inserted_count: 3,
    updated_count: 12,
    tanker_count: 2,
    skipped_count: 0,
    error_message: null,
    started_at: '2026-12-20T16:25:00Z',
    finished_at: '2026-12-20T16:25:12Z',
    ...overrides,
  }
}

export function buildTankerRule(overrides?: Partial<TankerRuleSchema>): TankerRuleSchema {
  return {
    id: 'rule-1',
    material_name: '二氯甲烷',
    match_mode: 'contains',
    aliases: ['DCM', '二氯'],
    is_active: true,
    remark: '大宗槽车溶剂自动分流',
    created_at: '2026-10-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    ...overrides,
  }
}

export function buildMaterialMaster(
  overrides?: Partial<MaterialMasterSchema>,
): MaterialMasterSchema {
  return {
    id: 'mm-1',
    material_code: 'MM-3001',
    name: '药用活性炭',
    spec: '25kg/袋',
    unit: 'kg',
    supplier_name: '福建鑫森炭业',
    producer_name: '福建鑫森炭业',
    material_attribute: '辅料',
    belongs_to: '精制车间',
    source: 'manual',
    is_active: true,
    remark: '脱色用',
    created_at: '2026-11-10T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    ...overrides,
  }
}

export interface WarehouseMockFixtures {
  tables?: FeishuTableSchema[]
  domainRecords?: FeishuRawRecordDataSchema
  inboundRecords?: InboundRecordSchema[]
  tankerRecords?: TankerRecordSchema[]
  syncLogs?: InboundSyncLogSchema[]
  tankerRules?: TankerRuleSchema[]
  materials?: MaterialMasterSchema[]
}

/** Warehouse 模块可复用类型化 MSW handlers。 */
export function createWarehouseHandlers(
  recorder?: RequestRecorder,
  fixtures: WarehouseMockFixtures = {},
): HttpHandler[] {
  const tables = fixtures.tables ?? [buildFeishuTable()]
  const domainRecords = fixtures.domainRecords ?? buildFeishuDomainRecords()
  const inboundRecords = fixtures.inboundRecords ?? [buildInboundRecord()]
  const tankerRecords = fixtures.tankerRecords ?? [buildTankerRecord()]
  const syncLogs = fixtures.syncLogs ?? [buildInboundSyncLog()]
  const tankerRules = fixtures.tankerRules ?? [buildTankerRule()]
  const materials = fixtures.materials ?? [buildMaterialMaster()]

  return [
    mockTypedGet(
      '/api/v1/warehouse/feishu/tables',
      () => ({
        code: 200,
        message: 'success',
        data: tables,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/warehouse/feishu/domains/{business_domain}/records',
      () => ({
        code: 200,
        message: 'success',
        data: domainRecords,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/warehouse/inbound/raw-materials',
      () => ({
        code: 200,
        message: 'success',
        data: inboundRecords,
        meta: { page: 1, page_size: 20, total: inboundRecords.length },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/warehouse/inbound/tankers',
      () => ({
        code: 200,
        message: 'success',
        data: tankerRecords,
        meta: { page: 1, page_size: 20, total: tankerRecords.length },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/warehouse/inbound/sync/logs',
      () => ({
        code: 200,
        message: 'success',
        data: syncLogs,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/warehouse/inbound/tanker-rules',
      () => ({
        code: 200,
        message: 'success',
        data: tankerRules,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/warehouse/inbound/materials',
      () => ({
        code: 200,
        message: 'success',
        data: materials,
        meta: { page: 1, page_size: 20, total: materials.length },
      }),
      recorder,
    ),
  ]
}
