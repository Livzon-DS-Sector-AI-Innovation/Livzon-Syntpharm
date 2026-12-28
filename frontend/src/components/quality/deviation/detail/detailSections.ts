'use client'

import type { ComponentType } from 'react'
import {
  AuditOutlined,
  BranchesOutlined,
  FileSearchOutlined,
  HistoryOutlined,
  NumberOutlined,
  ProfileOutlined,
  RobotOutlined,
  TeamOutlined,
} from '@ant-design/icons'
import type { DeviationLedgerDetail } from '@/types/quality'

/**
 * 偏差详情页分区注册表：导航条、板块标题、锚点三处共用同一份元数据，
 * 避免「导航里有、页面上没有」或标题文案漂移。
 */

export type DeviationSectionKey =
  | 'basic-info'
  | 'ai-analysis'
  | 'investigation'
  | 'cross-dept-review'
  | 'review'
  | 'final-code'
  | 'review-timeline'
  | 'flow'

type SectionIcon = ComponentType<{ className?: string }>

/** 板块色调：全部为静态 Tailwind 类名，禁止模板拼接，否则 JIT 扫不到 */
export interface SectionTone {
  /** 板块左侧 3px 色条 */
  bar: string
  /** 标题区底色 */
  headerBg: string
  /** 图标块底色 + 图标颜色 */
  iconBox: string
  /** 导航条选中态：边框 + 底色（文字色需落在内层 span 上） */
  chipActive: string
  /** 导航条悬浮态边框（作用于 button） */
  chipHoverBorder: string
  /** 导航条悬浮态文字色（作用于内层 span，配合 group-hover） */
  chipHoverText: string
}

/**
 * 导航 chip 统一主色：chip 表达的是「当前位置」，与板块是否待办无关，
 * 因此两套 tone 共用同一组 chip 样式。
 */
const CHIP_ACTIVE = 'border-[var(--brand-primary)] bg-[var(--brand-primary)]'
const CHIP_HOVER_BORDER = 'hover:border-[var(--brand-primary)]'
const CHIP_HOVER_TEXT = 'group-hover:text-[var(--brand-primary)]'

/** 常态：中性灰，只做区域分隔，不抢注意力 */
export const SECTION_TONE: SectionTone = {
  bar: 'bg-[var(--color-hairline-strong)]',
  headerBg: 'bg-[var(--color-surface-soft)]',
  iconBox: 'bg-[var(--color-fill)] text-[var(--text-secondary)]',
  chipActive: CHIP_ACTIVE,
  chipHoverBorder: CHIP_HOVER_BORDER,
  chipHoverText: CHIP_HOVER_TEXT,
}

/** 待办：主色，语义是「当前登录人需要在这里动手」（DESIGN.md §3.4 判例 1：待办 = brand） */
export const PENDING_TONE: SectionTone = {
  bar: 'bg-[var(--brand-primary)]',
  headerBg: 'bg-[var(--brand-tint)]',
  iconBox: 'bg-[var(--brand-tint)] text-[var(--brand-primary)]',
  chipActive: CHIP_ACTIVE,
  chipHoverBorder: CHIP_HOVER_BORDER,
  chipHoverText: CHIP_HOVER_TEXT,
}

export interface DeviationSectionMeta {
  key: DeviationSectionKey
  label: string
  subtitle: string
  icon: SectionIcon
  /** 待办时标题右侧的短标签；只读板块留空 */
  pendingLabel: string
  /** 是否出现在分区导航条（右栏审核流程只作为跳转目标，不参与滚动高亮） */
  inNav: boolean
}

const SECTION_LIST: DeviationSectionMeta[] = [
  {
    key: 'basic-info',
    label: '基本信息',
    // 字段标签已自解释，复述字段名属 L0 噪音（DESIGN.md §5.4.1）
    subtitle: '',
    icon: ProfileOutlined,
    pendingLabel: '待补全',
    inNav: true,
  },
  {
    key: 'ai-analysis',
    label: 'AI 智能分析',
    subtitle: '建议需人工核对后保存',
    icon: RobotOutlined,
    pendingLabel: '待分析',
    inNav: true,
  },
  {
    key: 'investigation',
    label: '调查记录',
    subtitle: '提交后进入部门负责人审核',
    icon: FileSearchOutlined,
    pendingLabel: '待补充',
    inNav: true,
  },
  {
    key: 'cross-dept-review',
    label: '跨部门会签',
    subtitle: '每行：部门调查 → 负责人审核',
    icon: TeamOutlined,
    pendingLabel: '待会签',
    inNav: true,
  },
  {
    key: 'review',
    label: '审核流转',
    subtitle: '',
    icon: AuditOutlined,
    pendingLabel: '待审核',
    inNav: true,
  },
  {
    key: 'final-code',
    label: '最终编号与归档',
    subtitle: '系统自动确认编号后流程终结',
    icon: NumberOutlined,
    pendingLabel: '',
    inNav: true,
  },
  {
    key: 'review-timeline',
    label: '审核记录',
    subtitle: '',
    icon: HistoryOutlined,
    pendingLabel: '',
    inNav: true,
  },
  {
    key: 'flow',
    label: '审核流程',
    subtitle: '',
    icon: BranchesOutlined,
    pendingLabel: '',
    inNav: true,
  },
]

export const DEVIATION_SECTIONS: readonly DeviationSectionMeta[] = SECTION_LIST

export const SECTION_BY_KEY: Record<DeviationSectionKey, DeviationSectionMeta> = SECTION_LIST.reduce(
  (acc, item) => {
    acc[item.key] = item
    return acc
  },
  {} as Record<DeviationSectionKey, DeviationSectionMeta>,
)

/** 参与滚动高亮的板块（右栏审核流程与左栏板块位置重叠，不参与计算） */
export const SCROLLSPY_SECTION_KEYS: readonly string[] = SECTION_LIST.filter(
  (item) => item.inNav && item.key !== 'flow',
).map((item) => item.key)

/**
 * 板块可见性与各卡片内部的 `return null` 条件同源：
 * 导航条与卡片都调用这里，保证「导航里点得到就一定渲染得出来」。
 */
export function isSectionVisible(key: DeviationSectionKey, ledger: DeviationLedgerDetail): boolean {
  const actions = ledger.allowed_actions ?? []
  switch (key) {
    case 'cross-dept-review': {
      const rows = ledger.cross_dept_reviewers ?? []
      const isCrossStep = ledger.current_step === 'cross_dept_head_review'
      return rows.length > 0 && (isCrossStep || rows.some((row) => row.review_state === 'approved'))
    }
    case 'review':
      return (
        actions.includes('approve') ||
        actions.includes('reject') ||
        actions.includes('resubmit') ||
        actions.includes('countersign')
      )
    case 'final-code':
      // 系统自动确认后展示留痕；历史待确认单据仍按 final_code 动作可见
      return Boolean(ledger.final_code) || ledger.status === 'closed' || actions.includes('final_code')
    default:
      return true
  }
}

/**
 * 当前登录人是否需要在某个板块动手（决定标题区是否切主色 + 待办标签）。
 *
 * 全部取后端下发的 per-user 字段，与各卡片内按钮的显隐条件保持同源：
 * - 基本信息：与「保存」按钮同源（可编辑基础信息，或仅可增删改跨部门行）
 * - AI 分析 / 调查记录：allowed_actions + can_edit_investigation
 * - 跨部门会签：逐行的 can_approve（审核）/ can_investigate（本部门调查）
 * - 审核流转：approve / reject / resubmit（退回后）
 * - 最终编号：系统自动确认，只读留痕
 * - 审核记录 / 审核流程：只读区，恒为 false
 *
 * 注意：不使用 can_operate —— 它在调查环节同样为 true，会误亮「审核流转」。
 */
export function isSectionActionable(key: DeviationSectionKey, ledger: DeviationLedgerDetail): boolean {
  // 已关闭 / 已取消 = 归档只读：不再提示任何待办。
  // 后端在 closed 单上仍可能返回 can_edit_investigation=true（历史数据沿用处理人标记），
  // 若不加这道闸，「调查记录」会在归档单上误亮「待补充」。
  if (ledger.status === 'closed' || ledger.status === 'cancelled') return false

  const actions = ledger.allowed_actions ?? []
  switch (key) {
    case 'basic-info':
      return ledger.editable || ledger.can_edit_cross_dept
    case 'ai-analysis':
      return actions.includes('analyze')
    case 'investigation':
      return actions.includes('investigate') || ledger.can_edit_investigation === true
    case 'cross-dept-review':
      return (ledger.cross_dept_reviewers ?? []).some(
        (row) => row.can_approve || row.can_investigate || row.can_add_sign,
      )
    case 'review':
      return (
        actions.includes('approve') ||
        actions.includes('reject') ||
        actions.includes('resubmit') ||
        actions.includes('add_sign') ||
        actions.includes('countersign')
      )
    case 'final-code':
      // 系统自动确认，不产生人工待办
      return false
    default:
      return false
  }
}

/** 当前单据下真正会渲染的板块（按页面顺序） */
export function visibleSections(ledger: DeviationLedgerDetail): DeviationSectionMeta[] {
  return SECTION_LIST.filter((item) => isSectionVisible(item.key, ledger))
}

/** 当前登录人待办的板块（供导航条小圆点等使用） */
export function actionableSectionKeys(ledger: DeviationLedgerDetail): DeviationSectionKey[] {
  return SECTION_LIST.filter((item) => isSectionVisible(item.key, ledger) && isSectionActionable(item.key, ledger)).map(
    (item) => item.key,
  )
}