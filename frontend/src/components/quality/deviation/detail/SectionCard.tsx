'use client'

import type { ReactNode } from 'react'
import { SectionCard as UiSectionCard } from '@/components/ui'
import type { DeviationLedgerDetail } from '@/types/quality'
import {
  isSectionActionable,
  PENDING_TONE,
  SECTION_BY_KEY,
  SECTION_TONE,
  type DeviationSectionKey,
} from './detailSections'

interface SectionCardProps {
  /** 分区 key，同时作为滚动锚点 id，并决定标题、图标与色调 */
  section: DeviationSectionKey
  /**
   * 传入单据详情后，按后端下发的 per-user 权限自动判定「是否待我处理」：
   * 待办 → 主色 + 待办标签；否则 → 中性灰。不传则恒为中性。
   */
  ledger?: DeviationLedgerDetail
  /** 标题右侧的状态标签（如「2/3 行已通过」） */
  badge?: ReactNode
  /** 标题区右侧操作按钮 */
  extra?: ReactNode
  children: ReactNode
  className?: string
}

/**
 * 偏差详情页板块容器：布局与标题区由 `components/ui/SectionCard` 统一实现，
 * 这里只负责把「分区注册表」（标题/副标题/图标/色调）翻译成通用组件的属性。
 */
export function SectionCard({ section, ledger, badge, extra, children, className }: SectionCardProps) {
  const meta = SECTION_BY_KEY[section]
  const Icon = meta.icon
  const pending = ledger ? isSectionActionable(section, ledger) : false
  const tone = pending ? PENDING_TONE : SECTION_TONE
  const showPendingLabel = pending && Boolean(meta.pendingLabel)

  return (
    <UiSectionCard
      id={meta.key}
      title={meta.label}
      subtitle={meta.subtitle}
      icon={<Icon />}
      tone={{ bar: tone.bar, headerBg: tone.headerBg, iconBox: tone.iconBox }}
      scrollMargin
      className={className}
      badge={
        <>
          {showPendingLabel ? (
            <span className="inline-flex items-center rounded-full border border-[var(--brand-primary)] bg-[var(--brand-tint)] px-1.5 text-[length:var(--fs-body)] font-medium leading-4 text-[var(--brand-active)]">
              {meta.pendingLabel}
            </span>
          ) : null}
          {badge}
        </>
      }
      extra={extra}
    >
      {children}
    </UiSectionCard>
  )
}