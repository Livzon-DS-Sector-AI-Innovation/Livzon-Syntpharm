'use client'

/**
 * 生产计划矩阵（A 方案：Excel 宽表）。
 *
 * - 行 = 车间 + 工序，列 = 逐日；格内只填整数批数，产量/合计/校验全部来自服务端。
 * - 拖动框选多格后批量改批数；双击格子单格编辑。
 * - 已批准（is_locked）后任何改动都会生成变更单并留痕，审批通过后才写回。
 */

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { Alert, Button, Segmented, Space } from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import { PageContainer, PageHeader, StatusBadge } from '@/components/ui'
import { useAppError } from '@/components/common/AppErrorProvider'
import { usePermission } from '@/hooks/usePermission'
import { useListRefresh } from '@/hooks/useListRefresh'
import { formatError } from '@/lib/errors'
import { queryKeys } from '@/lib/query/keys'
import { PERM } from '@/lib/permissions/codes'
import { PLAN_STATUS, productionStatusMeta } from '@/lib/production/status-map'
import { formatPeriod, formatYearMonth } from '@/lib/production/plan-format'
import {
  fetchPlanHead,
  fetchPlanMatrix,
  fetchPlanValidation,
} from '@/lib/api/client/production'
import {
  approveProductionPlan,
  createPlanChange,
  deletePlanLine,
  reviewProductionPlan,
  submitProductionPlan,
  upsertPlanCells,
} from '@/actions/production'
import type { components } from '@/types/generated/schema'
import { PlanMatrixTable } from './PlanMatrixTable'
import { PlanLineModal } from './PlanLineModal'
import { PlanEventModal } from './PlanEventModal'
import { PlanValidationPanel } from './PlanValidationPanel'
import { PlanChangeReasonModal, PlanChangesDrawer } from './PlanChangeModals'

type PlanSchemas = components['schemas']
type MatrixLine = PlanSchemas['PlanMatrixLine']

const EDITABLE_STATUSES = new Set(['draft', 'submitted', 'reviewed'])
const CHANGEABLE_STATUSES = new Set(['approved', 'executing'])

function eachDay(start: string, end: string): string[] {
  const days: string[] = []
  const cursor = new Date(`${start}T00:00:00Z`)
  const last = new Date(`${end}T00:00:00Z`)
  while (cursor <= last) {
    days.push(cursor.toISOString().slice(0, 10))
    cursor.setUTCDate(cursor.getUTCDate() + 1)
  }
  return days
}

export function PlanMatrixClient({ planId }: { planId: string }) {
  const { message, modal } = useAppError()
  const invalidateKeys = useListRefresh()
  const { can } = usePermission()

  const [view, setView] = useState<'natural_month' | 'rolling_window'>('natural_month')
  const [draft, setDraft] = useState<Record<string, number | null>>({})
  const [saving, setSaving] = useState(false)
  const [lineModal, setLineModal] = useState<{ open: boolean; line: MatrixLine | null }>({ open: false, line: null })
  const [eventModal, setEventModal] = useState<{
    open: boolean
    lineId: string | null
    lineLabel: string
    event: PlanSchemas['PlanEventResponse'] | null
  }>({ open: false, lineId: null, lineLabel: '', event: null })
  const [changeReasonOpen, setChangeReasonOpen] = useState(false)
  const [changesOpen, setChangesOpen] = useState(false)

  const { data: head } = useQuery({
    queryKey: queryKeys.planHead(planId),
    queryFn: () => fetchPlanHead(planId),
  })
  const {
    data: matrix,
    isLoading,
    refetch: refetchMatrix,
  } = useQuery({
    queryKey: queryKeys.planMatrix(planId, view),
    queryFn: () => fetchPlanMatrix(planId, view),
  })
  const { data: validation, isFetching: validationLoading } = useQuery({
    queryKey: queryKeys.planValidation(planId),
    queryFn: () => fetchPlanValidation(planId),
  })

  const status = head?.status ?? matrix?.status ?? 'draft'
  const isLocked = head?.is_locked ?? matrix?.is_locked ?? false
  const periodMonth = head?.plan_month ?? matrix?.period.start.slice(0, 7) ?? ''
  const days = useMemo(() => {
    if (!matrix?.period) return []
    return eachDay(matrix.period.start, matrix.period.end)
  }, [matrix])

  const normalEditable = !isLocked && EDITABLE_STATUSES.has(status)
  const changeMode = isLocked && CHANGEABLE_STATUSES.has(status)
  const tableEditable = normalEditable || changeMode
  const dirtyCount = Object.keys(draft).length

  const refreshAll = async () => {
    await invalidateKeys([
      queryKeys.planHead(planId),
      queryKeys.planMatrix(planId, view),
      queryKeys.planValidation(planId),
    ])
  }

  const handleSave = async () => {
    if (dirtyCount === 0) return
    if (changeMode) {
      setChangeReasonOpen(true)
      return
    }
    setSaving(true)
    try {
      const grouped: Record<string, { plan_date: string; batch_count: number | null }[]> = {}
      Object.entries(draft).forEach(([key, value]) => {
        const [lineId, date] = key.split('|')
        grouped[lineId] = grouped[lineId] ?? []
        grouped[lineId].push({ plan_date: date, batch_count: value })
      })
      for (const [lineId, cells] of Object.entries(grouped)) {
        const response = await upsertPlanCells(lineId, { cells })
        if (response.code !== 200) {
          message.error(response.message || '保存失败')
          return
        }
      }
      setDraft({})
      await refreshAll()
      message.success('已保存')
    } catch (error) {
      message.error('保存失败')
      throw error
    } finally {
      setSaving(false)
    }
  }

  const handleSubmitChanges = async (reason: string, affectedBatches: string) => {
    setSaving(true)
    try {
      let failed = false
      for (const [key, value] of Object.entries(draft)) {
        const [lineId, date] = key.split('|')
        const line = matrix?.lines.find((item) => item.line_id === lineId)
        const cell = line?.cells.find((item) => item.plan_date === date)
        const oldValue = cell?.batch_count ?? null
        const response = await createPlanChange({
          plan_id: planId,
          line_id: lineId,
          field: `cell.${date}.batch_count`,
          old_value: oldValue === null ? null : String(oldValue),
          new_value: value === null ? '' : String(value),
          reason,
          affected_batches: affectedBatches,
        })
        if (response.code !== 200) {
          message.error(response.message || '提交变更失败')
          failed = true
          break
        }
      }
      if (!failed) {
        setDraft({})
        setChangeReasonOpen(false)
        await invalidateKeys([queryKeys.planChanges(planId), queryKeys.planMatrix(planId, view)])
        message.success('变更申请已提交，审批通过后写回')
      }
    } finally {
      setSaving(false)
    }
  }

  const handleDeleteLine = (line: MatrixLine) => {
    modal.confirm({
      title: '确认删除计划行',
      content: `将删除「${line.workshop_name} · ${line.step_name}」整行（含批数、占产事件、委外登记），删除后可重新新增。`,
      okText: '删除',
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          const response = await deletePlanLine(line.line_id)
          if (response.code === 200) {
            setDraft((prev) =>
              Object.fromEntries(Object.entries(prev).filter(([key]) => !key.startsWith(`${line.line_id}|`))),
            )
            await refreshAll()
            message.success('已删除')
          } else {
            message.error(response.message || '删除失败')
          }
        } catch (error) {
          message.error(formatError(error, '删除失败'))
          throw error
        }
      },
    })
  }

  const handleTransition = (action: 'submit' | 'review' | 'approve') => {
    const labels = { submit: '提交', review: '审核', approve: '批准并锁定' }
    modal.confirm({
      title: `确认${labels[action]}？`,
      content: action === 'approve' ? '批准后计划将锁定，后续改动必须走变更单。' : '状态将进入下一环节。',
      onOk: async () => {
        const response =
          action === 'submit'
            ? await submitProductionPlan(planId)
            : action === 'review'
              ? await reviewProductionPlan(planId)
              : await approveProductionPlan(planId)
        if (response.code === 200) {
          message.success(`${labels[action]}成功`)
          setDraft({})
          await refreshAll()
        } else {
          message.error(response.message || `${labels[action]}失败`)
        }
      },
    })
  }

  const statusMeta = productionStatusMeta(PLAN_STATUS, status)

  return (
    <PageContainer variant="full">
      <PageHeader
        title={`生产计划 ${head?.plan_no ?? ''}`}
        subtitle={`${formatYearMonth(periodMonth)} · ${formatPeriod(matrix?.period.start, matrix?.period.end)}`}
        breadcrumbs={[
          { label: '生产管理' },
          { label: '生产计划', href: '/production/plan' },
          { label: head?.plan_no ?? '矩阵' },
        ]}
        actions={
          <Space size="small">
            <StatusBadge tone={statusMeta.tone}>{statusMeta.label}</StatusBadge>
            {isLocked && (
              <span className="rounded-[4px] border border-[var(--border-default)] px-1.5 py-0.5 text-[12px] text-[var(--text-tertiary)]">
                已锁定
              </span>
            )}
            <Link href="/production/plan" className="text-[13px] text-[var(--brand-primary)] hover:underline">
              返回列表
            </Link>
          </Space>
        }
      />

      {isLocked && changeMode && (
        <Alert
          type="warning"
          showIcon
          message="计划已批准锁定：任何改动都会生成变更单，审批通过后才写回。"
        />
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Segmented
          value={view}
          onChange={(value) => setView(value as 'natural_month' | 'rolling_window')}
          options={[
            { label: '自然月', value: 'natural_month' },
            { label: '滚动窗口', value: 'rolling_window' },
          ]}
        />
        <span className="text-[13px] text-[var(--text-secondary)]">
          {formatYearMonth(periodMonth)} · 版本 v{head?.version ?? 1}
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2 text-[13px]">
          <span className="text-[var(--text-secondary)]">合计</span>
          <span className="font-medium">{matrix?.total_batches ?? 0} 批</span>
          <span className="text-[var(--text-tertiary)]">/</span>
          <span className="font-medium">{Number(matrix?.total_output_kg ?? 0).toLocaleString()} KG</span>
          <Button size="small" onClick={() => window.open(`/api/v1/production/plans/${planId}/export?view=${view}`)}>
            导出
          </Button>
          <Button size="small" onClick={() => setChangesOpen(true)}>
            变更记录
          </Button>
          {normalEditable && can(PERM.planLinesCreate) && (
            <Button size="small" icon={<PlusOutlined />} onClick={() => setLineModal({ open: true, line: null })}>
              新增行
            </Button>
          )}
          {tableEditable && (
            <Button
              size="small"
              type="primary"
              loading={saving}
              disabled={dirtyCount === 0}
              onClick={handleSave}
            >
              保存{dirtyCount > 0 ? `（${dirtyCount}）` : ''}
            </Button>
          )}
          {status === 'draft' && can(PERM.plansSubmit) && (
            <Button size="small" onClick={() => handleTransition('submit')}>
              提交
            </Button>
          )}
          {status === 'submitted' && can(PERM.plansReview) && (
            <Button size="small" onClick={() => handleTransition('review')}>
              审核
            </Button>
          )}
          {status === 'reviewed' && can(PERM.plansApprove) && (
            <Button size="small" onClick={() => handleTransition('approve')}>
              批准
            </Button>
          )}
        </div>
      </div>

      {isLoading ? (
        <div className="py-16 text-center text-[13px] text-[var(--text-secondary)]">加载中…</div>
      ) : (
        <PlanMatrixTable
          lines={matrix?.lines ?? []}
          days={days}
          editable={tableEditable}
          draft={draft}
          onDraftChange={setDraft}
          onLineEdit={(line) => setLineModal({ open: true, line })}
          onLineDelete={normalEditable ? handleDeleteLine : undefined}
          onEventCreate={(line) =>
            setEventModal({
              open: true,
              lineId: line.line_id,
              lineLabel: `${line.workshop_name} · ${line.step_name}`,
              event: null,
            })
          }
          onEventEdit={(line, event) =>
            setEventModal({
              open: true,
              lineId: line.line_id,
              lineLabel: `${line.workshop_name} · ${line.step_name}`,
              event,
            })
          }
        />
      )}

      <PlanValidationPanel validation={validation} loading={validationLoading} />

      <PlanLineModal
        key={`${lineModal.open}-${lineModal.line?.line_id ?? 'new'}`}
        open={lineModal.open}
        planId={planId}
        line={lineModal.line}
        editable={tableEditable}
        onCancel={() => setLineModal({ open: false, line: null })}
        onSaved={async () => {
          setLineModal({ open: false, line: null })
          await refreshAll()
          message.success('已保存')
        }}
      />

      <PlanEventModal
        open={eventModal.open}
        lineId={eventModal.lineId}
        lineLabel={eventModal.lineLabel}
        event={eventModal.event}
        editable={tableEditable}
        onCancel={() => setEventModal({ open: false, lineId: null, lineLabel: '', event: null })}
        onSaved={async () => {
          setEventModal({ open: false, lineId: null, lineLabel: '', event: null })
          await refreshAll()
          message.success('已保存')
        }}
      />

      <PlanChangeReasonModal
        open={changeReasonOpen}
        count={dirtyCount}
        loading={saving}
        onCancel={() => setChangeReasonOpen(false)}
        onSubmit={handleSubmitChanges}
      />

      <PlanChangesDrawer
        open={changesOpen}
        planId={planId}
        onClose={() => setChangesOpen(false)}
        onChanged={() => {
          void refetchMatrix()
          void refreshAll()
        }}
      />
    </PageContainer>
  )
}
