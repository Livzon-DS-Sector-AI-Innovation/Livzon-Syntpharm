'use client'

/**
 * 生产计划矩阵（A 方案：Excel 宽表）。
 *
 * - 行 = 车间 + 工序，列 = 逐日；格内只填整数批数，产量/合计/校验全部来自服务端。
 * - 拖动框选多格后批量改批数或批量填占产事件；双击日期格弹窗编辑（填批数/填事件）；方向键移动、复制粘贴、撤销重做。
 * - 未保存改动集中由草稿历史持有，离开页面、切换视图与流程推进前给出保护提醒。
 * - 已批准（is_locked）后任何改动都会生成变更单并留痕，审批通过后才写回。
 */

import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Alert, Button, Segmented, Space } from 'antd'
import {
  DownloadOutlined,
  HistoryOutlined,
  PlusOutlined,
  RedoOutlined,
  UndoOutlined,
} from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import { PageContainer, PageHeader, StatusBadge, DraftBanner } from '@/components/ui'
import { useAppError } from '@/components/common/AppErrorProvider'
import { usePermission } from '@/hooks/usePermission'
import { useListRefresh } from '@/hooks/useListRefresh'
import { formatError } from '@/lib/errors'
import { queryKeys } from '@/lib/query/keys'
import { PERM } from '@/lib/permissions/codes'
import { PLAN_STATUS, productionStatusMeta } from '@/lib/production/status-map'
import { formatLineLabel, formatPeriodZh, formatYearMonth } from '@/lib/production/plan-format'
import {
  cellKey,
  createDraftHistory,
  locateTargetForIssue,
  parseCellKey,
  pushDraftHistory,
  redoDraftHistory,
  undoDraftHistory,
  PLAN_NEXT_ACTIONS,
  type DraftHistoryState,
  type DraftMap,
  type PlanLocateTarget,
  type PlanMatrixChangeDetail,
  type PlanNextAction,
} from '@/lib/production/plan-matrix'
import {
  fetchPlanHead,
  fetchPlanMatrix,
  fetchPlanValidation,
} from '@/lib/api/client/production'
import {
  approveProductionPlan,
  createPlanChange,
  createPlanEvent,
  deletePlanLine,
  reviewProductionPlan,
  submitProductionPlan,
  updatePlan,
  upsertPlanCells,
} from '@/actions/production'
import type { components } from '@/types/generated/schema'
import { PlanMatrixTable, computeMatrixTotals, type PlanBulkEventPayload } from './PlanMatrixTable'
import { PlanLineModal } from './PlanLineModal'
import { PlanEventModal } from './PlanEventModal'
import { PlanCellEditModal } from './PlanCellEditModal'
import { PlanInfoPanel } from './PlanInfoPanel'
import { PlanStatusFlow } from './PlanStatusFlow'
import { PlanValidationPanel } from './PlanValidationPanel'
import { PlanChangeReasonModal, PlanChangesDrawer } from './PlanChangeModals'

type PlanSchemas = components['schemas']
type MatrixLine = PlanSchemas['PlanMatrixLine']
type PlanValidationIssue = PlanSchemas['PlanValidationIssue']

const EDITABLE_STATUSES = new Set(['draft', 'submitted', 'reviewed'])
const CHANGEABLE_STATUSES = new Set(['approved', 'executing'])
const HEAD_LOCKED_STATUSES = new Set(['approved', 'executing', 'completed', 'superseded', 'cancelled'])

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
  const router = useRouter()
  const { message, modal } = useAppError()
  const invalidateKeys = useListRefresh()
  const { can } = usePermission()

  const [view, setView] = useState<'natural_month' | 'rolling_window'>('rolling_window')
  const [history, setHistory] = useState<DraftHistoryState>(() => createDraftHistory())
  const [saving, setSaving] = useState(false)
  const [transitioning, setTransitioning] = useState(false)
  const [editingHead, setEditingHead] = useState(false)
  const [editSaving, setEditSaving] = useState(false)
  const [locateTarget, setLocateTarget] = useState<PlanLocateTarget | null>(null)
  const locateNonceRef = useRef(0)
  const [lineModal, setLineModal] = useState<{ open: boolean; line: MatrixLine | null }>({ open: false, line: null })
  const [eventModal, setEventModal] = useState<{
    open: boolean
    lineId: string | null
    lineLabel: string
    event: PlanSchemas['PlanEventResponse'] | null
  }>({ open: false, lineId: null, lineLabel: '', event: null })
  const [cellModal, setCellModal] = useState<{
    open: boolean
    lineId: string | null
    lineLabel: string
    date: string | null
    batchCount: number | null
  }>({ open: false, lineId: null, lineLabel: '', date: null, batchCount: null })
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

  const draft = history.draft
  const status = head?.status ?? matrix?.status ?? 'draft'
  const isLocked = head?.is_locked ?? matrix?.is_locked ?? false
  const periodMonth = head?.plan_month ?? matrix?.period.start.slice(0, 7) ?? ''
  const days = useMemo(() => {
    if (!matrix?.period) return []
    return eachDay(matrix.period.start, matrix.period.end)
  }, [matrix])

  const normalEditable = !isLocked && EDITABLE_STATUSES.has(status)
  const changeMode = isLocked && CHANGEABLE_STATUSES.has(status)
  const tableEditable = (normalEditable || changeMode) && !saving
  const dirtyCount = Object.keys(draft).length
  const canUndo = history.past.length > 0
  const canRedo = history.future.length > 0
  const effectiveTotals = useMemo(
    () => computeMatrixTotals(matrix?.lines ?? [], draft),
    [matrix?.lines, draft],
  )

  const pendingChanges = useMemo<PlanMatrixChangeDetail[]>(() => {
    const lineMap = new Map((matrix?.lines ?? []).map((line) => [line.line_id, line]))
    const list: PlanMatrixChangeDetail[] = []
    Object.entries(draft).forEach(([key, value]) => {
      const parsed = parseCellKey(key)
      if (!parsed) return
      const line = lineMap.get(parsed.lineId)
      if (!line) return
      const cell = line.cells.find((item) => item.plan_date === parsed.date)
      list.push({
        key,
        lineLabel: formatLineLabel(line),
        date: parsed.date,
        oldValue: cell?.batch_count ?? null,
        newValue: value,
      })
    })
    list.sort((a, b) => a.date.localeCompare(b.date) || a.lineLabel.localeCompare(b.lineLabel))
    return list
  }, [draft, matrix?.lines])

  const blockIssues = (validation?.issues ?? []).filter((issue) => issue.level === 'block')

  useEffect(() => {
    if (dirtyCount === 0) return
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [dirtyCount])

  const refreshAll = async () => {
    await invalidateKeys([
      queryKeys.planHead(planId),
      queryKeys.planMatrix(planId, view),
      queryKeys.planValidation(planId),
    ])
  }

  const handleDraftChange = (next: DraftMap) => {
    if (saving) return
    setHistory((prev) => pushDraftHistory(prev, next))
  }

  const handleUndo = () => {
    if (saving) return
    setHistory((prev) => undoDraftHistory(prev))
  }

  const handleRedo = () => {
    if (saving) return
    setHistory((prev) => redoDraftHistory(prev))
  }

  /** 按行提交草稿；失败时保留未提交部分的草稿，返回是否全部成功 */
  const submitDraftCells = async (sourceDraft: DraftMap = draft): Promise<boolean> => {
    if (Object.keys(sourceDraft).length === 0) return true
    const grouped: Record<string, { plan_date: string; batch_count: number | null }[]> = {}
    Object.entries(sourceDraft).forEach(([key, value]) => {
      const parsed = parseCellKey(key)
      if (!parsed) return
      grouped[parsed.lineId] = grouped[parsed.lineId] ?? []
      grouped[parsed.lineId].push({ plan_date: parsed.date, batch_count: value })
    })
    const remaining: DraftMap = { ...sourceDraft }
    for (const [lineId, cells] of Object.entries(grouped)) {
      const response = await upsertPlanCells(lineId, { cells })
      if (response.code !== 200) {
        message.error(response.message || '保存失败')
        setHistory(createDraftHistory(remaining))
        await refreshAll()
        return false
      }
      Object.keys(remaining).forEach((key) => {
        if (key.startsWith(`${lineId}|`)) delete remaining[key]
      })
    }
    setHistory(createDraftHistory())
    await refreshAll()
    return true
  }

  const handleAutoSave = async (next: DraftMap) => {
    if (changeMode || saving) return
    if (Object.keys(next).length === 0) return
    setSaving(true)
    try {
      const ok = await submitDraftCells(next)
      if (ok) message.success('已保存')
    } catch (error) {
      message.error(formatError(error, '保存失败'))
    } finally {
      setSaving(false)
    }
  }

  const handleSave = async () => {
    if (dirtyCount === 0 || saving) return
    if (changeMode) {
      setChangeReasonOpen(true)
      return
    }
    setSaving(true)
    try {
      const ok = await submitDraftCells()
      if (ok) message.success('已保存')
    } catch (error) {
      message.error(formatError(error, '保存失败'))
    } finally {
      setSaving(false)
    }
  }

  const handleDiscardDraft = () => {
    if (dirtyCount === 0) return
    modal.confirm({
      title: '放弃未保存改动？',
      content: `${dirtyCount} 处批数改动将被清除。`,
      okText: '放弃改动',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: () => {
        setHistory(createDraftHistory())
        message.info('已放弃未保存改动')
      },
    })
  }

  const handleViewChange = (value: 'natural_month' | 'rolling_window') => {
    if (value === view) return
    if (dirtyCount === 0) {
      setView(value)
      return
    }
    modal.confirm({
      title: '切换统计视图',
      content: `当前有 ${dirtyCount} 处未保存改动，可先保存再切换；如需放弃改动请先取消并点击「放弃改动」。`,
      okText: '保存并切换',
      cancelText: '取消',
      onOk: async () => {
        setSaving(true)
        try {
          const ok = await submitDraftCells()
          if (!ok) return false
          message.success('已保存')
          setView(value)
          return true
        } catch (error) {
          message.error(formatError(error, '保存失败'))
          return false
        } finally {
          setSaving(false)
        }
      },
    })
  }

  const handleSubmitChanges = async (reason: string, affectedBatches: string) => {
    if (pendingChanges.length === 0) return
    setSaving(true)
    try {
      let failed = false
      for (const change of pendingChanges) {
        const parsed = parseCellKey(change.key)
        if (!parsed) continue
        const response = await createPlanChange({
          plan_id: planId,
          line_id: parsed.lineId,
          field: `cell.${parsed.date}.batch_count`,
          old_value: change.oldValue === null ? null : String(change.oldValue),
          new_value: change.newValue === null ? '' : String(change.newValue),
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
        setHistory(createDraftHistory())
        setChangeReasonOpen(false)
        await invalidateKeys([queryKeys.planChanges(planId), queryKeys.planMatrix(planId, view)])
        message.success('变更申请已提交，审批通过后写回')
      }
    } catch (error) {
      message.error(formatError(error, '提交变更失败'))
    } finally {
      setSaving(false)
    }
  }

  const closeCellModal = () =>
    setCellModal({ open: false, lineId: null, lineLabel: '', date: null, batchCount: null })

  const handleCellBatchSave = async (lineId: string, date: string, value: number | null) => {
    const key = cellKey(lineId, date)
    if (changeMode) {
      // 已锁定计划：改动只能走变更单，先写入草稿待提交
      const next = { ...draft }
      const line = (matrix?.lines ?? []).find((item) => item.line_id === lineId)
      const baseline = line?.cells.find((cell) => cell.plan_date === date)?.batch_count ?? null
      if (value === baseline) delete next[key]
      else next[key] = value
      handleDraftChange(next)
      closeCellModal()
      message.info('计划已锁定，改动已写入草稿，请点击「提交变更」')
      return
    }
    setSaving(true)
    try {
      const response = await upsertPlanCells(lineId, { cells: [{ plan_date: date, batch_count: value }] })
      if (response.code !== 200) {
        message.error(response.message || '保存失败')
        return
      }
      if (key in draft) {
        const next = { ...draft }
        delete next[key]
        setHistory((prev) => pushDraftHistory(prev, next))
      }
      closeCellModal()
      await refreshAll()
      message.success('已保存')
    } catch (error) {
      message.error(formatError(error, '保存失败'))
    } finally {
      setSaving(false)
    }
  }

  const handleCellEventSaved = async (lineId: string, startDate: string, endDate: string) => {
    const nextDraft: DraftMap = {}
    Object.entries(draft).forEach(([key, value]) => {
      if (key.startsWith(`${lineId}|`)) {
        const cellDate = key.slice(lineId.length + 1)
        if (startDate <= cellDate && cellDate <= endDate) return
      }
      nextDraft[key] = value
    })
    if (Object.keys(nextDraft).length !== Object.keys(draft).length) {
      setHistory((prev) => pushDraftHistory(prev, nextDraft))
    }
    closeCellModal()
    await refreshAll()
    message.success('已保存')
  }

  const handleBulkEventsCreate = async (items: PlanBulkEventPayload[]): Promise<boolean> => {
    let created = 0
    try {
      for (const item of items) {
        const response = await createPlanEvent(item.line.line_id, {
          event_type: item.eventType,
          start_date: item.startDate,
          end_date: item.endDate,
          note: null,
        })
        if (response.code !== 200) {
          message.error(response.message || '创建占产事件失败')
          break
        }
        created += 1
      }
    } catch (error) {
      message.error(formatError(error, '创建占产事件失败'))
    }
    if (created > 0) {
      await refreshAll()
      message.success(`已创建 ${created} 个占产事件`)
    }
    return created === items.length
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
            setHistory((prev) =>
              createDraftHistory(
                Object.fromEntries(
                  Object.entries(prev.draft).filter(([key]) => !key.startsWith(`${line.line_id}|`)),
                ),
              ),
            )
            await refreshAll()
            message.success('已删除')
          } else {
            message.error(response.message || '删除失败')
          }
        } catch (error) {
          message.error(formatError(error, '删除失败'))
        }
      },
    })
  }

  const handleLocateIssue = (issue: PlanValidationIssue) => {
    locateNonceRef.current += 1
    const target = locateTargetForIssue(issue, locateNonceRef.current)
    if (!target) return
    setLocateTarget(target)
    if ((issue.requires_note || !issue.plan_date) && issue.line_id) {
      const line = (matrix?.lines ?? []).find((item) => item.line_id === issue.line_id)
      if (line) setLineModal({ open: true, line })
    }
  }

  const locateFirstBlock = () => {
    const first = blockIssues[0]
    if (first) handleLocateIssue(first)
  }

  const nextAction: PlanNextAction | undefined = PLAN_NEXT_ACTIONS[status]
  const canRunNext = nextAction ? can(nextAction.permission) : false
  const blocked = validation?.blocked ?? false

  const handleFlowAction = (action: PlanNextAction) => {
    if (blocked || saving || transitioning) return
    const runTransition = async () => {
      setTransitioning(true)
      try {
        const response =
          action.action === 'submit'
            ? await submitProductionPlan(planId)
            : action.action === 'review'
              ? await reviewProductionPlan(planId)
              : await approveProductionPlan(planId)
        if (response.code === 200) {
          message.success(action.successText)
          setHistory(createDraftHistory())
          await refreshAll()
        } else {
          message.error(response.message || `${action.label}失败`)
        }
      } catch (error) {
        message.error(formatError(error, `${action.label}失败`))
      } finally {
        setTransitioning(false)
      }
    }

    const confirmAndRun = (withSave: boolean) => {
      modal.confirm({
        title: action.confirmTitle,
        content:
          withSave
            ? `当前有 ${dirtyCount} 处未保存改动，将先保存再${action.label}。`
            : action.confirmContent,
        okText: withSave ? `保存并${action.label}` : action.okText,
        cancelText: '取消',
        onOk: async () => {
          if (withSave) {
            setSaving(true)
            try {
              const ok = await submitDraftCells()
              if (!ok) return false
              message.success('已保存')
            } catch (error) {
              message.error(formatError(error, '保存失败'))
              return false
            } finally {
              setSaving(false)
            }
          }
          await runTransition()
          return true
        },
      })
    }

    if (dirtyCount > 0) {
      confirmAndRun(true)
    } else {
      confirmAndRun(false)
    }
  }

  const handleUpdateHead = async (payload: PlanSchemas['PlanHeadCreate']) => {
    setEditSaving(true)
    try {
      const response = await updatePlan(planId, payload)
      if (response.code === 200) {
        message.success('更新成功')
        setEditingHead(false)
        await invalidateKeys([
          queryKeys.planHead(planId),
          queryKeys.planMatrix(planId, view),
          queryKeys.planValidation(planId),
          queryKeys.productionPlans(),
        ])
      } else {
        message.error(formatError({ message: response.message }, '保存失败'))
      }
    } catch (error) {
      message.error(formatError(error, '保存失败'))
    } finally {
      setEditSaving(false)
    }
  }

  const handleBack = (event: ReactMouseEvent<HTMLAnchorElement>) => {
    if (dirtyCount === 0) return
    event.preventDefault()
    modal.confirm({
      title: '有未保存的改动',
      content: `当前有 ${dirtyCount} 处未保存改动，离开后将丢失。`,
      okText: '放弃并离开',
      okButtonProps: { danger: true },
      cancelText: '留在此页',
      onOk: () => router.push('/production/plan'),
    })
  }

  const statusMeta = productionStatusMeta(PLAN_STATUS, status)
  const canEditHead = !!head && !isLocked && !HEAD_LOCKED_STATUSES.has(status) && can(PERM.plansUpdate)
  const periodStart = head?.period_start ?? matrix?.period.start
  const periodEnd = head?.period_end ?? matrix?.period.end
  const headerMeta = [
    head?.plan_name,
    periodStart && periodEnd ? formatPeriodZh(periodStart, periodEnd) : undefined,
    head ? `v${head.version}` : undefined,
  ]
    .filter(Boolean)
    .join(' · ')

  // full 变体：Excel 宽表矩阵需要横向滚动工作区（DESIGN.md §8.5 例外）
  return (
    <PageContainer variant="full">
      <PageHeader
        title={head?.plan_no ?? '计划详情'}
        badge={
          <Space size="small">
            <StatusBadge tone={statusMeta.tone}>{statusMeta.label}</StatusBadge>
            {isLocked && (
              <span className="rounded-[4px] border border-[var(--color-hairline)] px-1.5 py-0.5 text-[length:var(--fs-caption)] text-[var(--text-tertiary)]">
                已锁定
              </span>
            )}
          </Space>
        }
        meta={headerMeta || undefined}
        breadcrumbs={[
          { label: '生产管理' },
          { label: '生产计划', href: '/production/plan' },
          { label: '详情' },
        ]}
        actions={
          <Space size="small">
            {nextAction && canRunNext && (
              <>
                {blocked && (
                  <Button type="link" size="small" danger onClick={locateFirstBlock}>
                    {blockIssues.length} 项拦截待处理
                  </Button>
                )}
                <Button
                  type="primary"
                  disabled={blocked || saving}
                  loading={transitioning}
                  onClick={() => handleFlowAction(nextAction)}
                >
                  {nextAction.label}
                </Button>
              </>
            )}
            <Link href="/production/plan" onClick={handleBack} className="text-[var(--brand-primary)] hover:underline">
              返回列表
            </Link>
          </Space>
        }
      />

      {head && (
        <PlanStatusFlow
          status={status}
          preparedByName={head.prepared_by_name}
          preparedAt={head.prepared_at}
          reviewedByName={head.reviewed_by_name}
          reviewedAt={head.reviewed_at}
          approvedByName={head.approved_by_name}
          approvedAt={head.approved_at}
          locked={isLocked}
        />
      )}

      {head && (
        <PlanInfoPanel
          plan={head}
          editing={editingHead && canEditHead}
          canEdit={canEditHead}
          saving={editSaving}
          onEdit={() => setEditingHead(true)}
          onCancel={() => setEditingHead(false)}
          onSubmit={handleUpdateHead}
        />
      )}

      {isLocked && changeMode && (
        <Alert
          type="warning"
          showIcon
          message="计划已批准锁定：任何改动都会生成变更单，审批通过后才写回。"
        />
      )}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[var(--radius-panel)] border border-[var(--color-hairline)] bg-[var(--bg-surface)] px-3 py-1.5">
        <Segmented
          value={view}
          onChange={(value) => handleViewChange(value as 'natural_month' | 'rolling_window')}
          options={[
            { label: '自然月', value: 'natural_month' },
            { label: '滚动窗口', value: 'rolling_window' },
          ]}
        />
        <span className="text-[var(--text-secondary)]">
          {formatYearMonth(periodMonth)} · 版本 v{head?.version ?? 1}
        </span>
        <span className="flex items-baseline gap-1">
          <span className="text-[length:var(--fs-caption)] text-[var(--text-tertiary)]">合计</span>
          <span className="font-medium tabular-nums">{effectiveTotals.totalBatches} 批</span>
          <span className="text-[var(--text-tertiary)]">/</span>
          <span className="font-medium tabular-nums">
            {Number(effectiveTotals.totalOutputKg).toLocaleString()} KG
          </span>
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {tableEditable && (
            <>
              <Button
                size="small"
                icon={<UndoOutlined />}
                disabled={!canUndo || saving}
                onClick={handleUndo}
                title="撤销（Ctrl+Z）"
                aria-label="撤销"
              />
              <Button
                size="small"
                icon={<RedoOutlined />}
                disabled={!canRedo || saving}
                onClick={handleRedo}
                title="重做（Ctrl+Shift+Z）"
                aria-label="重做"
              />
            </>
          )}
          <Button size="small" icon={<HistoryOutlined />} onClick={() => setChangesOpen(true)}>
            变更记录
          </Button>
          <Button
            size="small"
            icon={<DownloadOutlined />}
            onClick={() => window.open(`/api/v1/production/plans/${planId}/export?view=${view}`)}
          >
            导出
          </Button>
          {normalEditable && can(PERM.planLinesCreate) && (
            <Button
              size="small"
              icon={<PlusOutlined />}
              onClick={() => setLineModal({ open: true, line: null })}
            >
              新增行
            </Button>
          )}
          {tableEditable && (
            <>
              {dirtyCount === 0 && (
                <span className="text-[length:var(--fs-caption)] text-[var(--text-tertiary)]">已保存</span>
              )}
              <Button
                size="small"
                type="primary"
                loading={saving}
                disabled={dirtyCount === 0}
                onClick={handleSave}
              >
                {changeMode ? '提交变更' : '保存'}
                {dirtyCount > 0 ? `（${dirtyCount}）` : ''}
              </Button>
            </>
          )}
        </div>
      </div>

      {dirtyCount > 0 && (
        <DraftBanner
          message={`有 ${dirtyCount} 处未保存改动${changeMode ? '（将生成变更单）' : ''}`}
          actionText="放弃改动"
          onAction={handleDiscardDraft}
        />
      )}

      <PlanValidationPanel
        validation={validation}
        loading={validationLoading}
        lines={matrix?.lines ?? []}
        onLocate={handleLocateIssue}
      />

      {isLoading ? (
        <div className="py-16 text-center text-[var(--text-secondary)]">加载中…</div>
      ) : (
        <PlanMatrixTable
          lines={matrix?.lines ?? []}
          days={days}
          editable={tableEditable}
          draft={draft}
          onDraftChange={handleDraftChange}
          onAutoSave={handleAutoSave}
          onUndo={handleUndo}
          onRedo={handleRedo}
          locateTarget={locateTarget}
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
          onCellEdit={(line, date, value) =>
            setCellModal({
              open: true,
              lineId: line.line_id,
              lineLabel: `${line.workshop_name} · ${line.step_name}`,
              date,
              batchCount: value,
            })
          }
          onEventsCreate={handleBulkEventsCreate}
        />
      )}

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
        key={eventModal.open ? (eventModal.event?.id ?? `new-${eventModal.lineId}`) : 'closed'}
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

      {cellModal.open && cellModal.lineId && cellModal.date && (
        <PlanCellEditModal
          key={`${cellModal.lineId}|${cellModal.date}`}
          open
          lineId={cellModal.lineId}
          lineLabel={cellModal.lineLabel}
          date={cellModal.date}
          batchCount={cellModal.batchCount}
          editable={tableEditable}
          onCancel={closeCellModal}
          onSaveBatch={handleCellBatchSave}
          onEventSaved={handleCellEventSaved}
        />
      )}

      <PlanChangeReasonModal
        open={changeReasonOpen}
        count={dirtyCount}
        changes={pendingChanges}
        loading={saving}
        onCancel={() => setChangeReasonOpen(false)}
        onSubmit={handleSubmitChanges}
      />

      <PlanChangesDrawer
        open={changesOpen}
        planId={planId}
        lines={matrix?.lines ?? []}
        onClose={() => setChangesOpen(false)}
        onChanged={() => {
          void refetchMatrix()
          void refreshAll()
        }}
      />
    </PageContainer>
  )
}
