'use client'

import { useState } from 'react'
import { Button, Typography } from 'antd'
import { SectionCard, StatusBadge } from '@/components/ui'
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

  const levelTone = (level: string): 'error' | 'warning' => (level === 'warn' ? 'warning' : 'error')
  const levelLabel = (level: string) => {
    if (level === 'block') return '拦截'
    if (level === 'red') return '标红'
    return '提示'
  }

  return (
    <SectionCard noPadding>
      <Button
        type="text"
        block
        onClick={() => setOpen((prev) => !prev)}
        className="flex h-auto items-center justify-start gap-3 px-4 py-2 text-left"
      >
        {loading ? (
          <Typography.Text type="secondary">校验中…</Typography.Text>
        ) : (
          <>
            <StatusBadge tone="error">{reds.length} 项标红</StatusBadge>
            <StatusBadge tone="warning">{warns.length} 项提示</StatusBadge>
            {blocks.length > 0 && <StatusBadge tone="error">{blocks.length} 项拦截</StatusBadge>}
            <Typography.Text type="secondary" ellipsis className="min-w-0 flex-1">
              {issues.length === 0 ? '校验全部通过（一致性校验只提示不拦截）' : issues[0].message}
            </Typography.Text>
          </>
        )}
        <Typography.Text type="secondary" className="ml-auto text-[length:var(--fs-caption)]">
          {open ? '收起' : '展开'}
        </Typography.Text>
      </Button>
      {open && issues.length > 0 && (
        <ul className="m-0 list-none border-t border-[var(--color-hairline)] px-4 py-2">
          {issues.map((issue, index) => (
            <li
              key={`${issue.code}-${issue.summary_id ?? ''}-${issue.line_id ?? ''}-${index}`}
              className="flex items-center gap-2 py-1"
            >
              <StatusBadge tone={levelTone(issue.level)}>{levelLabel(issue.level)}</StatusBadge>
              {issue.standard && (
                <Typography.Text type="secondary" ellipsis className="w-[110px] shrink-0">
                  {issue.standard}
                </Typography.Text>
              )}
              <span className="flex-1">{issue.message}</span>
              {issue.requires_note && (
                <Typography.Text type="secondary" className="text-[length:var(--fs-caption)]">
                  需填差异说明
                </Typography.Text>
              )}
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  )
}
