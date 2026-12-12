'use client'

import type { MouseEvent } from 'react'
import { Button, Space } from 'antd'
import type { DeviationLedgerDetail } from '@/types/quality'
import { StatusBadge } from '@/components/ui'
import { deviationLevelMeta, deviationStatusMeta } from '../status'
import { PeopleInline, PersonInline } from '../PersonInline'
import { scrollToSection } from './detailScroll'

interface DetailSummaryBarProps {
  ledger: DeviationLedgerDetail
  /** 是否有写操作正在执行 */
  busy?: boolean
}

/** 主操作锚点：按后端 allowed_actions 决定按钮，只负责滚动到对应卡片 */
const ACTION_ANCHORS: Record<string, { href: string; label: string; type: 'primary' | 'default' }> = {
  analyze: { href: '#ai-analysis', label: 'AI 智能分析', type: 'primary' },
  edit: { href: '#basic-info', label: '编辑基础信息', type: 'default' },
  investigate: { href: '#investigation', label: '提交调查报告', type: 'primary' },
  approve: { href: '#review', label: '审核处理', type: 'primary' },
  reject: { href: '#review', label: '审核处理', type: 'primary' },
  // 退回后重提与首次提交是同一个动作、同一个落点，统一文案后按 href+label 去重为单个按钮
  resubmit: { href: '#investigation', label: '提交调查报告', type: 'primary' },
}

export function DetailSummaryBar({ ledger, busy = false }: DetailSummaryBarProps) {
  // approve / reject 等动作指向同一张卡片、同一文案，按 href+label 去重后只渲染一个按钮，
  // 否则「审核处理」会重复出现两次（通过/退回都在审核卡片里操作）
  const actions = [
    ...new Map(
      [...new Set(ledger.allowed_actions ?? [])]
        .map((action) => ACTION_ANCHORS[action])
        .filter((item): item is NonNullable<typeof item> => Boolean(item))
        .map((item) => [`${item.href}|${item.label}`, item]),
    ).values(),
  ]

  // 摘要条不吸顶（2026-11 改造）：吸顶会遮挡卡片内容、移动端吃掉近三成视口；锚点偏移已相应缩小
  const crossDeptPending = (ledger.cross_dept_reviewers ?? []).some((row) => row.can_approve)

  // 保留 href 以支持中键/右键「新标签打开」，普通左键改为平滑滚动
  const handleAnchorClick = (event: MouseEvent<HTMLElement>, href: string) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    if (scrollToSection(href.replace('#', ''))) event.preventDefault()
  }
  return (
    <section className="flex flex-col gap-3 rounded-xl border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-[280px]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[length:var(--fs-title)] font-semibold text-[var(--color-ink)]">
              {ledger.display_code}
            </span>
            {ledger.final_code && ledger.final_code !== ledger.display_code && (
              <StatusBadge tone="info">最终编号 {ledger.final_code}</StatusBadge>
            )}
            <StatusBadge tone={deviationStatusMeta(ledger.status).tone}>
              {ledger.status_label || deviationStatusMeta(ledger.status).label}
            </StatusBadge>
            {ledger.is_overdue && <StatusBadge tone="error">超期 {ledger.overdue_days} 天</StatusBadge>}
            {ledger.deviation_level && (
              <StatusBadge tone={deviationLevelMeta(ledger.deviation_level).tone}>
                {ledger.level_label || deviationLevelMeta(ledger.deviation_level).label}
              </StatusBadge>
            )}
            {ledger.reason_category && (
              <StatusBadge tone="neutral" className="max-w-full truncate">
                原因分类：{ledger.reason_category}
              </StatusBadge>
            )}
          </div>
          <h1 className="mt-1 break-words text-[length:var(--fs-dialog)] font-semibold leading-7 text-[var(--color-ink)]">
            {ledger.title}
          </h1>
          <p className="mt-1 flex flex-wrap items-center gap-1 text-[length:var(--fs-body)] text-[var(--color-slate)]">
            <span>
              {ledger.department} · 发现日期 {ledger.discovery_date} · 上报人
            </span>
            <PersonInline person={ledger.reporter ?? { name: ledger.reporter_name }} avatarSize={20} />
          </p>
        </div>
        <Space wrap size={8} className="shrink-0">
          {(crossDeptPending ? [...actions, { href: '#cross-dept-review', label: '跨部门审批', type: 'primary' as const }] : actions).map(
            (action) => (
              <Button
                key={action.href + action.label}
                type={action.type}
                href={action.href}
                disabled={busy}
                onClick={(event) => handleAnchorClick(event, action.href)}
              >
                {action.label}
              </Button>
            ),
          )}
        </Space>
      </div>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-1 border-t border-[var(--color-hairline)] pt-2 text-[length:var(--fs-body)]">
        <span className="text-[var(--color-slate)]">
          当前环节：
          <span className="font-medium text-[var(--color-ink)]">{ledger.current_step_label || '-'}</span>
        </span>
        <span className="flex flex-wrap items-center gap-1 text-[var(--color-slate)]">
          当前处理人：
          {ledger.current_handlers?.length ? (
            <PeopleInline people={ledger.current_handlers} avatarSize={20} gapClassName="gap-x-2" />
          ) : (
            <span className="font-medium text-[var(--color-ink)]">{ledger.current_handler || '暂无（自动跳过）'}</span>
          )}
        </span>
        {ledger.returned_step_label && (
          <span className="text-[var(--color-error)]">最后退回至：{ledger.returned_step_label}</span>
        )}
        {!ledger.can_operate && (
          <span className="text-[var(--color-stone)]">当前登录人不是本环节处理人，仅可查看</span>
        )}
      </div>
    </section>
  )
}