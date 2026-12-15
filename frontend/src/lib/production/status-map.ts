/**
 * production 模块业务状态字典（唯一来源）。
 *
 * 规范：`frontend/DESIGN.md` §9.2（状态字典只有一处定义 + 唯一渲染器 StatusBadge）、§3.4（tone 判定顺序）。
 * 约定：
 * - 业务文案（label）与原 `types/production.ts` 的 `*_STATUS_OPTIONS` 逐字一致，不改变业务含义；
 * - 颜色只表达语义（tone），不再携带 antd 预设色名；
 * - 状态值仍是后端枚举字符串，字典 key 与枚举值相同。
 *
 * 用法：
 * ```tsx
 * const meta = productionStatusMeta(BATCH_STATUS, record.status)
 * <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
 * ```
 */

import {
  defineStatusMap,
  resolveStatusMeta,
  type StatusMap,
  type StatusMeta,
} from '@/lib/design'

/** 批次状态（原 `BATCH_STATUS_OPTIONS`） */
export const BATCH_STATUS = defineStatusMap({
  draft: { label: '草稿', tone: 'neutral' },
  released: { label: '已下达', tone: 'info' },
  in_progress: { label: '执行中', tone: 'info' },
  completed: { label: '已完成', tone: 'success' },
  cancelled: { label: '已取消', tone: 'neutral' },
})

/** 生产计划状态（M1 扩到 8 态：submit → review → approve，批准即锁定） */
export const PLAN_STATUS = defineStatusMap({
  draft: { label: '草稿', tone: 'neutral' },
  submitted: { label: '已提交', tone: 'info' },
  reviewed: { label: '已审核', tone: 'warning' },
  approved: { label: '已批准', tone: 'success' },
  executing: { label: '执行中', tone: 'info' },
  completed: { label: '已完成', tone: 'success' },
  cancelled: { label: '已取消', tone: 'neutral' },
  superseded: { label: '已替代', tone: 'neutral' },
})

/** 计划性质（6 值）：仅 mass_production 计入销售达成与下限校验 */
export const PLAN_NATURE = defineStatusMap({
  formal: { label: '正式', tone: 'neutral' },
  mass_production: { label: '量产', tone: 'success' },
  trial: { label: '试制', tone: 'info' },
  rd_sample: { label: '研发送样', tone: 'info' },
  contract_processing: { label: '代加工', tone: 'warning' },
  outsourced: { label: '委外', tone: 'warning' },
})

/** 零计划状态（全月 0 批的行必填） */
export const PLAN_ZERO_STATUS = defineStatusMap({
  no_demand: { label: '无需求', tone: 'neutral' },
  stopped: { label: '停产', tone: 'neutral' },
  to_schedule: { label: '待排产', tone: 'warning' },
  maintenance: { label: '检修', tone: 'info' },
})

/** 占产事件类型（4 类，占产不计产量） */
export const PLAN_EVENT_TYPE = defineStatusMap({
  cleaning: { label: '清场换批', tone: 'info' },
  validation: { label: '验证与确认', tone: 'warning' },
  maintenance: { label: '检修与设备更换', tone: 'info' },
  external: { label: '外部占用', tone: 'neutral' },
})

/** 周期口径 */
export const PLAN_PERIOD_TYPE = defineStatusMap({
  natural_month: { label: '自然月', tone: 'neutral' },
  rolling_window: { label: '滚动窗口', tone: 'info' },
})

/** 欠产原因（与下调成品计划量原因同 4 值，禁「其他」） */
export const SHORTAGE_REASON = defineStatusMap({
  equipment_failure: { label: '设备故障', tone: 'warning' },
  material_shortage: { label: '物料未到', tone: 'warning' },
  staff_shortage: { label: '人员不足', tone: 'warning' },
  validation_occupied: { label: '验证占产', tone: 'info' },
})

/** 委外登记状态 */
export const PLAN_OUTSOURCE_STATUS = defineStatusMap({
  sent: { label: '已发出', tone: 'info' },
  partial: { label: '部分回货', tone: 'warning' },
  closed: { label: '已核销', tone: 'success' },
})

/** 工艺规程状态（原 `PROCESS_SPEC_STATUS_OPTIONS`） */
export const PROCESS_SPEC_STATUS = defineStatusMap({
  draft: { label: '草稿', tone: 'neutral' },
  approved: { label: '已批准', tone: 'success' },
  effective: { label: '已生效', tone: 'success' },
  archived: { label: '已归档', tone: 'neutral' },
})

/** 计划任务状态（原 `TASK_STATUS_OPTIONS`） */
export const TASK_STATUS = defineStatusMap({
  pending: { label: '待执行', tone: 'warning' },
  assigned: { label: '已分配', tone: 'info' },
  in_progress: { label: '执行中', tone: 'info' },
  completed: { label: '已完成', tone: 'success' },
})

/** 压差审核状态（原 `types/pressure.ts` 的 `AUDIT_STATUS_OPTIONS`） */
export const PRESSURE_AUDIT_STATUS = defineStatusMap({
  pending: { label: '待审核', tone: 'warning' },
  approved: { label: '已通过', tone: 'success' },
  rejected: { label: '已驳回', tone: 'error' },
})

/**
 * 压差录入方式。
 *
 * 旧实现用 antd 预设 `purple` 区分 OCR，属于「装饰性分类色」，DESIGN §4.1 不允许；
 * 这里改为语义区分：OCR 是系统识别（info），手工录入是中性（neutral）。
 */
export const PRESSURE_INPUT_TYPE = defineStatusMap({
  manual: { label: '手动', tone: 'neutral' },
  ocr: { label: 'OCR', tone: 'info' },
})

/** 压差时段值相对标准压差的判定结果（超差阈值 5 Pa，与业务判定一致） */
export const PRESSURE_VALUE_STATE = defineStatusMap({
  normal: { label: '正常', tone: 'neutral' },
  deviation: { label: '超差', tone: 'error' },
})

// ── 计划主数据（M0）：车间区块 / 产品标准 / 产品类型 / 客户类型 / 工序类型 / 批量状态 ──

/** 车间区块：头孢 / 非头孢 */
export const PLAN_BLOCK = defineStatusMap({
  cephalosporin: { label: '头孢', tone: 'info' },
  non_cephalosporin: { label: '非头孢', tone: 'neutral' },
})

/** 产品标准（销售计划按「品名 + 标准」小计） */
export const PRODUCT_STANDARD = defineStatusMap({
  internal_normal: { label: '内销·普通', tone: 'neutral' },
  internal_consistency: { label: '内销·一致性', tone: 'info' },
  export: { label: '出口', tone: 'brand' },
  self_use: { label: '自用', tone: 'warning' },
  internal_supply: { label: '内供', tone: 'info' },
})

/** 产品类型：成品 / 中间体 */
export const PRODUCT_TYPE = defineStatusMap({
  finished: { label: '成品', tone: 'success' },
  intermediate: { label: '中间体', tone: 'info' },
})

/** 客户类型：外部 / 内供 / 关联方 / 自用 */
export const CUSTOMER_TYPE = defineStatusMap({
  external: { label: '外部', tone: 'neutral' },
  internal_supply: { label: '内供', tone: 'info' },
  related_party: { label: '关联方', tone: 'warning' },
  self_use: { label: '自用', tone: 'neutral' },
})

/** 工序产出物类型 */
export const PLAN_STEP_TYPE = defineStatusMap({
  intermediate: { label: '中间体', tone: 'info' },
  finished: { label: '成品', tone: 'success' },
})

/** 批量配置状态 */
export const STEP_BATCH_SIZE_STATUS = defineStatusMap({
  draft: { label: '草稿', tone: 'neutral' },
  approved: { label: '已审批', tone: 'success' },
  archived: { label: '已归档', tone: 'neutral' },
})

// ── 销售计划（M2）：计划状态 / 交期状态 / 空白行状态 ──

/** 销售计划状态（4 值，与生产计划 8 状态不同） */
export const SALES_PLAN_STATUS = defineStatusMap({
  draft: { label: '草稿', tone: 'neutral' },
  submitted: { label: '已提交', tone: 'info' },
  approved: { label: '已批准', tone: 'success' },
  superseded: { label: '已替代', tone: 'neutral' },
})

/** 交期状态（服务端按 delivery_date 是否为空派生） */
export const SALES_DELIVERY_STATUS = defineStatusMap({
  pending_schedule: { label: '待排产', tone: 'warning' },
  scheduled: { label: '已排产', tone: 'success' },
})

/** 空白行状态（无销售明细的汇总行必填） */
export const SALES_BLANK_STATUS = defineStatusMap({
  no_demand: { label: '无需求', tone: 'neutral' },
  pending: { label: '待定', tone: 'warning' },
  stopped: { label: '停产', tone: 'neutral' },
  not_applicable: { label: '不适用', tone: 'neutral' },
})

/** 销售缺口状态（resolved 仅缺口消除自动写入，不可人工改写） */
export const SALES_GAP_STATUS = defineStatusMap({
  open: { label: '待推送', tone: 'warning' },
  pushed: { label: '已推送', tone: 'info' },
  resolved: { label: '已消除', tone: 'success' },
})

/** 结账库存快照来源 */
export const STOCK_SNAPSHOT_SOURCE = defineStatusMap({
  manual: { label: '手工', tone: 'neutral' },
  import: { label: '导入', tone: 'info' },
})

/**
 * 按业务状态值取元信息（含未知值兜底）。
 *
 * 后端返回的枚举是字符串，与字典 key 一致；为兼容「未来新增状态」不会崩，
 * 统一收口到 `resolveStatusMeta` 的 fallback（未知 / neutral）。
 */
export function productionStatusMeta<T extends string>(
  map: StatusMap<T>,
  value: string | null | undefined,
): StatusMeta {
  return resolveStatusMeta(map, (value ?? undefined) as T | undefined)
}

/** 状态字典 → 筛选下拉选项（保持字典定义顺序）。 */
export function statusFilterOptions<T extends string>(map: StatusMap<T>): { value: T; label: string }[] {
  return (Object.keys(map) as T[]).map((value) => ({ value, label: map[value].label }))
}