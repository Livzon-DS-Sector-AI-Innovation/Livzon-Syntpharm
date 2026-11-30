/**
 * 离职管理演示数据（Mock）。
 *
 * 用途：流程暂时都在飞书侧运行，平台侧数据尚未接齐。本模块提供可开关的演示数据，
 * 并支持「本地状态变化」用于逐条走查 TC-01~TC-12（刷新页面即还原）。
 *
 * 开关：`NEXT_PUBLIC_HR_OFFBOARDING_MOCK`
 * - `1` 强制开启；`0` 强制关闭；未设置时开发环境开启、生产关闭。
 *
 * 约束：
 * - 纯数据模块，不含 React 代码，服务端与客户端组件都可 import。
 * - 所有 id 以 `flow-` 开头；演示写入只改模块内存，不发请求。
 * - 真实模式（开关关闭）下所有写操作仍走 Server Action 或占位提示。
 */

import type {
  OffboardingAfterAction,
  OffboardingBoard,
  OffboardingCertificate,
  OffboardingClearanceItem,
  OffboardingFlowDetail,
  OffboardingFlowSummary,
  OffboardingNode,
  OffboardingReconciliationItem,
  OffboardingTodoGroup,
} from '@/types/hr'

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR

export function isOffboardingMockEnabled(): boolean {
  const flag = process.env.NEXT_PUBLIC_HR_OFFBOARDING_MOCK
  if (flag === '0') return false
  if (flag === '1') return true
  return process.env.NODE_ENV !== 'production'
}

function isoHoursAgo(hours: number): string {
  return new Date(Date.now() - hours * HOUR).toISOString()
}

function isoDaysAgo(days: number): string {
  return new Date(Date.now() - days * DAY).toISOString().slice(0, 10)
}

function isoDateAfterDays(days: number): string {
  return new Date(Date.now() + days * DAY).toISOString().slice(0, 10)
}

const STATUS_LABEL: Record<string, string> = {
  draft: '草稿',
  approving: '审批中',
  rejected: '已驳回',
  handover_pending: '待交接',
  clearance_in_progress: '清退中',
  closing: '待办结',
  closed: '已办结',
  archived: '已归档',
  withdrawn: '已撤回',
}

export function offboardingStatusLabel(status: string): string {
  return STATUS_LABEL[status] ?? status
}

/** 我的离职演示场景：一条用例一个场景，切换后即时生效。 */
export type MockScenarioKey = 'approving' | 'rejected' | 'clearance' | 'account' | 'missing' | 'closed'

export const MOCK_SCENARIO_OPTIONS: { value: MockScenarioKey; label: string; hint: string }[] = [
  { value: 'approving', label: '审批中', hint: 'TC-01：当前节点、进入时间、停留时长、下一责任人' },
  { value: 'rejected', label: '驳回待重提', hint: 'TC-08：保留第 1 轮驳回痕迹，重提后从第 2 节点继续' },
  { value: 'clearance', label: '清退阻断', hint: 'TC-03：第 2 节点未签，第 3 节点不可提交' },
  { value: 'account', label: '账号停用', hint: 'TC-12：网络管理员节点登记停用并回写时间' },
  { value: 'missing', label: '信息缺失', hint: 'TC-10：缺身份证号，办结被阻断' },
  { value: 'closed', label: '已办结', hint: 'TC-05 / TC-06：四项后续手续与离职证明版本' },
]

export interface MockLedgerWriteResult {
  ledger_record_no: string
  closed_at: string
  flow_id: string
}

interface FlowSeed {
  id: string
  flow_no: string
  name: string
  gender: string
  department_level1: string
  department_level2: string
  position: string
  position_level: string
  leave_category: string
  leave_reason: string
  status: string
  current_node_name: string | null
  entered_hours_ago: number | null
  elapsed_hours: number | null
  next_owner_names: string[] | null
  hire_date: string
  leave_date: string | null
  expect_leave_date: string | null
  is_stuck: boolean
  is_overdue: boolean
  /** 审批走到第几个节点；0 表示审批已全部结束 */
  approval_seq: number
  /** 是否存在「驳回后重提」的第一轮记录 */
  has_rejected_round?: boolean
  /** 驳回场景：只有第 1 轮，部门负责人已驳回 */
  rejected_only?: boolean
  /** 清退当前节点序号（未签字）；0 表示全部签完 */
  clearance_seq?: number
  missing_fields?: string[] | null
  /** 是否已有当前版本的离职证明 */
  has_certificate?: boolean
  /** 属于「我的离职」演示场景 */
  scenario?: MockScenarioKey
}

const ADMIN_SEEDS: FlowSeed[] = [
  {
    id: 'flow-001',
    flow_no: 'LZ-2026-0118',
    name: '张伟',
    gender: '男',
    department_level1: '生产一部',
    department_level2: '合成车间',
    position: '合成操作工',
    position_level: '员工级',
    leave_category: '主动离职',
    leave_reason: '个人职业规划调整，回原籍发展。',
    status: 'clearance_in_progress',
    current_node_name: '部门考勤员',
    entered_hours_ago: 52,
    elapsed_hours: 52,
    next_owner_names: ['李娜'],
    hire_date: '2021-03-15',
    leave_date: isoDateAfterDays(15),
    expect_leave_date: isoDateAfterDays(15),
    is_stuck: true,
    is_overdue: true,
    approval_seq: 0,
    clearance_seq: 2,
  },
  {
    id: 'flow-002',
    flow_no: 'LZ-2026-0121',
    name: '李静',
    gender: '女',
    department_level1: '质量管理部',
    department_level2: 'QA 组',
    position: '质量工程师',
    position_level: '员工级',
    leave_category: '主动离职',
    leave_reason: '家庭原因，需要回老家照顾老人。',
    status: 'approving',
    current_node_name: '部门负责人',
    entered_hours_ago: 30,
    elapsed_hours: 30,
    next_owner_names: ['陈立'],
    hire_date: '2022-07-01',
    leave_date: isoDateAfterDays(28),
    expect_leave_date: isoDateAfterDays(28),
    is_stuck: false,
    is_overdue: true,
    approval_seq: 2,
    has_rejected_round: true,
  },
  {
    id: 'flow-003',
    flow_no: 'LZ-2026-0123',
    name: '王芳',
    gender: '女',
    department_level1: '研发中心',
    department_level2: '制剂研究室',
    position: '研究员',
    position_level: '主管级',
    leave_category: '主动离职',
    leave_reason: '继续深造，已收到博士录取通知。',
    status: 'approving',
    current_node_name: '分管领导',
    entered_hours_ago: 6,
    elapsed_hours: 6,
    next_owner_names: ['周海'],
    hire_date: '2020-09-10',
    leave_date: isoDateAfterDays(32),
    expect_leave_date: isoDateAfterDays(32),
    is_stuck: false,
    is_overdue: false,
    approval_seq: 3,
  },
  {
    id: 'flow-004',
    flow_no: 'LZ-2026-0115',
    name: '陈晨',
    gender: '男',
    department_level1: '仓储部',
    department_level2: '成品库',
    position: '库管员',
    position_level: '员工级',
    leave_category: '实习生离职',
    leave_reason: '实习期满，返校完成毕业论文。',
    status: 'closing',
    current_node_name: '人事行政部确认',
    entered_hours_ago: 4,
    elapsed_hours: 4,
    next_owner_names: ['赵敏'],
    hire_date: '2026-06-01',
    leave_date: isoDateAfterDays(3),
    expect_leave_date: isoDateAfterDays(3),
    is_stuck: false,
    is_overdue: false,
    approval_seq: 0,
    clearance_seq: 0,
  },
  {
    id: 'flow-005',
    flow_no: 'LZ-2026-0096',
    name: '刘洋',
    gender: '男',
    department_level1: '生产二部',
    department_level2: '精制车间',
    position: '班长',
    position_level: '主管级',
    leave_category: '主动离职',
    leave_reason: '接受外部机会。',
    status: 'closed',
    current_node_name: null,
    entered_hours_ago: null,
    elapsed_hours: null,
    next_owner_names: null,
    hire_date: '2018-04-02',
    leave_date: isoDaysAgo(6),
    expect_leave_date: isoDaysAgo(6),
    is_stuck: false,
    is_overdue: false,
    approval_seq: 0,
    clearance_seq: 0,
    has_certificate: true,
  },
  {
    id: 'flow-006',
    flow_no: 'LZ-2026-0126',
    name: '赵敏',
    gender: '女',
    department_level1: '行政人事部',
    department_level2: '人事组',
    position: '人事专员',
    position_level: '员工级',
    leave_category: '主动离职',
    leave_reason: '个人发展。',
    status: 'handover_pending',
    current_node_name: '待交接',
    entered_hours_ago: 20,
    elapsed_hours: 20,
    next_owner_names: ['赵敏'],
    hire_date: '2023-02-20',
    leave_date: isoDateAfterDays(20),
    expect_leave_date: isoDateAfterDays(20),
    is_stuck: false,
    is_overdue: false,
    approval_seq: 0,
  },
  {
    id: 'flow-009',
    flow_no: 'LZ-2026-0129',
    name: '孙悦',
    gender: '女',
    department_level1: '生产一部',
    department_level2: '发酵车间',
    position: '发酵操作工',
    position_level: '员工级',
    leave_category: '主动离职',
    leave_reason: '个人原因。',
    status: 'clearance_in_progress',
    current_node_name: '网络管理员',
    entered_hours_ago: 8,
    elapsed_hours: 8,
    next_owner_names: ['吴强'],
    hire_date: '2022-11-07',
    leave_date: isoDateAfterDays(10),
    expect_leave_date: isoDateAfterDays(10),
    is_stuck: false,
    is_overdue: false,
    approval_seq: 0,
    clearance_seq: 3,
  },
  {
    id: 'flow-010',
    flow_no: 'LZ-2026-0131',
    name: '周敏',
    gender: '女',
    department_level1: '质量管理部',
    department_level2: 'QC 组',
    position: '检验员',
    position_level: '员工级',
    leave_category: '主动离职',
    leave_reason: '家庭搬迁。',
    status: 'closing',
    current_node_name: '人事行政部确认',
    entered_hours_ago: 12,
    elapsed_hours: 12,
    next_owner_names: ['赵敏'],
    hire_date: '2024-05-06',
    leave_date: isoDateAfterDays(5),
    expect_leave_date: isoDateAfterDays(5),
    is_stuck: false,
    is_overdue: false,
    approval_seq: 0,
    clearance_seq: 0,
    missing_fields: ['身份证号'],
  },
]

const SELF_SEEDS: FlowSeed[] = [
  {
    id: 'flow-101',
    flow_no: 'LZ-2026-0201',
    name: '张三',
    gender: '男',
    department_level1: '生产一部',
    department_level2: '合成车间',
    position: '合成操作工',
    position_level: '员工级',
    leave_category: '主动离职',
    leave_reason: '个人职业规划调整。',
    status: 'approving',
    current_node_name: '部门负责人',
    entered_hours_ago: 30,
    elapsed_hours: 30,
    next_owner_names: ['陈立'],
    hire_date: '2021-03-15',
    leave_date: isoDateAfterDays(28),
    expect_leave_date: isoDateAfterDays(28),
    is_stuck: false,
    is_overdue: true,
    approval_seq: 2,
    scenario: 'approving',
  },
  {
    id: 'flow-102',
    flow_no: 'LZ-2026-0202',
    name: '张三',
    gender: '男',
    department_level1: '生产一部',
    department_level2: '合成车间',
    position: '合成操作工',
    position_level: '员工级',
    leave_category: '主动离职',
    leave_reason: '个人职业规划调整。',
    status: 'rejected',
    current_node_name: '待修改重提',
    entered_hours_ago: 18,
    elapsed_hours: 18,
    next_owner_names: ['本人'],
    hire_date: '2021-03-15',
    leave_date: isoDateAfterDays(26),
    expect_leave_date: isoDateAfterDays(26),
    is_stuck: false,
    is_overdue: false,
    approval_seq: 1,
    rejected_only: true,
    scenario: 'rejected',
  },
  {
    id: 'flow-103',
    flow_no: 'LZ-2026-0203',
    name: '张三',
    gender: '男',
    department_level1: '生产一部',
    department_level2: '合成车间',
    position: '合成操作工',
    position_level: '员工级',
    leave_category: '主动离职',
    leave_reason: '个人职业规划调整。',
    status: 'clearance_in_progress',
    current_node_name: '部门考勤员',
    entered_hours_ago: 20,
    elapsed_hours: 20,
    next_owner_names: ['本人'],
    hire_date: '2021-03-15',
    leave_date: isoDateAfterDays(14),
    expect_leave_date: isoDateAfterDays(14),
    is_stuck: false,
    is_overdue: false,
    approval_seq: 0,
    clearance_seq: 2,
    scenario: 'clearance',
  },
  {
    id: 'flow-104',
    flow_no: 'LZ-2026-0204',
    name: '张三',
    gender: '男',
    department_level1: '生产一部',
    department_level2: '合成车间',
    position: '合成操作工',
    position_level: '员工级',
    leave_category: '主动离职',
    leave_reason: '个人职业规划调整。',
    status: 'clearance_in_progress',
    current_node_name: '网络管理员',
    entered_hours_ago: 8,
    elapsed_hours: 8,
    next_owner_names: ['吴强'],
    hire_date: '2021-03-15',
    leave_date: isoDateAfterDays(12),
    expect_leave_date: isoDateAfterDays(12),
    is_stuck: false,
    is_overdue: false,
    approval_seq: 0,
    clearance_seq: 3,
    scenario: 'account',
  },
  {
    id: 'flow-105',
    flow_no: 'LZ-2026-0205',
    name: '张三',
    gender: '男',
    department_level1: '生产一部',
    department_level2: '合成车间',
    position: '合成操作工',
    position_level: '员工级',
    leave_category: '主动离职',
    leave_reason: '个人职业规划调整。',
    status: 'closing',
    current_node_name: '人事行政部确认',
    entered_hours_ago: 10,
    elapsed_hours: 10,
    next_owner_names: ['赵敏'],
    hire_date: '2021-03-15',
    leave_date: isoDateAfterDays(5),
    expect_leave_date: isoDateAfterDays(5),
    is_stuck: false,
    is_overdue: false,
    approval_seq: 0,
    clearance_seq: 0,
    missing_fields: ['身份证号'],
    scenario: 'missing',
  },
  {
    id: 'flow-106',
    flow_no: 'LZ-2026-0206',
    name: '张三',
    gender: '男',
    department_level1: '生产一部',
    department_level2: '合成车间',
    position: '合成操作工',
    position_level: '员工级',
    leave_category: '主动离职',
    leave_reason: '个人职业规划调整。',
    status: 'closed',
    current_node_name: null,
    entered_hours_ago: null,
    elapsed_hours: null,
    next_owner_names: null,
    hire_date: '2021-03-15',
    leave_date: isoDaysAgo(6),
    expect_leave_date: isoDaysAgo(6),
    is_stuck: false,
    is_overdue: false,
    approval_seq: 0,
    clearance_seq: 0,
    has_certificate: true,
    scenario: 'closed',
  },
  {
    id: 'flow-107',
    flow_no: 'LZ-2026-0207',
    name: '张三',
    gender: '男',
    department_level1: '生产一部',
    department_level2: '合成车间',
    position: '合成操作工',
    position_level: '员工级',
    leave_category: '主动离职',
    leave_reason: '个人职业规划调整。',
    status: 'withdrawn',
    current_node_name: null,
    entered_hours_ago: null,
    elapsed_hours: null,
    next_owner_names: null,
    hire_date: '2021-03-15',
    leave_date: null,
    expect_leave_date: isoDateAfterDays(20),
    is_stuck: false,
    is_overdue: false,
    approval_seq: 0,
  },
]

const SCENARIO_FLOW_ID: Record<MockScenarioKey, string> = {
  approving: 'flow-101',
  rejected: 'flow-102',
  clearance: 'flow-103',
  account: 'flow-104',
  missing: 'flow-105',
  closed: 'flow-106',
}

const SELF_FLOW_IDS = new Set([...Object.values(SCENARIO_FLOW_ID), 'flow-107'])
const ADMIN_FLOW_IDS = ADMIN_SEEDS.map((seed) => seed.id)

const APPROVAL_TEMPLATE = [
  { seq: 1, code: 'employee_apply', name: '员工发起申请', type: 'apply', ownerKey: 'self' },
  { seq: 2, code: 'dept_leader', name: '部门负责人', type: 'approval', ownerKey: 'dept_leader' },
  { seq: 3, code: 'div_leader', name: '分管领导', type: 'approval', ownerKey: 'div_leader' },
  { seq: 4, code: 'ehs', name: '安全环保部', type: 'approval', ownerKey: 'ehs' },
  { seq: 5, code: 'employee_confirm', name: '员工确认', type: 'confirm', ownerKey: 'self' },
  { seq: 6, code: 'hr_admin', name: '人事行政部', type: 'approval', ownerKey: 'hr_admin' },
  { seq: 7, code: 'general_manager', name: '总经理', type: 'approval', ownerKey: 'gm' },
]

const OWNER_BY_KEY: Record<string, string> = {
  dept_leader: '陈立',
  div_leader: '周海',
  ehs: '孙敏',
  hr_admin: '赵敏',
  gm: '王总',
}

const CLEARANCE_TEMPLATE = [
  '部门负责人',
  '部门考勤员',
  '网络管理员',
  '宿舍管理员',
  '培训主管',
  '财务出纳/财务经理',
  '薪酬主管',
  '招聘主管',
  '员工或委托人',
  '人事行政部',
]

function ownerOf(seed: FlowSeed, ownerKey: string): string {
  return ownerKey === 'self' ? seed.name : (OWNER_BY_KEY[ownerKey] ?? '—')
}

function buildRoundNodes(seed: FlowSeed, round: number, activeSeq: number): OffboardingNode[] {
  const gmRequired = seed.position_level.includes('主管') || seed.position_level.includes('经理')
  return APPROVAL_TEMPLATE.map((tpl) => {
    if (tpl.seq === 7 && !gmRequired) {
      return {
        seq: tpl.seq,
        node_code: tpl.code,
        node_name: tpl.name,
        node_type: tpl.type,
        round,
        status: 'skipped',
        owner_name: ownerOf(seed, tpl.ownerKey),
        entered_at: null,
        finished_at: null,
        elapsed_hours: null,
        deadline_at: null,
        is_overdue: false,
        comment: '非主管级及以上，系统自动跳过。',
      }
    }

    let status = 'pending'
    if (activeSeq === 0 || tpl.seq < activeSeq) status = 'approved'
    else if (tpl.seq === activeSeq) status = 'active'

    const finished = status === 'approved'
    const active = status === 'active'
    const entered = active && seed.entered_hours_ago !== null
      ? seed.entered_hours_ago
      : finished
        ? 80 - tpl.seq * 8
        : null

    return {
      seq: tpl.seq,
      node_code: tpl.code,
      node_name: tpl.name,
      node_type: tpl.type,
      round,
      status,
      owner_name: ownerOf(seed, tpl.ownerKey),
      entered_at: entered === null ? null : isoHoursAgo(entered),
      finished_at: finished && entered !== null ? isoHoursAgo(Math.max(entered - 2, 0)) : null,
      elapsed_hours: active ? seed.elapsed_hours : finished ? 2 : null,
      deadline_at: active && entered !== null ? isoHoursAgo(entered - 24) : null,
      is_overdue: active ? seed.is_overdue : false,
      comment: finished ? '同意，已确认交接安排。' : null,
    }
  })
}

function buildRejectedRound(seed: FlowSeed): OffboardingNode[] {
  return APPROVAL_TEMPLATE.map((tpl) => {
    const rejected = tpl.seq === 2
    const approved = tpl.seq === 1
    return {
      seq: tpl.seq,
      node_code: tpl.code,
      node_name: tpl.name,
      node_type: tpl.type,
      round: 1,
      status: rejected ? 'rejected' : approved ? 'approved' : 'pending',
      owner_name: ownerOf(seed, tpl.ownerKey),
      entered_at: rejected ? isoHoursAgo(48) : approved ? isoHoursAgo(52) : null,
      finished_at: rejected ? isoHoursAgo(18) : approved ? isoHoursAgo(50) : null,
      elapsed_hours: rejected ? 30 : approved ? 2 : null,
      deadline_at: rejected ? isoHoursAgo(24) : null,
      is_overdue: false,
      comment: rejected ? '交接人尚未确定，请补充接替人后重新提交。' : null,
    }
  })
}

function buildNodes(seed: FlowSeed): OffboardingNode[] {
  if (seed.rejected_only) return buildRejectedRound(seed)
  if (seed.has_rejected_round) {
    return [...buildRejectedRound(seed), ...buildRoundNodes(seed, 2, seed.approval_seq)]
  }
  return buildRoundNodes(seed, 1, seed.approval_seq)
}

function buildClearance(seed: FlowSeed): OffboardingClearanceItem[] {
  if (!['clearance_in_progress', 'closing', 'closed', 'archived'].includes(seed.status)) return []
  const currentSeq = seed.clearance_seq ?? 0
  return CLEARANCE_TEMPLATE.map((name, index) => {
    const seq = index + 1
    const signed = currentSeq === 0 ? true : seq < currentSeq
    const active = currentSeq > 0 && seq === currentSeq
    const accountNode = name === '网络管理员'
    return {
      id: `${seed.id}-clearance-${seq}`,
      seq,
      node_code: `clearance_${seq}`,
      node_name: name,
      assignee_name: name === '员工或委托人' ? seed.name : name,
      status: signed ? 'signed' : active ? 'active' : 'pending',
      signed,
      signed_at: signed ? isoHoursAgo(70 - seq * 3) : null,
      signer_name: signed ? (name === '员工或委托人' ? seed.name : name) : null,
      sign_method: signed ? 'online' : null,
      account_disabled: accountNode && signed,
      account_disabled_at: accountNode && signed ? isoHoursAgo(40) : null,
      related_systems: accountNode ? ['门禁', '飞书', '企业微信', 'ERP'] : null,
      remark: accountNode && signed ? '账号已于最后工作日前停用完毕。' : null,
      can_operate: active,
    }
  })
}

function buildAfterActions(seed: FlowSeed): OffboardingAfterAction[] {
  if (!['closed', 'archived'].includes(seed.status)) return []
  return buildFourAfterActions(seed, true)
}

function buildFourAfterActions(seed: FlowSeed, done: boolean): OffboardingAfterAction[] {
  const items = [
    { type: 'social_insurance', label: '社保减员', days: 30 },
    { type: 'housing_fund', label: '公积金封存', days: 30 },
    { type: 'archive_transfer', label: '档案转移', days: 45 },
    { type: 'certificate_archive', label: '离职证明归档', days: 15 },
  ]
  return items.map((item, index) => ({
    id: `${seed.id}-after-${index + 1}`,
    action_type: item.type,
    action_label: item.label,
    status: done ? 'done' : index === 0 ? 'processing' : 'pending',
    due_date: isoDateAfterDays(item.days - 25),
    owner_name: '赵敏',
    completed_at: done ? isoHoursAgo(24 * (2 + index)) : null,
    remark: done ? '已办结并留存回执。' : null,
  }))
}

function buildCertificates(seed: FlowSeed): OffboardingCertificate[] {
  if (!seed.has_certificate) return []
  return [
    {
      id: `${seed.id}-cert-1`,
      version: 1,
      is_current: true,
      reason: null,
      file_name: `${seed.name}-离职证明-V1.docx`,
      generated_at: isoHoursAgo(24 * 5),
      voided_at: null,
      void_reason: null,
    },
  ]
}

const detailStore: Record<string, OffboardingFlowDetail> = {}
let selfName = '张三'
let currentScenario: MockScenarioKey = 'approving'

function findSeed(id: string): FlowSeed | undefined {
  const seed = [...ADMIN_SEEDS, ...SELF_SEEDS].find((item) => item.id === id)
  if (!seed) return undefined
  if (SELF_FLOW_IDS.has(seed.id)) return { ...seed, name: selfName }
  return seed
}

function resetSelfDetails() {
  SELF_FLOW_IDS.forEach((id) => {
    delete detailStore[id]
  })
}

function buildDetail(seed: FlowSeed): OffboardingFlowDetail {
  const closed = ['closed', 'archived'].includes(seed.status)
  return {
    id: seed.id,
    flow_no: seed.flow_no,
    flow_type: seed.leave_category === '实习生离职' ? 'intern' : 'active',
    source: 'feishu_sync',
    feishu_instance_code: `MOCK-${seed.id.toUpperCase()}`,
    employee_profile_id: `mock-profile-${seed.id}`,
    departure_record_id: closed ? `mock-departure-${seed.id}` : null,
    name: seed.name,
    gender: seed.gender,
    position: seed.position,
    department_level1: seed.department_level1,
    department_level2: seed.department_level2,
    hire_date: seed.hire_date,
    position_level: seed.position_level,
    personnel_identity: seed.leave_category === '实习生离职' ? '实习生' : '正式工',
    group_classification: '生产一线',
    education: '本科',
    age: 30,
    id_card_no_masked: seed.missing_fields?.includes('身份证号') ? null : '4401**********1234',
    leave_category: seed.leave_category,
    leave_reason: seed.leave_reason,
    expect_leave_date: seed.expect_leave_date,
    leave_date: seed.leave_date,
    social_insurance_end_month: seed.leave_date ? seed.leave_date.slice(0, 7) : null,
    housing_fund_end_month: seed.leave_date ? seed.leave_date.slice(0, 7) : null,
    status: seed.status,
    status_label: offboardingStatusLabel(seed.status),
    raw_status: seed.status === 'approving' ? 'APPROVING' : seed.status === 'rejected' ? 'REJECTED' : 'FINISHED',
    current_node_name: seed.current_node_name,
    current_node_entered_at: seed.entered_hours_ago === null ? null : isoHoursAgo(seed.entered_hours_ago),
    current_node_deadline_at: seed.entered_hours_ago === null ? null : isoHoursAgo(seed.entered_hours_ago - 24),
    elapsed_hours: seed.elapsed_hours,
    next_owner_names: seed.next_owner_names,
    next_owner_open_ids: null,
    org_snapshot: {
      department_names: [seed.department_level1, seed.department_level2],
      leader_open_ids: ['ou_mock_dept_leader'],
      captured_at: isoHoursAgo(seed.entered_hours_ago === null ? 24 * 20 : seed.entered_hours_ago + 72),
    },
    missing_fields: seed.missing_fields ?? null,
    sync_error: null,
    last_synced_at: isoHoursAgo(0.2),
    closed_at: closed ? isoHoursAgo(24 * 6) : null,
    archived_at: null,
    nodes: buildNodes(seed),
    clearance_items: buildClearance(seed),
    certificates: buildCertificates(seed),
    after_actions: buildAfterActions(seed),
  }
}

function ensureDetail(id: string): OffboardingFlowDetail | null {
  const seed = findSeed(id)
  if (!seed) return null
  if (!detailStore[id]) detailStore[id] = buildDetail(seed)
  return detailStore[id]
}

function cloneDetail(detail: OffboardingFlowDetail): OffboardingFlowDetail {
  return structuredClone(detail)
}

function elapsedHours(value?: string | null): number | null {
  if (!value) return null
  return Number(((Date.now() - new Date(value).getTime()) / HOUR).toFixed(1))
}

function summaryOf(detail: OffboardingFlowDetail): OffboardingFlowSummary {
  const terminal = ['closed', 'archived', 'withdrawn'].includes(detail.status)
  const elapsed = elapsedHours(detail.current_node_entered_at)
  const overdue =
    !!detail.current_node_deadline_at && !terminal && Date.now() > new Date(detail.current_node_deadline_at).getTime()
  return {
    id: detail.id,
    flow_no: detail.flow_no,
    name: detail.name,
    department_level1: detail.department_level1,
    department_level2: detail.department_level2,
    position: detail.position,
    leave_category: detail.leave_category,
    status: detail.status,
    status_label: detail.status_label,
    current_node_name: detail.current_node_name,
    current_node_entered_at: detail.current_node_entered_at,
    current_node_deadline_at: detail.current_node_deadline_at,
    elapsed_hours: elapsed,
    next_owner_names: detail.next_owner_names,
    leave_date: detail.leave_date,
    missing_fields: detail.missing_fields,
    is_stuck: !terminal && elapsed !== null && elapsed > 48,
    is_overdue: overdue,
    sync_error: null,
    last_synced_at: detail.last_synced_at,
    closed_at: detail.closed_at,
    created_at: detail.org_snapshot?.captured_at ?? null,
  }
}

function adminSummaries(): OffboardingFlowSummary[] {
  return ADMIN_FLOW_IDS.map((id) => ensureDetail(id))
    .filter((detail): detail is OffboardingFlowDetail => detail !== null)
    .map(summaryOf)
}

/** 切换「我的离职」演示场景（本地生效，刷新还原）。 */
export function mockSetScenario(key: MockScenarioKey) {
  currentScenario = key
}

export function mockGetScenario(): MockScenarioKey {
  return currentScenario
}

export function mockScenarioFlowId(): string {
  return SCENARIO_FLOW_ID[currentScenario]
}

/** 我的离职：当前场景流程 + 历史申请（已办结 / 已撤回）。 */
export function mockSelfFlows(name: string): { items: OffboardingFlowSummary[]; total: number } {
  if (selfName !== name) {
    selfName = name
    resetSelfDetails()
  }
  const currentId = SCENARIO_FLOW_ID[currentScenario]
  const ids = currentId === 'flow-106' ? ['flow-106', 'flow-107'] : [currentId, 'flow-106', 'flow-107']
  const items = ids
    .map((id) => ensureDetail(id))
    .filter((detail): detail is OffboardingFlowDetail => detail !== null)
    .map(summaryOf)
  return { items, total: items.length }
}

/** 管理列表：与真实接口一致的筛选参数。 */
export function mockFlowList(params?: {
  keyword?: string
  department?: string
  status?: string
  page?: number
  page_size?: number
}): { items: OffboardingFlowSummary[]; total: number } {
  const keyword = params?.keyword?.trim().toLowerCase()
  const department = params?.department?.trim()

  let items = adminSummaries()
  if (keyword) {
    items = items.filter((item) =>
      [item.name, item.flow_no, item.department_level1, item.department_level2, item.position]
        .join(' ')
        .toLowerCase()
        .includes(keyword),
    )
  }
  if (department) {
    items = items.filter(
      (item) => item.department_level1.includes(department) || item.department_level2.includes(department),
    )
  }
  if (params?.status) {
    items = items.filter((item) => item.status === params.status)
  }

  const total = items.length
  const page = params?.page ?? 1
  const pageSize = params?.page_size ?? 20
  const start = (page - 1) * pageSize
  return { items: items.slice(start, start + pageSize), total }
}

/** 流程详情（深拷贝，保证 React Query 能识别数据变化）。 */
export function mockFlowDetail(id: string): OffboardingFlowDetail | null {
  const detail = ensureDetail(id)
  return detail ? cloneDetail(detail) : null
}

/** 卡点看板。 */
export function mockBoard(department?: string): OffboardingBoard {
  const all = adminSummaries()
  const scoped = department
    ? all.filter(
        (item) => item.department_level1.includes(department) || item.department_level2.includes(department),
      )
    : all
  const items = scoped.filter((item) => item.is_stuck)
  const departmentMap = new Map<string, { department_level1: string; total: number; stuck: number }>()
  scoped.forEach((item) => {
    const entry = departmentMap.get(item.department_level1) ?? {
      department_level1: item.department_level1,
      total: 0,
      stuck: 0,
    }
    entry.total += 1
    if (item.is_stuck) entry.stuck += 1
    departmentMap.set(item.department_level1, entry)
  })
  return {
    stuck_total: items.length,
    departments: [...departmentMap.values()],
    items,
  }
}

/** 我的待办。 */
export function mockTodos(): OffboardingTodoGroup[] {
  const all = adminSummaries()
  const groups: OffboardingTodoGroup[] = [
    { key: 'clearance', label: '待我签字的清退', total: 0, items: [] },
    { key: 'approval', label: '待我审批', total: 0, items: [] },
    { key: 'closing', label: '待我确认办结', total: 0, items: [] },
  ]
  all.forEach((item) => {
    if (item.status === 'clearance_in_progress') groups[0].items.push(item)
    if (item.status === 'approving') groups[1].items.push(item)
    if (item.status === 'closing') groups[2].items.push(item)
  })
  groups.forEach((group) => {
    group.total = group.items.length
  })
  return groups
}

/* ─────────────── 演示写操作（仅 mock 模式调用） ─────────────── */

export function mockWithdrawFlow(flowId: string): boolean {
  const detail = ensureDetail(flowId)
  if (!detail || detail.status !== 'approving') return false
  detail.status = 'withdrawn'
  detail.status_label = offboardingStatusLabel('withdrawn')
  detail.current_node_name = null
  detail.current_node_entered_at = null
  detail.current_node_deadline_at = null
  detail.elapsed_hours = null
  detail.next_owner_names = null
  return true
}

export function mockResubmitFlow(flowId: string): boolean {
  const detail = ensureDetail(flowId)
  const seed = findSeed(flowId)
  if (!detail || !seed || detail.status !== 'rejected') return false
  const rounds = detail.nodes.map((node) => node.round)
  const nextRound = Math.max(...rounds, 1) + 1
  detail.nodes = [...detail.nodes, ...buildRoundNodes({ ...seed, entered_hours_ago: 0 }, nextRound, 2)]
  detail.status = 'approving'
  detail.status_label = offboardingStatusLabel('approving')
  detail.current_node_name = '部门负责人'
  detail.current_node_entered_at = new Date().toISOString()
  detail.current_node_deadline_at = new Date(Date.now() + DAY).toISOString()
  detail.elapsed_hours = 0
  detail.next_owner_names = ['陈立']
  detail.missing_fields = null
  return true
}

export function mockCloseFlow(flowId: string): MockLedgerWriteResult | null {
  const detail = ensureDetail(flowId)
  const seed = findSeed(flowId)
  if (!detail || !seed) return null
  if (detail.missing_fields?.length) return null
  const now = new Date().toISOString()
  detail.status = 'closed'
  detail.status_label = offboardingStatusLabel('closed')
  detail.closed_at = now
  detail.departure_record_id = `MOCK-DEP-${flowId.toUpperCase()}`
  detail.current_node_name = null
  detail.current_node_entered_at = null
  detail.current_node_deadline_at = null
  detail.elapsed_hours = null
  detail.next_owner_names = null
  detail.after_actions = buildFourAfterActions({ ...seed, status: 'closed' }, false)
  return {
    ledger_record_no: `LZ-TZ-${new Date().getFullYear()}-${flowId.slice(-3)}`,
    closed_at: now,
    flow_id: flowId,
  }
}

export function mockSignClearance(flowId: string, itemId: string): { ok: boolean; reason?: string } {
  const detail = ensureDetail(flowId)
  if (!detail) return { ok: false, reason: '流程不存在' }
  const items = [...detail.clearance_items].sort((a, b) => a.seq - b.seq)
  const target = items.find((item) => item.id === itemId)
  if (!target) return { ok: false, reason: '节点不存在' }
  if (target.signed) return { ok: false, reason: '该节点已签字' }
  const previous = items.find((item) => item.seq === target.seq - 1)
  if (previous && !previous.signed) {
    return { ok: false, reason: `请等待「${previous.node_name}」完成后再签字` }
  }

  const now = new Date().toISOString()
  target.signed = true
  target.status = 'signed'
  target.signed_at = now
  target.signer_name = detail.name
  target.sign_method = 'online'
  target.can_operate = false

  const next = items.find((item) => item.seq === target.seq + 1)
  if (next) {
    next.status = 'active'
    next.can_operate = true
    detail.current_node_name = next.node_name
    detail.current_node_entered_at = now
    detail.current_node_deadline_at = new Date(Date.now() + DAY).toISOString()
    detail.elapsed_hours = 0
    detail.next_owner_names = [next.assignee_name ?? next.node_name]
  } else {
    detail.status = 'closing'
    detail.status_label = offboardingStatusLabel('closing')
    detail.current_node_name = '人事行政部确认'
    detail.current_node_entered_at = now
    detail.current_node_deadline_at = new Date(Date.now() + DAY).toISOString()
    detail.elapsed_hours = 0
    detail.next_owner_names = ['赵敏']
  }
  return { ok: true }
}

export function mockSetAccountDisabled(flowId: string, itemId: string, disabled: boolean): boolean {
  const detail = ensureDetail(flowId)
  const target = detail?.clearance_items.find((item) => item.id === itemId)
  if (!detail || !target) return false
  target.account_disabled = disabled
  target.account_disabled_at = disabled ? new Date().toISOString() : null
  if (disabled) target.related_systems = ['门禁', '飞书', '企业微信', 'ERP']
  target.remark = disabled ? '账号已于最后工作日前停用完毕。' : null
  return true
}

export function mockCreateCertificate(flowId: string, reason?: string): boolean {
  const detail = ensureDetail(flowId)
  if (!detail) return false
  const current = detail.certificates.find((item) => item.is_current)
  if (current) {
    current.is_current = false
    current.voided_at = new Date().toISOString()
    current.void_reason = reason ?? '重新开具'
  }
  const version = detail.certificates.reduce((max, item) => Math.max(max, item.version), 0) + 1
  detail.certificates = [
    ...detail.certificates,
    {
      id: `${flowId}-cert-${version}`,
      version,
      is_current: true,
      reason: reason ?? null,
      file_name: `${detail.name}-离职证明-V${version}.docx`,
      generated_at: new Date().toISOString(),
      voided_at: null,
      void_reason: null,
    },
  ]
  return true
}

export function mockVoidCertificate(flowId: string, certId: string, reason: string): boolean {
  const detail = ensureDetail(flowId)
  const target = detail?.certificates.find((item) => item.id === certId)
  if (!target) return false
  target.is_current = false
  target.voided_at = new Date().toISOString()
  target.void_reason = reason
  return true
}

/** 待核对清单：飞书已通过、平台无记录的实例。 */
export function mockReconciliationItems(): OffboardingReconciliationItem[] {
  return [
    {
      instance_code: 'MOCK-FS-20261128-001',
      approval_name: '员工离职申请',
      raw_status: 'PASS',
      started_at: isoHoursAgo(30),
      employee_name: '何静',
      matched_flow_id: null,
    },
    {
      instance_code: 'MOCK-FS-20261127-002',
      approval_name: '员工离职申请',
      raw_status: 'PASS',
      started_at: isoHoursAgo(52),
      employee_name: '许强',
      matched_flow_id: null,
    },
  ]
}