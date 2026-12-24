import type { HttpHandler } from 'msw'
import type { components } from '@/types/generated/schema'
import type { LabelVerification, LabelVerificationStatistics } from '@/types/label-verification'
import type {
  AuditStats,
  DashboardStats as PressureDashboardStats,
  MergedPressureRow,
  PointMapping,
  PressureRecord,
} from '@/types/pressure'
import type { ProductOutput, SummaryData } from '@/types/product-output'
import type { WorkshopProduct } from '@/types/workshop-product'
import { mockTypedGet, type RequestRecorder } from '../../utils/typed-msw'
import { createSharedAuthHandlers, type SharedAuthOptions } from './shared'

type Schemas = components['schemas']

export type BatchSchema = Schemas['BatchResponse']
export type ProductionPlanSchema = Schemas['PlanHeadResponse']
export type PlanMatrixSchema = Schemas['PlanMatrixResponse']
export type PlanValidationSchema = Schemas['PlanValidationResponse']
export type SalesPlanSchema = Schemas['SalesPlanHeadResponse']
export type SalesLineSchema = Schemas['SalesLineResponse']
export type SalesSummarySchema = Schemas['SalesSummaryResponse']
export type SalesValidationSchema = Schemas['SalesValidationResponse']
export type AnnualReviewSchema = Schemas['AnnualReviewResponse']

export function buildBatch(overrides?: Partial<BatchSchema>): BatchSchema {
  return {
    id: 'batch-1',
    batch_no: 'B20261201',
    product_code: 'API-001',
    product_name: '阿莫西林原料药',
    specification: '25kg/桶',
    unit: 'kg',
    planned_qty: 500,
    actual_qty: 492,
    input_qty: 510,
    status: 'in_progress',
    production_line: '101车间',
    notes: '正常生产批次',
    start_time: '2026-12-01T08:00:00Z',
    end_time: null,
    created_at: '2026-12-01T07:30:00Z',
    updated_at: '2026-12-02T09:00:00Z',
    ...overrides,
  }
}

export function buildProductionPlan(overrides?: Partial<ProductionPlanSchema>): ProductionPlanSchema {
  return {
    id: 'plan-1',
    plan_no: 'PLAN-2026-12',
    plan_name: '2026年12月原料药主生产计划',
    plan_type: 'monthly',
    plan_month: '2026-12',
    status: 'draft',
    period_start: '2026-12-01',
    period_end: '2026-12-31',
    period_type: 'natural_month',
    version: 1,
    parent_version_id: null,
    prepared_by: 'user-plan-1',
    prepared_by_name: '张计划员',
    prepared_at: '2026-11-28T08:00:00Z',
    reviewed_by: null,
    reviewed_by_name: null,
    reviewed_at: null,
    approved_by: null,
    approved_by_name: null,
    approved_at: null,
    is_locked: false,
    notes: '重点保障出口订单',
    created_at: '2026-11-28T08:00:00Z',
    updated_at: '2026-12-05T10:00:00Z',
    ...overrides,
  }
}

export function buildPlanMatrix(overrides?: Partial<PlanMatrixSchema>): PlanMatrixSchema {
  return {
    plan_id: 'plan-1',
    plan_no: 'PLAN-2026-12',
    plan_name: '2026年12月原料药主生产计划',
    plan_month: '2026-12',
    status: 'draft',
    is_locked: false,
    period: {
      view: 'rolling_window',
      start: '2026-12-01',
      end: '2026-12-03',
      days: 3,
    },
    prepared_by_name: '张计划员',
    prepared_at: '2026-11-28T08:00:00Z',
    approved_by_name: null,
    lines: [
      {
        line_id: 'line-1',
        workshop_id: 'ws-1',
        workshop_code: 'WS-101',
        workshop_name: '101头孢车间',
        workshop_block: 'cephalosporin',
        step_id: 'step-1',
        step_code: 'ST-01',
        step_name: '精制结晶',
        product_id: 'prod-cat-1',
        product_code: 'API-001',
        product_name: '头孢曲松钠',
        batch_size_kg: '250.00',
        unit: 'kg',
        plan_nature: 'mass_production',
        zero_status: null,
        row_note: null,
        sort_order: 1,
        cells: [
          {
            plan_date: '2026-12-01',
            batch_count: 2,
            output_kg: '500.00',
            actual_batch_count: 2,
            actual_output_kg: '500.00',
            shortage_reason: null,
            note: null,
            in_event: false,
          },
        ],
        events: [],
        total_batches: 2,
        total_output_kg: '500.00',
        actual_batches: 2,
        actual_output_kg: '500.00',
      },
    ],
    total_batches: 2,
    total_output_kg: '500.00',
    actual_batches: 2,
    actual_output_kg: '500.00',
    ...overrides,
  }
}

export function buildSalesPlan(overrides?: Partial<SalesPlanSchema>): SalesPlanSchema {
  return {
    id: 'sp-1',
    plan_no: 'SP-2026-12',
    plan_month: '2026-12',
    status: 'draft',
    version: 1,
    parent_version_id: null,
    prepared_by: 'user-sales-1',
    prepared_by_name: '王销售经理',
    prepared_at: '2026-11-29T09:00:00Z',
    approved_by: null,
    approved_by_name: null,
    approved_at: null,
    remark: '四季度重点客户销售计划',
    created_at: '2026-11-29T09:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
    ...overrides,
  }
}

export function buildSalesLine(overrides?: Partial<SalesLineSchema>): SalesLineSchema {
  return {
    id: 'sl-1',
    plan_id: 'sp-1',
    product_id: 'prod-cat-1',
    product_code: 'API-001',
    product_name: '头孢曲松钠',
    standard: 'CP',
    customer_id: 'cust-1',
    customer_code: 'CUST-001',
    customer_name: '华南制药有限公司',
    customer_type: 'external',
    planned_qty_kg: '1200.00',
    salesperson_id: 'sp-user-1',
    salesperson_name: '陈业务',
    delivery_date: '2026-12-20',
    delivery_status: 'pending',
    batch_ref: null,
    delivered_qty_kg: '0.00',
    remark: null,
    created_at: '2026-11-29T09:30:00Z',
    updated_at: '2026-11-29T09:30:00Z',
    ...overrides,
  }
}

export function buildSalesSummary(overrides?: Partial<SalesSummarySchema>): SalesSummarySchema {
  return {
    plan_id: 'sp-1',
    groups: [],
    rows: [],
    ...overrides,
  }
}

export function buildLabelVerification(overrides?: Partial<LabelVerification>): LabelVerification {
  return {
    id: 'lv-1',
    batch_number: 'B20261201',
    product_name: '头孢曲松钠',
    production_date: '2026-12-01',
    expiry_date: '2028-11-30',
    total_barrels: 10,
    standard_barrels: 9,
    remainder_barrel: 1,
    standard_weight: 25,
    remainder_weight: 12.5,
    total_weight: 237.5,
    check_batch_number: true,
    check_production_date: true,
    check_expiry_date: true,
    check_standard_barrels: true,
    check_remainder_barrel: true,
    check_total_weight: true,
    check_all_barrels_identified: true,
    check_exception_handled: true,
    result_status: 'all_match',
    result_summary: '全部8项标签核对一致',
    video_file_key: 'label-verification/demo.mp4',
    video_file_name: 'demo.mp4',
    verification_date: '2026-12-02',
    verification_time: '14:30:00',
    remarks: '复核通过',
    created_at: '2026-12-02T14:30:00Z',
    updated_at: '2026-12-02T14:30:00Z',
    ...overrides,
  }
}

export function buildLabelVerificationStatistics(
  overrides?: Partial<LabelVerificationStatistics>,
): LabelVerificationStatistics {
  return {
    total: 18,
    all_match: 16,
    has_difference: 2,
    match_rate: 88.9,
    today_count: 3,
    this_week_count: 7,
    this_month_count: 18,
    by_batch: { B20261201: 1 },
    ...overrides,
  }
}

export function buildPressureDashboard(overrides?: Partial<PressureDashboardStats>): PressureDashboardStats {
  return {
    today_count: 24,
    pending_count: 3,
    last_record_time: '2026-12-22T08:00:00Z',
    ...overrides,
  }
}

export function buildPointMapping(overrides?: Partial<PointMapping>): PointMapping {
  return {
    id: 'pm-1',
    point_id: 'DP-101-A',
    area: '无菌区',
    standard_pressure: 15,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    ...overrides,
  }
}

export function buildPressureRecord(overrides?: Partial<PressureRecord>): PressureRecord {
  return {
    id: 'pr-1',
    point_id: 'DP-101-A',
    area: '无菌区',
    pressure_value: 16.5,
    standard_pressure: 15,
    record_time: '2026-12-22T08:00:00Z',
    input_type: 'manual',
    status: 'pending',
    reject_reason: null,
    creator: '李巡检',
    image_url: null,
    remark: '早班巡检',
    batch_id: null,
    time_slot: '08:00',
    created_at: '2026-12-22T08:05:00Z',
    updated_at: '2026-12-22T08:05:00Z',
    ...overrides,
  }
}

export function buildMergedPressureRow(overrides?: Partial<MergedPressureRow>): MergedPressureRow {
  return {
    point_id: 'DP-101-A',
    area: '无菌区',
    date: '2026-12-22',
    time_slot_values: { '08:00': 16.5, '16:00': 15.8 },
    standard_pressure: 15,
    record_ids: ['pr-1', 'pr-2'],
    status: 'approved',
    input_type: 'manual',
    ...overrides,
  }
}

export function buildAuditStats(overrides?: Partial<AuditStats>): AuditStats {
  return {
    pending_count: 5,
    today_approved_count: 14,
    rejected_count: 1,
    ...overrides,
  }
}

export function buildWorkshopProduct(overrides?: Partial<WorkshopProduct>): WorkshopProduct {
  return {
    id: 'prod-1',
    name: '7-ACP',
    workshop: '101车间',
    description: '头孢类中间体主力品种',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    ...overrides,
  }
}

export function buildProductOutput(overrides?: Partial<ProductOutput>): ProductOutput {
  return {
    id: 'po-1',
    product_id: 'prod-1',
    workshop: '101车间',
    product_name: '7-ACP',
    batch_no: 'PO20261201',
    production_date: '2026-12-10',
    end_date: '2026-12-12',
    weight: 320.5,
    unit: 'kg',
    notes: '合格入库',
    created_at: '2026-12-12T10:00:00Z',
    updated_at: '2026-12-12T10:00:00Z',
    ...overrides,
  }
}

export function buildProductOutputSummary(overrides?: Partial<SummaryData>): SummaryData {
  return {
    grand_total: 640.5,
    workshops: [{ workshop: '101车间', daily_total: 120, monthly_total: 640.5, yearly_total: 4200 }],
    ...overrides,
  }
}

export function buildAnnualReview(overrides?: Partial<AnnualReviewSchema>): AnnualReviewSchema {
  return {
    year: 2026,
    overview: {
      total_weight: 12500,
      previous_year_weight: 10000,
      weight_yoy: 25,
      total_batches: 48,
      previous_year_batches: 40,
      batch_yoy: 20,
      active_workshops: 4,
      active_products: 9,
    },
    monthly_trend: [
      { month: 1, current_year_weight: 1100, previous_year_weight: 900 },
      { month: 2, current_year_weight: 1250, previous_year_weight: 950 },
    ],
    workshop_ranking: [
      { workshop: '101车间', total_weight: 6800, batch_count: 26 },
      { workshop: '201车间', total_weight: 5700, batch_count: 22 },
    ],
    top_products: [
      {
        rank: 1,
        product_name: '7-ACP',
        workshop: '101车间',
        total_weight: 4600,
        batch_count: 16,
        avg_weight: 287.5,
      },
    ],
    ...overrides,
  }
}

export interface ProductionHandlersOptions {
  batches?: BatchSchema[]
  plans?: ProductionPlanSchema[]
  planMatrix?: PlanMatrixSchema
  planValidation?: PlanValidationSchema
  salesPlans?: SalesPlanSchema[]
  salesLines?: SalesLineSchema[]
  salesSummary?: SalesSummarySchema
  salesValidation?: SalesValidationSchema
  labelVerifications?: LabelVerification[]
  labelStatistics?: LabelVerificationStatistics
  pressureDashboard?: PressureDashboardStats
  pointMappings?: PointMapping[]
  pressureRecords?: PressureRecord[]
  mergedPressureRows?: MergedPressureRow[]
  auditStats?: AuditStats
  workshopProducts?: WorkshopProduct[]
  productDetail?: WorkshopProduct
  productOutputs?: ProductOutput[]
  summaryByPeriod?: {
    daily?: SummaryData
    monthly?: SummaryData
    yearly?: SummaryData
    range?: SummaryData
  }
  batchCounts?: Array<{ product_id: string; batch_count: number }>
  annualReview?: AnnualReviewSchema
  auth?: SharedAuthOptions
}

export function createProductionHandlers(
  recorder?: RequestRecorder,
  options: ProductionHandlersOptions = {},
): HttpHandler[] {
  const batches = options.batches ?? [buildBatch()]
  const plans = options.plans ?? [buildProductionPlan()]
  const planMatrix = options.planMatrix ?? buildPlanMatrix({ plan_id: plans[0]?.id ?? 'plan-1' })
  const planValidation: PlanValidationSchema = options.planValidation ?? {
    plan_id: plans[0]?.id ?? 'plan-1',
    blocked: false,
    issues: [],
  }
  const salesPlans = options.salesPlans ?? [buildSalesPlan()]
  const salesLines = options.salesLines ?? [buildSalesLine({ plan_id: salesPlans[0]?.id ?? 'sp-1' })]
  const salesSummary = options.salesSummary ?? buildSalesSummary({ plan_id: salesPlans[0]?.id ?? 'sp-1' })
  const salesValidation: SalesValidationSchema = options.salesValidation ?? {
    plan_id: salesPlans[0]?.id ?? 'sp-1',
    blocked: false,
    issues: [],
  }
  const labelVerifications = options.labelVerifications ?? [buildLabelVerification()]
  const labelStatistics = options.labelStatistics ?? buildLabelVerificationStatistics()
  const pressureDashboard = options.pressureDashboard ?? buildPressureDashboard()
  const pointMappings = options.pointMappings ?? [buildPointMapping()]
  const pressureRecords = options.pressureRecords ?? [buildPressureRecord()]
  const mergedPressureRows = options.mergedPressureRows ?? [buildMergedPressureRow()]
  const auditStats = options.auditStats ?? buildAuditStats()
  const workshopProducts = options.workshopProducts ?? [buildWorkshopProduct()]
  const productDetail = options.productDetail ?? workshopProducts[0] ?? buildWorkshopProduct()
  const productOutputs = options.productOutputs ?? [buildProductOutput()]
  const batchCounts = options.batchCounts ?? [{ product_id: productDetail.id, batch_count: 6 }]
  const annualReview = options.annualReview ?? buildAnnualReview()

  return [
    ...createSharedAuthHandlers(recorder, {
      permissions: [
        'production:admin:read',
        'production:plans:read',
        'production:sales-plans:read',
        'platform:module-setting:manage',
      ],
      moduleContacts: {
        module_code: 'production',
        module_name: '生产管理',
        delegates: [],
        owners: [],
      },
      ...options.auth,
    }),

    // ── 核心生产（批次） ──
    mockTypedGet(
      '/api/v1/production/batches',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: batches,
        meta: {
          page: Number(url.searchParams.get('page') ?? 1),
          page_size: Number(url.searchParams.get('page_size') ?? 20),
          total: batches.length,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/production/batches/{batch_id}',
      () => ({
        code: 200,
        message: 'success',
        data: batches[0] ?? buildBatch(),
      }),
      recorder,
    ),

    // ── 生产计划（列表 / 计划头 / 矩阵 / 校验） ──
    mockTypedGet(
      '/api/v1/production/plans',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: plans,
        meta: {
          page: Number(url.searchParams.get('page') ?? 1),
          page_size: Number(url.searchParams.get('page_size') ?? 20),
          total: plans.length,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/production/plans/{plan_id}/matrix',
      () => ({
        code: 200,
        message: 'success',
        data: planMatrix,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/production/plans/{plan_id}/validation',
      () => ({
        code: 200,
        message: 'success',
        data: planValidation,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/production/plans/{plan_id}',
      () => ({
        code: 200,
        message: 'success',
        data: plans[0] ?? buildProductionPlan(),
      }),
      recorder,
    ),

    // ── 销售计划（列表 / 计划头 / 明细 / 汇总 / 校验） ──
    mockTypedGet(
      '/api/v1/production/sales-plans',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: salesPlans,
        meta: {
          page: Number(url.searchParams.get('page') ?? 1),
          page_size: Number(url.searchParams.get('page_size') ?? 20),
          total: salesPlans.length,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/production/sales-plans/{plan_id}/lines',
      () => ({
        code: 200,
        message: 'success',
        data: salesLines,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/production/sales-plans/{plan_id}/summaries',
      () => ({
        code: 200,
        message: 'success',
        data: salesSummary,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/production/sales-plans/{plan_id}/validation',
      () => ({
        code: 200,
        message: 'success',
        data: salesValidation,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/production/sales-plans/{plan_id}',
      () => ({
        code: 200,
        message: 'success',
        data: salesPlans[0] ?? buildSalesPlan(),
      }),
      recorder,
    ),

    // ── 生产计划主数据（模块配置页签） ──
    mockTypedGet(
      '/api/v1/production/plan-workshops',
      () => ({ code: 200, message: 'success', data: [], meta: { page: 1, page_size: 200, total: 0 } }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/production/plan-steps',
      () => ({ code: 200, message: 'success', data: [], meta: { page: 1, page_size: 200, total: 0 } }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/production/product-catalog',
      () => ({ code: 200, message: 'success', data: [], meta: { page: 1, page_size: 200, total: 0 } }),
      recorder,
    ),

    // ── 标签复核 ──
    mockTypedGet(
      '/api/v1/quality/label-verifications/statistics',
      () => ({
        code: 200,
        message: 'success',
        data: labelStatistics,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/quality/label-verifications',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: labelVerifications,
        meta: {
          page: Number(url.searchParams.get('page') ?? 1),
          page_size: Number(url.searchParams.get('page_size') ?? 20),
          total: labelVerifications.length,
        },
      }),
      recorder,
    ),

    // ── 压差巡检 ──
    mockTypedGet(
      '/api/v1/production/pressure/dashboard',
      () => ({
        code: 200,
        message: 'success',
        data: pressureDashboard,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/production/pressure/point-mappings',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: pointMappings,
        meta: {
          page: Number(url.searchParams.get('page') ?? 1),
          page_size: Number(url.searchParams.get('page_size') ?? 20),
          total: pointMappings.length,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/production/pressure/records/merged',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: mergedPressureRows,
        meta: {
          page: Number(url.searchParams.get('page') ?? 1),
          page_size: Number(url.searchParams.get('page_size') ?? 20),
          total: mergedPressureRows.length,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/production/pressure/records',
      ({ url }) => ({
        code: 200,
        message: 'success',
        data: pressureRecords,
        meta: {
          page: Number(url.searchParams.get('page') ?? 1),
          page_size: Number(url.searchParams.get('page_size') ?? 20),
          total: pressureRecords.length,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/production/pressure/audit/stats',
      () => ({
        code: 200,
        message: 'success',
        data: auditStats,
      }),
      recorder,
    ),

    // ── 产品管理与产量统计（静态路由必须在参数化路由之前注册） ──
    mockTypedGet(
      '/api/v1/production/products/workshop/{workshop}',
      () => ({
        code: 200,
        message: 'success',
        data: workshopProducts,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/production/products/{product_id}',
      () => ({
        code: 200,
        message: 'success',
        data: productDetail,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/production/product-output/annual-review',
      () => ({
        code: 200,
        message: 'success',
        data: annualReview,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/production/product-output/summary',
      ({ url }) => {
        const byPeriod = options.summaryByPeriod
        let data = buildProductOutputSummary()
        if (url.searchParams.get('target_date') && byPeriod?.daily) {
          data = byPeriod.daily
        } else if (url.searchParams.get('month') && byPeriod?.monthly) {
          data = byPeriod.monthly
        } else if (url.searchParams.get('year') && byPeriod?.yearly) {
          data = byPeriod.yearly
        } else if (url.searchParams.get('start_date') && byPeriod?.range) {
          data = byPeriod.range
        }
        return {
          code: 200,
          message: 'success',
          data,
        }
      },
      recorder,
    ),
    mockTypedGet(
      '/api/v1/production/product-output/batch-count',
      () => ({
        code: 200,
        message: 'success',
        data: { batch_counts: batchCounts },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/production/product-sync-config/{product_id}',
      () => ({
        code: 200,
        message: 'success',
        data: null,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/production/product-output',
      ({ url }) => {
        const page = Number(url.searchParams.get('page') ?? 1)
        const pageSize = Number(url.searchParams.get('page_size') ?? 20)
        const start = (page - 1) * pageSize
        const slice = productOutputs.slice(start, start + pageSize)
        return {
          code: 200,
          message: 'success',
          data: slice,
          meta: {
            page,
            page_size: pageSize,
            total: productOutputs.length,
          },
        }
      },
      recorder,
    ),
  ]
}
