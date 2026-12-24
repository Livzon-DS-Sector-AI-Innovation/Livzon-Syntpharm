import type { HttpHandler } from 'msw'
import type { components } from '@/types/generated/schema'
import { mockTypedGet, type RequestRecorder } from '../../utils/typed-msw'

export type EnergyOverviewSchema = components['schemas']['EnergyOverviewResponse']
export type EnergyMonthlyRecordSchema = components['schemas']['EnergyMonthlyRecordResponse']
export type EnergyWorkshopSchema = components['schemas']['EnergyWorkshopResponse']
export type EnergyDeviceConfigSchema = components['schemas']['EnergyDeviceConfigResponse']
export type CollectLogSchema = components['schemas']['CollectLogResponse']
export type EnergyAlertRuleSchema = components['schemas']['EnergyAlertRuleResponse']
export type EnergyAlertRecordSchema = components['schemas']['EnergyAlertRecordResponse']
export type UnitConsumptionTargetSchema = components['schemas']['UnitConsumptionTargetResponse']

export function buildEnergyOverview(overrides?: Partial<EnergyOverviewSchema>): EnergyOverviewSchema {
  return {
    summary: {
      total_electricity: 12500,
      total_water: 480,
      total_steam: 95.5,
      total_natural_gas: 1620,
    },
    trend: [
      { time: '2026-12-20', value: 6100, type: '电力' },
      { time: '2026-12-21', value: 6400, type: '电力' },
    ],
    distribution: [
      {
        group_key: '101合成车间',
        total_value: 7500,
        unit: 'kWh',
        energy_type: 'electricity',
        data_count: 24,
      },
      {
        group_key: '102精制车间',
        total_value: 5000,
        unit: 'kWh',
        energy_type: 'electricity',
        data_count: 24,
      },
    ],
    ...overrides,
  }
}

export function buildEnergyWorkshop(overrides?: Partial<EnergyWorkshopSchema>): EnergyWorkshopSchema {
  return {
    id: 'ws-101',
    code: 'WS101',
    name: '101合成车间',
    category: 'workshop',
    parent_id: null,
    sort_order: 1,
    is_active: true,
    excluded_energy_types: [],
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    ...overrides,
  }
}

export function buildMonthlyRecord(
  overrides?: Partial<EnergyMonthlyRecordSchema>,
): EnergyMonthlyRecordSchema {
  return {
    id: 'mr-1',
    workshop_id: 'ws-101',
    workshop_name: '101合成车间',
    energy_type: 'electricity',
    record_date: '2026-11-01',
    date_range_end: '2026-11-30',
    value: 18450.5,
    unit: 'kWh',
    source: 'manual',
    remark: '十一月电表抄表',
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    ...overrides,
  }
}

export function buildEnergyDevice(
  overrides?: Partial<EnergyDeviceConfigSchema>,
): EnergyDeviceConfigSchema {
  return {
    id: 'dev-1',
    platform_code: 'smart_meter',
    platform_device_code: 'MTR-101-A',
    device_name: '101车间主进线电表',
    energy_type: 'electricity',
    api_endpoint: 'https://meter.internal/api/v1/readings',
    workshop: '101合成车间',
    production_line: 'A线',
    monitor_level: 'important',
    unit: 'kWh',
    collection_interval: 15,
    is_enabled: true,
    remark: null,
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    ...overrides,
  }
}

export function buildCollectLog(overrides?: Partial<CollectLogSchema>): CollectLogSchema {
  return {
    id: 'log-1',
    platform_code: 'smart_meter',
    collect_time: '2026-12-21T08:00:00Z',
    status: 'success',
    device_count: 12,
    success_count: 12,
    error_message: null,
    created_at: '2026-12-21T08:00:05Z',
    ...overrides,
  }
}

export function buildAlertRule(overrides?: Partial<EnergyAlertRuleSchema>): EnergyAlertRuleSchema {
  return {
    id: 'rule-1',
    rule_name: '101车间日电耗上限',
    rule_description: '单日用电超过阈值触发预警',
    energy_type: 'electricity',
    monitor_metric: 'daily_consumption',
    threshold_type: 'greater_than',
    threshold_value: 8000,
    unit: 'kWh',
    alert_level: 'warning',
    notify_method: ['feishu'],
    notify_users: ['user-1'],
    notify_frequency: 'daily',
    effective_time: 'all_day',
    custom_time_start: null,
    custom_time_end: null,
    is_enabled: true,
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    ...overrides,
  }
}

export function buildAlertRecord(
  overrides?: Partial<EnergyAlertRecordSchema>,
): EnergyAlertRecordSchema {
  return {
    id: 'rec-1',
    rule_id: 'rule-1',
    device_config_id: 'dev-1',
    energy_type: 'electricity',
    alert_level: 'critical',
    trigger_value: 9420,
    threshold_value: 8000,
    unit: 'kWh',
    alert_time: '2026-12-20T00:00:00Z',
    status: 'pending',
    processed_by: null,
    processed_at: null,
    process_note: null,
    created_at: '2026-12-20T01:00:00Z',
    ...overrides,
  }
}

export function buildTarget(
  overrides?: Partial<UnitConsumptionTargetSchema>,
): UnitConsumptionTargetSchema {
  return {
    id: 'target-1',
    workshop_id: 'ws-101',
    workshop_name: '101合成车间',
    target_month: '2026-11',
    target_unit_consumption: 12.3456,
    created_at: '2026-11-01T00:00:00Z',
    ...overrides,
  }
}

export interface EnergyMockFixtures {
  overview?: EnergyOverviewSchema
  workshops?: EnergyWorkshopSchema[]
  monthlyRecords?: EnergyMonthlyRecordSchema[]
  monthlySummary?: Record<string, components['schemas']['MonthlySummaryItem']>
  devices?: EnergyDeviceConfigSchema[]
  collectLogs?: CollectLogSchema[]
  alertRules?: EnergyAlertRuleSchema[]
  alertRecords?: EnergyAlertRecordSchema[]
  target?: UnitConsumptionTargetSchema
}

/** Energy 模块可复用的类型化 MSW handlers，返回符合 OpenAPI 契约的 API Response Envelope。 */
export function createEnergyHandlers(
  recorder?: RequestRecorder,
  fixtures: EnergyMockFixtures = {},
): HttpHandler[] {
  const overview = fixtures.overview ?? buildEnergyOverview()
  const workshops = fixtures.workshops ?? [buildEnergyWorkshop()]
  const monthlyRecords = fixtures.monthlyRecords ?? [buildMonthlyRecord()]
  const monthlySummary = fixtures.monthlySummary ?? {
    electricity: { total_value: 18450.5, unit: 'kWh' },
  }
  const devices = fixtures.devices ?? [buildEnergyDevice()]
  const collectLogs = fixtures.collectLogs ?? [buildCollectLog()]
  const alertRules = fixtures.alertRules ?? [buildAlertRule()]
  const alertRecords = fixtures.alertRecords ?? [buildAlertRecord()]
  const target = fixtures.target ?? buildTarget()

  return [
    mockTypedGet(
      '/api/v1/energy/overview',
      () => ({
        code: 200,
        message: 'success',
        data: overview,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/energy/workshops',
      () => ({
        code: 200,
        message: 'success',
        data: workshops,
        meta: { page: 1, page_size: 20, total: workshops.length },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/energy/monthly',
      () => ({
        code: 200,
        message: 'success',
        data: monthlyRecords,
        meta: { page: 1, page_size: 20, total: monthlyRecords.length },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/energy/monthly/summary',
      () => ({
        code: 200,
        message: 'success',
        data: monthlySummary,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/energy/devices',
      () => ({
        code: 200,
        message: 'success',
        data: devices,
        meta: { page: 1, page_size: 10, total: devices.length },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/energy/collect/logs',
      () => ({
        code: 200,
        message: 'success',
        data: collectLogs,
        meta: { page: 1, page_size: 10, total: collectLogs.length },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/energy/alerts/rules',
      () => ({
        code: 200,
        message: 'success',
        data: alertRules,
        meta: { page: 1, page_size: 10, total: alertRules.length },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/energy/alerts/records',
      () => ({
        code: 200,
        message: 'success',
        data: alertRecords,
        meta: { page: 1, page_size: 10, total: alertRecords.length },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/energy/targets/{workshop_id}/{target_month}',
      () => ({
        code: 200,
        message: 'success',
        data: target,
      }),
      recorder,
    ),
  ]
}
