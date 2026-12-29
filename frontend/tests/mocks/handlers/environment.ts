import type { HttpHandler } from 'msw'
import type { components } from '@/types/generated/schema'
import { mockTypedGet, type RequestRecorder } from '../../utils/typed-msw'

type Schemas = components['schemas']

export function buildEnvOverview(overrides?: Partial<Schemas['EnvironmentOverviewData']>): Schemas['EnvironmentOverviewData'] {
  return {
    gas_pending_review: 2,
    gas_confirmed_total: 10,
    water_pending_review: 1,
    water_confirmed_total: 6,
    ldar_pending_review: 1,
    waste_pending_count: 3,
    waste_duplicate_count: 1,
    carbon_due_30d_count: 2,
    carbon_overdue_count: 1,
    plan_year: 2026,
    plan_total_items: 12,
    plan_completed_items: 8,
    plan_completion_rate: 66.7,
    can_view_reports: true,
    can_view_waste: true,
    can_view_carbon: true,
    can_view_plan: true,
    ...overrides,
  }
}

export function buildMonitoringRecord(
  overrides?: Partial<Schemas['MonitoringRecordItem']>,
): Schemas['MonitoringRecordItem'] {
  return {
    id: 'gas-rec-1',
    document_id: 'doc-1',
    document_file_name: 'DA001检测报告.pdf',
    outlet_name: 'DA001 排气筒',
    standard_outlet_name: 'DA001',
    test_date: '2026-08-15',
    report_year: 2026,
    report_month: 8,
    report_no: 'RPT-2026-001',
    item_name: '非甲烷总烃',
    standard_item_name: '非甲烷总烃',
    raw_value: '12.5',
    numeric_value: '12.5',
    is_below_detection: false,
    detection_limit: null,
    value_type: 'measured',
    unit: 'mg/m³',
    remark: null,
    status: 'confirmed',
    missing_fields: [],
    void_reason: null,
    voided_by: null,
    voided_by_name: null,
    voided_at: null,
    created_at: '2026-08-16T00:00:00Z',
    updated_at: '2026-08-16T00:00:00Z',
    ...overrides,
  }
}

export function buildLdarRecord(overrides?: Partial<Schemas['LdarRecordItem']>): Schemas['LdarRecordItem'] {
  return {
    id: 'ldar-1',
    document_id: 'doc-ldar-1',
    document_file_name: 'LDAR-Q1.pdf',
    year: 2026,
    quarter: 1,
    report_no: 'LDAR-2026-Q1',
    component_counts: { 泵: 12, 法兰: 200, 阀门: 80 },
    total_components: 292,
    leak_rate: '0.15',
    pre_repair_emission_kg: '12.5',
    post_repair_emission_kg: '3.5',
    voc_generation_kg: '16.0',
    calculation_status: 'calculated',
    remark: null,
    status: 'confirmed',
    missing_fields: [],
    void_reason: null,
    voided_by: null,
    voided_by_name: null,
    voided_at: null,
    created_at: '2026-04-01T00:00:00Z',
    updated_at: '2026-04-01T00:00:00Z',
    ...overrides,
  }
}

export function buildWasteRecord(
  overrides?: Partial<Schemas['HazardousWasteItem']>,
): Schemas['HazardousWasteItem'] {
  return {
    id: 'waste-1',
    inbound_date: '2026-12-20',
    workshop_code: 'WS01',
    workshop_name: '合成一车间',
    standard_waste_name: '废活性炭',
    raw_waste_name: '废炭',
    raw_message: '合成一车间 废炭 50kg',
    weight_kg: '50',
    unit: 'kg',
    source: 'auto',
    status: 'confirmed',
    is_possible_duplicate: false,
    feishu_message_id: 'om_1',
    feishu_record_id: 'rec_1',
    sync_status: 'synced',
    sync_error: null,
    last_synced_at: '2026-12-20T08:00:00Z',
    remark: null,
    void_reason: null,
    voided_by: null,
    voided_by_name: null,
    voided_at: null,
    created_at: '2026-12-20T08:00:00Z',
    updated_at: '2026-12-20T08:00:00Z',
    ...overrides,
  }
}

export function buildCarbonRecord(
  overrides?: Partial<Schemas['ActivatedCarbonItem']>,
): Schemas['ActivatedCarbonItem'] {
  return {
    id: 'carbon-1',
    workshop_code: 'WS01',
    workshop_name: '合成一车间',
    facility_name: 'RTO前置活性炭箱#1',
    last_replaced_date: '2026-10-01',
    cycle_days: 90,
    next_due_date: '2026-12-30',
    days_remaining: 15,
    owner_user_id: 'user-1',
    owner_name: '张三',
    owner_avatar_thumb: null,
    owner_avatar_url: null,
    status: 'reminded_15d',
    remark: null,
    void_reason: null,
    voided_by: null,
    voided_by_name: null,
    voided_at: null,
    created_at: '2026-10-01T00:00:00Z',
    updated_at: '2026-10-01T00:00:00Z',
    ...overrides,
  }
}

export function createEnvironmentFullHandlers(recorder?: RequestRecorder): HttpHandler[] {
  const emptyMeta = { outlets: ['DA001', 'DW001'], items: ['非甲烷总烃', '化学需氧量'], years: [2026] }
  const pageMeta = { page: 1, page_size: 20, total: 1 }

  return [
    mockTypedGet(
      '/api/v1/environment/overview',
      () => ({ code: 200, message: 'success', data: buildEnvOverview() }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/environment/gas/records',
      () => ({ code: 200, message: 'success', data: [buildMonitoringRecord()], meta: pageMeta }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/environment/gas/filter-meta',
      () => ({ code: 200, message: 'success', data: emptyMeta }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/environment/water/records',
      () => ({
        code: 200,
        message: 'success',
        data: [
          buildMonitoringRecord({
            id: 'water-rec-1',
            outlet_name: 'DW001 总排口',
            standard_outlet_name: 'DW001',
            item_name: '化学需氧量',
            standard_item_name: '化学需氧量',
            unit: 'mg/L',
          }),
        ],
        meta: pageMeta,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/environment/water/filter-meta',
      () => ({ code: 200, message: 'success', data: emptyMeta }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/environment/ldar/records',
      () => ({ code: 200, message: 'success', data: [buildLdarRecord()], meta: pageMeta }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/environment/hazardous-waste/records',
      () => ({ code: 200, message: 'success', data: [buildWasteRecord()], meta: pageMeta }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/environment/hazardous-waste/sync-status',
      () => ({
        code: 200,
        message: 'success',
        data: {
          feishu_configured: false,
          ws_enabled: false,
          ws_connected: false,
          chat_configured: false,
          bitable_configured: false,
          last_synced_at: null,
          pending_push_count: 0,
          failed_sync_count: 0,
          deleted_review_count: 0,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/environment/dictionaries',
      () => ({
        code: 200,
        message: 'success',
        data: [
          {
            id: 'alias-1',
            dict_type: 'waste_name',
            alias_name: '废炭',
            standard_name: '废活性炭',
            standard_code: null,
            is_active: true,
            remark: null,
            created_at: '2026-12-01T00:00:00Z',
            updated_at: '2026-12-01T00:00:00Z',
          },
        ],
        meta: pageMeta,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/environment/activated-carbon/records',
      () => ({ code: 200, message: 'success', data: [buildCarbonRecord()], meta: pageMeta }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/environment/monitoring-plan/matrix',
      () => ({
        code: 200,
        message: 'success',
        data: {
          year: 2026,
          plan: {
            id: 'plan-1',
            year: 2026,
            version: 1,
            is_active: true,
            file_name: '2026计划.xlsx',
            uploaded_by: null,
            uploaded_by_name: '环保管理员',
            created_at: '2026-01-01T00:00:00Z',
            item_count: 1,
          },
          available_years: [2026],
          available_outlets: ['DA001'],
          total_items: 1,
          completed_items: 0,
          pending_items: 1,
          completion_rate: 0,
          items: [
            {
              item_id: 'item-1',
              monitoring_type: 'gas',
              outlet_name: 'DA001',
              standard_outlet_name: 'DA001',
              item_name: '非甲烷总烃',
              standard_item_name: '非甲烷总烃',
              planned_month: 9,
              completed: false,
              matched_test_date: null,
              matched_raw_value: null,
              matched_unit: null,
              matched_record_id: null,
            },
          ],
        },
      }),
      recorder,
    ),
  ]
}
