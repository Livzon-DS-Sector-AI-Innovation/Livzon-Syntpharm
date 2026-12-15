'use client'

import { useState } from 'react'
import type { components } from '@/types/generated/schema'

type SalesValidation = components['schemas']['SalesValidationResponse']

export interface SalesValidationPanelProps {
  validation: SalesValidation | undefined
  loading?: boolean
}

export function SalesValidationPanel({ validation, loading }: SalesValidationPanelProps) {
  const [open, setOpen] = useState(false)
  const issues = validation?.issues ?? []
  const blocks = issues.filter((issue) => issue.level === 'block')
  const reds = issues.filter((issue) => issue.level === 'red')
  const warns = issues.filter((issue) => issue.level === 'warn')

  const levelBadge = (level: string) => {
    if (level === 'block') return { label: '拦截', cls: 'bg-[var(--sem-danger-bg)] text-[var(--sem-danger)]' }
    if (level === 'red') return { label: '标红', cls: 'bg-[var(--sem-danger-bg)] text-[var(--sem-danger)]' }
    return { label: '提示', cls: 'bg-[var(--sem-warning-bg)] text-[var(--sem-warning)]' }
  }

  return (
    <div className="rounded-[8px] border border-[var(--border-default)] bg-[var(--surface-raised)]">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full items-center gap-3 px-4 py-2 text-left"
      >
        {loading ? (
          <span className="text-[13px] text-[var(--text-secondary)]">校验中…</span>
        ) : (
          <>
            <span className="rounded-[4px] bg-[var(--sem-danger-bg)] px-1.5 py-0.5 text-[12px] font-medium text-[var(--sem-danger)]">
              {reds.length} 项标红
            </span>
            <span className="rounded-[4px] bg-[var(--sem-warning-bg)] px-1.5 py-0.5 text-[12px] font-medium text-[var(--sem-warning)]">
              {warns.length} 项提示
            </span>
            {blocks.length > 0 && (
              <span className="rounded-[4px] bg-[var(--sem-danger-bg)] px-1.5 py-0.5 text-[12px] font-medium text-[var(--sem-danger)]">
                {blocks.length} 项拦截
              </span>
            )}
            <span className="truncate text-[13px] text-[var(--text-secondary)]">
              {issues.length === 0 ? '校验全部通过（一致性校验只提示不拦截）' : issues[0].message}
            </span>
          </>
        )}
        <span className="ml-auto text-[12px] text-[var(--text-tertiary)]">{open ? '收起' : '展开'}</span>
      </button>
      {open && issues.length > 0 && (
        <ul className="border-t border-[var(--border-default)] px-4 py-2 text-[13px]">
          {issues.map((issue, index) => {
            const badge = levelBadge(issue.level)
            return (
              <li
                key={`${issue.code}-${issue.summary_id ?? ''}-${issue.line_id ?? ''}-${index}`}
                className="flex items-center gap-2 py-1"
              >
                <span className={`w-[38px] shrink-0 rounded-[4px] px-1 text-center text-[11px] ${badge.cls}`}>
                  {badge.label}
                </span>
                {issue.standard && (
                  <span className="w-[110px] shrink-0 truncate text-[var(--text-tertiary)]">
                    {issue.standard}
                  </span>
                )}
                <span className="flex-1">{issue.message}</span>
                {issue.requires_note && (
                  <span className="text-[11px] text-[var(--text-tertiary)]">需填差异说明</span>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
