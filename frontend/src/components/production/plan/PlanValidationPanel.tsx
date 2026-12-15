'use client'

/** 校验面板：底部常驻条 + 展开列表（拦截项会阻止提交，提示项不阻止）。 */

import { useState } from 'react'
import type { components } from '@/types/generated/schema'

type PlanValidation = components['schemas']['PlanValidationResponse']

export interface PlanValidationPanelProps {
  validation: PlanValidation | undefined
  loading?: boolean
}

export function PlanValidationPanel({ validation, loading }: PlanValidationPanelProps) {
  const [open, setOpen] = useState(false)
  const issues = validation?.issues ?? []
  const blocks = issues.filter((issue) => issue.level === 'block')
  const warns = issues.filter((issue) => issue.level === 'warn')

  return (
    <div className="rounded-[8px] border border-[var(--border-default)] bg-[var(--surface-raised)]">
      <button type="button" onClick={() => setOpen((prev) => !prev)} className="flex w-full items-center gap-3 px-4 py-2 text-left">
        {loading ? (
          <span className="text-[13px] text-[var(--text-secondary)]">校验中…</span>
        ) : (
          <>
            <span
              className={`rounded-[4px] px-1.5 py-0.5 text-[12px] font-medium ${
                blocks.length > 0
                  ? 'bg-[var(--sem-danger-bg)] text-[var(--sem-danger)]'
                  : 'bg-[var(--surface-sunken)] text-[var(--text-secondary)]'
              }`}
            >
              {blocks.length} 项拦截
            </span>
            <span className="rounded-[4px] bg-[var(--sem-warning-bg)] px-1.5 py-0.5 text-[12px] font-medium text-[var(--sem-warning)]">
              {warns.length} 项提示
            </span>
            <span className="truncate text-[13px] text-[var(--text-secondary)]">
              {issues.length === 0 ? '校验全部通过' : issues[0].message}
            </span>
          </>
        )}
        <span className="ml-auto text-[12px] text-[var(--text-tertiary)]">{open ? '收起' : '展开'}</span>
      </button>
      {open && issues.length > 0 && (
        <ul className="border-t border-[var(--border-default)] px-4 py-2 text-[13px]">
          {issues.map((issue) => (
            <li key={`${issue.code}-${issue.line_id ?? ''}-${issue.plan_date ?? ''}-${issue.message}`} className="flex items-center gap-2 py-1">
              <span
                className={`w-[38px] shrink-0 rounded-[4px] px-1 text-center text-[11px] ${
                  issue.level === 'block'
                    ? 'bg-[var(--sem-danger-bg)] text-[var(--sem-danger)]'
                    : 'bg-[var(--sem-warning-bg)] text-[var(--sem-warning)]'
                }`}
              >
                {issue.level === 'block' ? '拦截' : '提示'}
              </span>
              {issue.plan_date && <span className="w-[84px] shrink-0 text-[var(--text-tertiary)]">{issue.plan_date}</span>}
              <span className="flex-1">{issue.message}</span>
              {issue.requires_note && (
                <span className="text-[11px] text-[var(--text-tertiary)]">需填差异说明</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
