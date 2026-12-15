'use client'

/**
 * 生产计划矩阵宽表（A 方案）。
 *
 * - 行 = 车间分组下的「工序」，列 = 逐日；格内只显示/录入整数批数，产量与合计由服务端算。
 * - 拖动框选多个格子（类似相册多选），松开后在工具条上批量设置 / +1 / -1 / 清空。
 * - 双击格子进入行内编辑；事件格只显示占产条纹，不允许填批数。
 */

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { components } from '@/types/generated/schema'
import { PLAN_EVENT_TYPE, PLAN_NATURE, PLAN_ZERO_STATUS, productionStatusMeta } from '@/lib/production/status-map'
import { StatusBadge } from '@/components/ui'

type PlanSchemas = components['schemas']
type MatrixLine = PlanSchemas['PlanMatrixLine']
type MatrixCell = PlanSchemas['PlanMatrixCell']
type MatrixEvent = PlanSchemas['PlanEventResponse']

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']

export interface PlanMatrixTableProps {
  lines: MatrixLine[]
  days: string[]
  editable: boolean
  /** 未保存的批数改动：key = `${lineId}|${date}`，value 为整数或 null（清空） */
  draft: Record<string, number | null>
  onDraftChange: (next: Record<string, number | null>) => void
  onLineEdit: (line: MatrixLine) => void
  onLineDelete?: (line: MatrixLine) => void
  onEventCreate: (line: MatrixLine) => void
  onEventEdit: (line: MatrixLine, event: MatrixEvent) => void
}

interface Selection {
  r1: number
  c1: number
  r2: number
  c2: number
}

function weekdayOf(iso: string): number {
  return new Date(`${iso}T00:00:00`).getDay()
}

export function PlanMatrixTable({
  lines,
  days,
  editable,
  draft,
  onDraftChange,
  onLineEdit,
  onLineDelete,
  onEventCreate,
  onEventEdit,
}: PlanMatrixTableProps) {
  const [selection, setSelection] = useState<Selection | null>(null)
  const [editing, setEditing] = useState<{ lineId: string; date: string } | null>(null)
  const [editValue, setEditValue] = useState('')
  const dragCleanupRef = useRef<(() => void) | null>(null)

  const cellOf = (line: MatrixLine, date: string): MatrixCell | undefined =>
    line.cells.find((cell) => cell.plan_date === date)
  const eventOf = (line: MatrixLine, date: string): MatrixEvent | undefined =>
    line.events.find((event) => event.start_date <= date && date <= event.end_date)
  const valueOf = (line: MatrixLine, cell: MatrixCell | undefined) => {
    const key = `${line.line_id}|${cell?.plan_date}`
    if (key in draft) return draft[key]
    return cell?.batch_count ?? null
  }

  const selectedKeys = useMemo(() => {
    if (!selection) return [] as { r: number; c: number; lineId: string; date: string }[]
    const r1 = Math.min(selection.r1, selection.r2)
    const r2 = Math.max(selection.r1, selection.r2)
    const c1 = Math.min(selection.c1, selection.c2)
    const c2 = Math.max(selection.c1, selection.c2)
    const list: { r: number; c: number; lineId: string; date: string }[] = []
    for (let r = r1; r <= r2; r += 1) {
      for (let c = c1; c <= c2; c += 1) {
        list.push({ r, c, lineId: lines[r].line_id, date: days[c] })
      }
    }
    return list
  }, [selection, lines, days])

  useEffect(() => () => dragCleanupRef.current?.(), [])

  const startSelect = (rowIndex: number, colIndex: number) => {
    dragCleanupRef.current?.()
    setSelection({ r1: rowIndex, c1: colIndex, r2: rowIndex, c2: colIndex })

    const handleMove = (event: MouseEvent) => {
      const target = document.elementFromPoint(event.clientX, event.clientY)
      const cellElement = target?.closest('td[data-row]') as HTMLElement | null
      if (!cellElement) return
      const row = Number(cellElement.getAttribute('data-row'))
      const col = Number(cellElement.getAttribute('data-col'))
      if (Number.isNaN(row) || Number.isNaN(col)) return
      setSelection((prev) => (prev ? { ...prev, r2: row, c2: col } : prev))
    }
    const handleUp = () => {
      window.removeEventListener('mousemove', handleMove)
      window.removeEventListener('mouseup', handleUp)
      dragCleanupRef.current = null
    }
    window.addEventListener('mousemove', handleMove)
    window.addEventListener('mouseup', handleUp)
    dragCleanupRef.current = handleUp
  }

  const inSelection = (r: number, c: number) => {
    if (!selection) return false
    const r1 = Math.min(selection.r1, selection.r2)
    const r2 = Math.max(selection.r1, selection.r2)
    const c1 = Math.min(selection.c1, selection.c2)
    const c2 = Math.max(selection.c1, selection.c2)
    return r >= r1 && r <= r2 && c >= c1 && c <= c2
  }

  const applyBatch = (mutate: (current: number | null) => number | null) => {
    if (!editable || selectedKeys.length === 0) return
    const next = { ...draft }
    selectedKeys.forEach(({ lineId, date }) => {
      const row = lines.find((line) => line.line_id === lineId)
      if (!row) return
      const cell = cellOf(row, date)
      if (eventOf(row, date)) return
      next[`${lineId}|${date}`] = mutate(valueOf(row, cell))
    })
    onDraftChange(next)
  }

  const isCellDirty = (lineId: string, date: string) => `${lineId}|${date}` in draft

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex h-10 shrink-0 flex-wrap items-center gap-2 rounded-[8px] border border-[var(--border-default)] bg-[var(--surface-raised)] px-3 text-[13px]">
        {editable && selectedKeys.length > 0 ? (
          <>
            <span className="font-medium">已选 {selectedKeys.length} 格</span>
            <button
              type="button"
              className="rounded-[6px] border border-[var(--border-default)] px-2 py-0.5"
              onClick={() => applyBatch((v) => (v ?? 0) + 1)}
            >
              +1
            </button>
            <button
              type="button"
              className="rounded-[6px] border border-[var(--border-default)] px-2 py-0.5"
              onClick={() => applyBatch((v) => ((v ?? 0) - 1 > 0 ? (v ?? 0) - 1 : null))}
            >
              -1
            </button>
            <button
              type="button"
              className="rounded-[6px] border border-[var(--border-default)] px-2 py-0.5"
              onClick={() => applyBatch(() => null)}
            >
              清空
            </button>
            <form
              className="flex items-center gap-1"
              onSubmit={(event) => {
                event.preventDefault()
                const formData = new FormData(event.currentTarget)
                const raw = Number(formData.get('batch'))
                if (!Number.isInteger(raw) || raw < 0) return
                applyBatch(() => (raw === 0 ? null : raw))
              }}
            >
              <label className="text-[var(--text-secondary)]">设为</label>
              <input
                name="batch"
                type="number"
                min={0}
                step={1}
                className="h-7 w-[64px] rounded-[4px] border border-[var(--border-default)] px-1 text-center"
                placeholder="批数"
              />
              <button type="submit" className="rounded-[6px] bg-[var(--brand-primary)] px-2 py-0.5 text-white">
                应用
              </button>
            </form>
            <button
              type="button"
              className="ml-auto text-[12px] text-[var(--text-tertiary)]"
              onClick={() => setSelection(null)}
            >
              取消选择
            </button>
          </>
        ) : (
          <span className="text-[12px] text-[var(--text-tertiary)]">
            拖动框选多格后批量修改批数；双击单格编辑
          </span>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-auto rounded-[8px] border border-[var(--border-default)] bg-[var(--surface-raised)]">
        <table
          className="table-fixed border-separate border-spacing-0 select-none text-[13px]"
          style={{ width: 240 + 84 + days.length * 40 + 72 + 104 }}
        >
          <colgroup>
            <col style={{ width: 240 }} />
            <col style={{ width: 84 }} />
            {days.map((day) => (
              <col key={`col-${day}`} style={{ width: 40 }} />
            ))}
            <col style={{ width: 72 }} />
            <col style={{ width: 104 }} />
          </colgroup>
          <thead>
            <tr>
              <th className="sticky left-0 top-0 z-30 border-b border-r border-[var(--border-default)] bg-[var(--surface-sunken)] px-3 py-2 text-left font-medium">
                车间 / 生产步骤
              </th>
              <th className="sticky left-[240px] top-0 z-30 whitespace-nowrap border-b border-r border-[var(--border-default)] bg-[var(--surface-sunken)] px-1 py-2 text-right text-[12px] font-medium">
                批量
              </th>
              {days.map((day) => {
                const weekday = weekdayOf(day)
                const rest = weekday === 0 || weekday === 6
                return (
                  <th
                    key={day}
                    title={day}
                    className={`sticky top-0 z-20 w-[40px] border-b border-r border-[var(--border-default)] bg-[var(--surface-sunken)] py-1 text-center font-medium ${
                      rest ? 'text-[var(--text-tertiary)]' : ''
                    }`}
                  >
                    <div className="leading-4">{Number(day.slice(8, 10))}</div>
                    <div className="text-[11px] font-normal text-[var(--text-tertiary)]">{WEEKDAYS[weekday]}</div>
                  </th>
                )
              })}
              <th className="top-0 z-20 w-[64px] whitespace-nowrap border-b border-r border-[var(--border-default)] bg-[var(--surface-sunken)] px-2 py-2 text-right font-medium">
                合计批数
              </th>
              <th className="top-0 z-20 w-[104px] whitespace-nowrap border-b border-[var(--border-default)] bg-[var(--surface-sunken)] px-2 py-2 text-right font-medium">
                产量 KG
              </th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line, rowIndex) => {
              const previous = lines[rowIndex - 1]
              const newWorkshop = !previous || previous.workshop_id !== line.workshop_id
              const natureMeta = productionStatusMeta(PLAN_NATURE, line.plan_nature)
              const zeroMeta = line.zero_status ? productionStatusMeta(PLAN_ZERO_STATUS, line.zero_status) : null
              return (
                <FragmentRow key={line.line_id} newWorkshop={newWorkshop} line={line} daysCount={days.length}>
                  <tr className="group">
                    <td className="sticky left-0 z-10 overflow-hidden border-b border-r border-[var(--border-default)] bg-[var(--surface-raised)] px-2 py-1 group-hover:bg-[var(--surface-hover)]">
                      <div className="flex items-center gap-1.5 whitespace-nowrap">
                        <span>{line.step_name}</span>
                        <span className="truncate text-[11px] text-[var(--text-tertiary)]">{line.product_name}</span>
                      </div>
                      <div className="flex items-center gap-1 whitespace-nowrap">
                        <StatusBadge tone={natureMeta.tone}>{natureMeta.label}</StatusBadge>
                        {zeroMeta && <StatusBadge tone={zeroMeta.tone}>{zeroMeta.label}</StatusBadge>}
                        <button
                          type="button"
                          className="ml-auto text-[11px] text-[var(--brand-primary)] hover:underline"
                          onClick={() => onLineEdit(line)}
                        >
                          {editable ? '编辑' : '详情'}
                        </button>
                        {editable && (
                          <button
                            type="button"
                            className="text-[11px] text-[var(--brand-primary)] hover:underline"
                            onClick={() => onEventCreate(line)}
                          >
                            +事件
                          </button>
                        )}
                        {editable && onLineDelete && (
                          <button
                            type="button"
                            className="text-[11px] text-[var(--sem-danger)] hover:underline"
                            onClick={() => onLineDelete(line)}
                          >
                            删除
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="sticky left-[240px] z-10 border-b border-r border-[var(--border-default)] bg-[var(--surface-raised)] px-2 py-1 text-right text-[var(--text-secondary)] group-hover:bg-[var(--surface-hover)]">
                      {line.batch_size_kg}
                    </td>
                    {days.map((day, colIndex) => {
                      const cell = cellOf(line, day)
                      const event = eventOf(line, day)
                      const value = valueOf(line, cell)
                      const dirty = isCellDirty(line.line_id, day)
                      const selected = inSelection(rowIndex, colIndex)
                      if (event) {
                        const eventMeta = productionStatusMeta(PLAN_EVENT_TYPE, event.event_type)
                        return (
                          <td
                            key={day}
                            data-row={rowIndex}
                            data-col={colIndex}
                            title={`${eventMeta.label}${event.note ? `：${event.note}` : ''}`}
                            className={`border-b border-r border-[var(--border-default)] p-0 ${
                              selected ? 'ring-2 ring-[var(--brand-primary)] ring-inset' : ''
                            }`}
                            onMouseDown={() => startSelect(rowIndex, colIndex)}
                            onDoubleClick={() => onEventEdit(line, event)}
                          >
                            <div
                              className="flex h-9 items-center justify-center text-[10px] text-[var(--sem-warning)]"
                              style={{
                                background:
                                  'repeating-linear-gradient(45deg, var(--sem-warning-bg), var(--sem-warning-bg) 4px, transparent 4px, transparent 8px)',
                              }}
                            >
                              {eventMeta.label.slice(0, 2)}
                            </div>
                          </td>
                        )
                      }
                      const isEditing = editing?.lineId === line.line_id && editing.date === day
                      return (
                        <td
                          key={day}
                          data-row={rowIndex}
                          data-col={colIndex}
                          title={cell?.note ? `备注：${cell.note}` : undefined}
                          className={`relative border-b border-r border-[var(--border-default)] p-0 ${
                            selected ? 'ring-2 ring-[var(--brand-primary)] ring-inset' : ''
                          }`}
                          onMouseDown={() => startSelect(rowIndex, colIndex)}
                          onDoubleClick={() => {
                            if (!editable) return
                            setEditing({ lineId: line.line_id, date: day })
                            setEditValue(value === null ? '' : String(value))
                          }}
                        >
                          {isEditing ? (
                            <input
                              autoFocus
                              type="number"
                              min={0}
                              step={1}
                              value={editValue}
                              onChange={(event) => setEditValue(event.target.value)}
                              onBlur={() => {
                                const raw = editValue === '' ? null : Number(editValue)
                                if (raw === null) {
                                  onDraftChange({ ...draft, [`${line.line_id}|${day}`]: null })
                                } else if (Number.isInteger(raw) && raw >= 0) {
                                  onDraftChange({ ...draft, [`${line.line_id}|${day}`]: raw === 0 ? null : raw })
                                }
                                setEditing(null)
                              }}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter') (event.target as HTMLInputElement).blur()
                                if (event.key === 'Escape') setEditing(null)
                              }}
                              className="h-9 w-[40px] bg-[var(--sem-info-bg)] text-center outline-none"
                            />
                          ) : (
                            <div
                              className={`flex h-9 items-center justify-center ${
                                dirty ? 'font-medium text-[var(--brand-primary)]' : ''
                              }`}
                            >
                              {value ?? ''}
                            </div>
                          )}
                          {cell?.note && (
                            <span className="pointer-events-none absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full bg-[var(--sem-info)]" />
                          )}
                        </td>
                      )
                    })}
                    <td className="border-b border-r border-[var(--border-default)] bg-[var(--surface-raised)] px-2 py-1 text-right font-medium group-hover:bg-[var(--surface-hover)]">
                      {line.total_batches}
                    </td>
                    <td className="border-b border-[var(--border-default)] bg-[var(--surface-raised)] px-2 py-1 text-right group-hover:bg-[var(--surface-hover)]">
                      {Number(line.total_output_kg).toLocaleString()}
                    </td>
                  </tr>
                </FragmentRow>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function FragmentRow({
  newWorkshop,
  line,
  daysCount,
  children,
}: {
  newWorkshop: boolean
  line: MatrixLine
  daysCount: number
  children: ReactNode
}) {
  return (
    <>
      {newWorkshop && (
        <tr>
          <td
            colSpan={daysCount + 4}
            className="sticky left-0 border-b border-[var(--border-default)] bg-[var(--surface-sunken)] px-3 py-1 text-[12px] font-medium text-[var(--text-secondary)]"
          >
            {line.workshop_name}（{line.workshop_code}）
          </td>
        </tr>
      )}
      {children}
    </>
  )
}
