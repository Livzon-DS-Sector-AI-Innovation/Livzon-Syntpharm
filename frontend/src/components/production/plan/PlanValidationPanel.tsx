'use client'

/**
 * 校验常驻条：位于矩阵上方，摘要一行 + 可展开分组列表（拦截项会阻止提交，提示项不阻止）。
 *
 * 每条问题带所属车间 / 工序与日期，点击可定位到矩阵对应格子或行（需填写差异说明的直接打开行编辑）。
 */

import { useMemo, useState } from 'react'
import { Button, Typography } from 'antd'
import { StatusBadge } from '@/components/ui'
import type { components } from '@/types/generated/schema'
import { formatLineLabel } from '@/lib/production/plan-format'

type PlanValidation = components['schemas']['PlanValidationResponse']
type PlanValidationIssue = components['schemas']['PlanValidationIssue']
type MatrixLine = components['schemas']['PlanMatrixLine']

export interface PlanValidationPanelProps {
  validation: PlanValidation | undefined
  loading?: boolean
  lines?: MatrixLine[]
  onLocate?: (issue: PlanValidationIssue) => void
}

function issueKey(issue: PlanValidationIssue): string {
  return `${issue.code}-${issue.line_id ?? ''}-${issue.plan_date ?? ''}-${issue.message}`
}

export function PlanValidationPanel({ validation, loading, lines, onLocate }: PlanValidationPanelProps) {
  const [open, setOpen] = useState(false)
  const issues = validation?.issues ?? []
  const blocks = issues.filter((issue) => issue.level === 'block')
  const warns = issues.filter((issue) => issue.level === 'warn')
  const lineById = useMemo(() => new Map((lines ?? []).map((line) => [line.line_id, line])), [lines])

  const renderGroup = (title: string, group: PlanValidationIssue[], tone: 'error' | 'warning') => {
    if (group.length === 0) return null
    return (
      <div className="border-t border-[var(--color-hairline)] px-4 py-2 first:border-t-0">
        <div className="mb-1 text-[length:var(--fs-body)] font-medium text-[var(--text-secondary)]">
          {title}（{group.length}）
        </div>
        <ul className="m-0 list-none p-0">
          {group.map((issue) => {
            const line = issue.line_id ? lineById.get(issue.line_id) : undefined
            const locatable = Boolean(onLocate && issue.line_id)
            const content = (
              <>
                <StatusBadge tone={tone}>{issue.level === 'block' ? '拦截' : '提示'}</StatusBadge>
                {line && (
                  <span className="shrink-0 text-[length:var(--fs-caption)] text-[var(--text-secondary)]">
                    {formatLineLabel(line)}
                  </span>
                )}
                {issue.plan_date && (
                  <Typography.Text type="secondary" className="shrink-0 font-mono text-[length:var(--fs-caption)]">
                    {issue.plan_date}
                  </Typography.Text>
                )}
                <span className="min-w-0 flex-1">{issue.message}</span>
                {issue.requires_note && (
                  <span className="shrink-0 text-[length:var(--fs-caption)] text-[var(--text-tertiary)]">
                    需填差异说明
                  </span>
                )}
                {locatable && (
                  <span className="shrink-0 text-[length:var(--fs-caption)] text-[var(--brand-primary)]">
                    {issue.requires_note ? '去填写' : '定位'}
                  </span>
                )}
              </>
            )
            return (
              <li key={issueKey(issue)}>
                {locatable ? (
                  <button
                    type="button"
                    className="flex w-full cursor-pointer items-center gap-2 rounded-[var(--radius-panel)] px-2 py-1.5 text-left hover:bg-[var(--bg-canvas)]"
                    onClick={() => onLocate?.(issue)}
                  >
                    {content}
                  </button>
                ) : (
                  <div className="flex items-center gap-2 px-2 py-1.5">{content}</div>
                )}
              </li>
            )
          })}
        </ul>
      </div>
    )
  }

  return (
    <div className="rounded-[var(--radius-panel)] border border-[var(--color-hairline)] bg-[var(--bg-surface)]">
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
            <StatusBadge tone={blocks.length > 0 ? 'error' : 'success'}>
              {blocks.length > 0 ? `${blocks.length} 项拦截` : '无拦截'}
            </StatusBadge>
            <StatusBadge tone={warns.length > 0 ? 'warning' : 'neutral'}>{warns.length} 项提示</StatusBadge>
            <Typography.Text type="secondary" ellipsis className="min-w-0 flex-1">
              {issues.length === 0 ? '校验全部通过' : issues[0].message}
            </Typography.Text>
          </>
        )}
        <Typography.Text type="secondary" className="ml-auto text-[length:var(--fs-caption)]">
          {open ? '收起' : '展开'}
        </Typography.Text>
      </Button>
      {open && issues.length > 0 && (
        <div className="border-t border-[var(--color-hairline)]">
          {renderGroup('拦截项', blocks, 'error')}
          {renderGroup('提示项', warns, 'warning')}
        </div>
      )}
    </div>
  )
}
