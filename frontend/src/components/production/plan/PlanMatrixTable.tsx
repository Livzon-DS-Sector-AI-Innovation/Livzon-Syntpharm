'use client'

/**
 * 生产计划日期排表自定义宽表（DESIGN.md §13 登记例外）。
 *
 * - 行 = 车间分组下的「工序」，列 = 逐日；格内只录入整数批数，下方显示当格产量（批数 × 行批量 KG，草稿实时联动），合计以服务端为准。
 * - 「选择日期编辑」进入选择模式：每格显示圆形勾选，点击单格切换、拖动框选追加选中，工具条批量设置批数 / +1 / -1 / 清空 / 批量填占产事件。
 * - 双击日期格弹出编辑窗（可选填批数或填占产事件）；按 Enter 或直接键入数字进入行内改批数；方向键移动、Tab 跳转。
 * - Ctrl/Cmd+C / V 以 TSV 复制粘贴选择区；Ctrl/Cmd+Z / Shift+Z 撤销重做（由调用方注入）。
 * - 事件格只显示占产条纹，不允许填批数。
 * - 草稿批数即时参与行合计与产量计算，保存后以服务端结果为准。
 */

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent as ReactClipboardEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type UIEvent as ReactUIEvent,
} from 'react'
import { Button, Input, InputNumber, Popover, Space } from 'antd'
import { CheckOutlined, DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons'
import { StatusBadge, FieldHint } from '@/components/ui'
import { useAppError } from '@/components/common/AppErrorProvider'
import type { components } from '@/types/generated/schema'
import { PLAN_EVENT_TYPE, PLAN_NATURE, PLAN_ZERO_STATUS, productionStatusMeta } from '@/lib/production/status-map'
import {
  cellKey,
  parseClipboardMatrix,
  parseCellKey,
  serializeSelectionTsv,
  type DraftMap,
  type PlanLocateTarget,
} from '@/lib/production/plan-matrix'

type PlanSchemas = components['schemas']
type MatrixLine = PlanSchemas['PlanMatrixLine']
type MatrixCell = PlanSchemas['PlanMatrixCell']
type MatrixEvent = PlanSchemas['PlanEventResponse']

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']
const STEP_COL_WIDTH = 240
const BATCH_COL_WIDTH = 84
const DAY_COL_WIDTH = 52
const TOTAL_COL_WIDTH = 72
const OUTPUT_COL_WIDTH = 104
const LOCATE_FLASH_MS = 1800

export interface PlanBulkEventPayload {
  line: MatrixLine
  startDate: string
  endDate: string
  eventType: string
}

export interface PlanMatrixTableProps {
  lines: MatrixLine[]
  days: string[]
  editable: boolean
  /** 未保存的批数改动：key = `${lineId}|${date}`，value 为整数或 null（清空） */
  draft: DraftMap
  onDraftChange: (next: DraftMap) => void
  onAutoSave?: (next: DraftMap) => void | Promise<void>
  onUndo?: () => void
  onRedo?: () => void
  locateTarget?: PlanLocateTarget | null
  onLineEdit: (line: MatrixLine) => void
  onLineDelete?: (line: MatrixLine) => void
  onEventCreate: (line: MatrixLine) => void
  onEventEdit: (line: MatrixLine, event: MatrixEvent) => void
  /** 双击普通日期格弹出编辑窗（返回是否应退出选择模式前继续） */
  onCellEdit: (line: MatrixLine, date: string, value: number | null) => void
  /** 选择模式下批量创建占产事件，返回是否全部成功 */
  onEventsCreate?: (events: PlanBulkEventPayload[]) => Promise<boolean>
}

export interface MatrixDraftTotals {
  lineTotals: Map<string, { batches: number; outputKg: number }>
  totalBatches: number
  totalOutputKg: number
}

/** 基于服务端合计 + 未保存草稿差值，实时计算行合计与全表合计 */
export function computeMatrixTotals(lines: MatrixLine[], draft: DraftMap): MatrixDraftTotals {
  const lineTotals = new Map<string, { batches: number; outputKg: number }>()
  lines.forEach((line) => {
    lineTotals.set(line.line_id, {
      batches: line.total_batches ?? 0,
      outputKg: Number(line.total_output_kg ?? 0),
    })
  })

  const lineById = new Map(lines.map((line) => [line.line_id, line]))
  const cellsByLine = new Map(
    lines.map((line) => [line.line_id, new Map(line.cells.map((cell) => [cell.plan_date, cell]))]),
  )
  Object.entries(draft).forEach(([key, value]) => {
    const parsed = parseCellKey(key)
    if (!parsed) return
    const line = lineById.get(parsed.lineId)
    if (!line) return
    const cell = cellsByLine.get(parsed.lineId)?.get(parsed.date)
    const delta = (value ?? 0) - (cell?.batch_count ?? 0)
    if (delta === 0) return
    const current = lineTotals.get(parsed.lineId) ?? { batches: 0, outputKg: 0 }
    lineTotals.set(parsed.lineId, {
      batches: current.batches + delta,
      outputKg: current.outputKg + delta * Number(line.batch_size_kg ?? 0),
    })
  })

  let totalBatches = 0
  let totalOutputKg = 0
  lineTotals.forEach((value) => {
    totalBatches += value.batches
    totalOutputKg += value.outputKg
  })

  return { lineTotals, totalBatches, totalOutputKg }
}

function weekdayOf(iso: string): number {
  return new Date(`${iso}T00:00:00`).getDay()
}

/** 格内产量展示：整数不带小数，非整数保留两位 */
function formatCellOutput(value: number): string {
  const rounded = Math.round(value * 100) / 100
  return Number.isInteger(rounded)
    ? rounded.toLocaleString('zh-CN')
    : rounded.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

interface FocusCell {
  lineId: string
  date: string
}

export function PlanMatrixTable({
  lines,
  days,
  editable,
  draft,
  onDraftChange,
  onAutoSave,
  onUndo,
  onRedo,
  locateTarget,
  onLineEdit,
  onLineDelete,
  onEventCreate,
  onEventEdit,
  onCellEdit,
  onEventsCreate,
}: PlanMatrixTableProps) {
  const { message } = useAppError()
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [selectionMode, setSelectionMode] = useState(false)
  const [editing, setEditing] = useState<FocusCell | null>(null)
  const [editValue, setEditValue] = useState<number | null>(null)
  const [bulkValue, setBulkValue] = useState<number | null>(null)
  const [bulkEventText, setBulkEventText] = useState('')
  const [bulkEventSaving, setBulkEventSaving] = useState(false)
  const [focus, setFocus] = useState<FocusCell | null>(null)
  const [locateFlash, setLocateFlash] = useState<FocusCell | null>(null)
  const dragCleanupRef = useRef<(() => void) | null>(null)
  const anchorRef = useRef<{ r: number; c: number } | null>(null)
  const lastLocateNonceRef = useRef<number | null>(null)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const headerScrollRef = useRef<HTMLDivElement | null>(null)
  const panRef = useRef<{
    startX: number
    startLeft: number
    pointerId: number
    captureEl: HTMLElement
  } | null>(null)
  const [panning, setPanning] = useState(false)

  const lineIndex = useMemo(() => new Map(lines.map((line, index) => [line.line_id, index])), [lines])
  const dayIndex = useMemo(() => new Map(days.map((day, index) => [day, index])), [days])
  const cellsByLine = useMemo(
    () => new Map(lines.map((line) => [line.line_id, new Map(line.cells.map((cell) => [cell.plan_date, cell]))])),
    [lines],
  )
  const eventsByLine = useMemo(() => {
    const map = new Map<string, Map<string, MatrixEvent>>()
    lines.forEach((line) => {
      const dayMap = new Map<string, MatrixEvent>()
      days.forEach((day) => {
        const matched = line.events.find((event) => event.start_date <= day && day <= event.end_date)
        if (matched) dayMap.set(day, matched)
      })
      map.set(line.line_id, dayMap)
    })
    return map
  }, [lines, days])

  const cellOf = (lineId: string, date: string): MatrixCell | undefined => cellsByLine.get(lineId)?.get(date)
  const eventOf = (lineId: string, date: string): MatrixEvent | undefined => eventsByLine.get(lineId)?.get(date)
  const valueOf = (lineId: string, date: string): number | null => {
    const key = cellKey(lineId, date)
    if (key in draft) return draft[key]
    return cellOf(lineId, date)?.batch_count ?? null
  }

  const selectedKeys = useMemo(() => {
    const list: { lineId: string; date: string }[] = []
    if (selected.size === 0) return list
    lines.forEach((line) => {
      days.forEach((date) => {
        if (selected.has(cellKey(line.line_id, date))) {
          list.push({ lineId: line.line_id, date })
        }
      })
    })
    return list
  }, [selected, lines, days])

  const selectionBounds = useMemo(() => {
    if (selectedKeys.length === 0) return null
    let minRow = Number.POSITIVE_INFINITY
    let maxRow = -1
    let minCol = Number.POSITIVE_INFINITY
    let maxCol = -1
    selectedKeys.forEach(({ lineId, date }) => {
      const r = lineIndex.get(lineId)
      const c = dayIndex.get(date)
      if (r === undefined || c === undefined) return
      minRow = Math.min(minRow, r)
      maxRow = Math.max(maxRow, r)
      minCol = Math.min(minCol, c)
      maxCol = Math.max(maxCol, c)
    })
    if (maxRow < 0) return null
    return { minRow, maxRow, minCol, maxCol }
  }, [selectedKeys, lineIndex, dayIndex])

  const totals = useMemo(() => computeMatrixTotals(lines, draft), [lines, draft])

  const selectedCount = selectedKeys.length
  const tableWidth =
    STEP_COL_WIDTH + BATCH_COL_WIDTH + days.length * DAY_COL_WIDTH + TOTAL_COL_WIDTH + OUTPUT_COL_WIDTH

  useEffect(() => () => dragCleanupRef.current?.(), [])

  // 定位目标到达：滚动到对应格子/行并短暂高亮（rAF 内更新焦点，避免 effect 内同步 setState）
  useEffect(() => {
    if (!locateTarget) return
    if (lastLocateNonceRef.current === locateTarget.nonce) return
    lastLocateNonceRef.current = locateTarget.nonce
    const target: FocusCell | null = locateTarget.date ? { lineId: locateTarget.lineId, date: locateTarget.date } : null
    const raf = window.requestAnimationFrame(() => {
      if (target) {
        setFocus(target)
        setSelected(new Set([cellKey(target.lineId, target.date)]))
        anchorRef.current = {
          r: lineIndex.get(target.lineId) ?? 0,
          c: dayIndex.get(target.date) ?? 0,
        }
        const element = scrollRef.current?.querySelector(
          `[data-cell-key="${locateTarget.lineId}|${locateTarget.date}"]`,
        )
        element?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      } else {
        const element = scrollRef.current?.querySelector(`[data-line-id="${locateTarget.lineId}"]`)
        element?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      }
      setLocateFlash(target)
    })
    const timer = window.setTimeout(() => setLocateFlash(null), LOCATE_FLASH_MS)
    return () => {
      window.cancelAnimationFrame(raf)
      window.clearTimeout(timer)
    }
  }, [locateTarget, lineIndex, dayIndex])

  // 键盘移动焦点时保证目标格可见
  useEffect(() => {
    if (!focus) return
    const element = scrollRef.current?.querySelector(`[data-cell-key="${focus.lineId}|${focus.date}"]`)
    element?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [focus])

  const enterSelectionMode = () => {
    if (!editable) return
    dragCleanupRef.current?.()
    dragCleanupRef.current = null
    setEditing(null)
    setSelected(new Set())
    setFocus(null)
    setSelectionMode(true)
  }

  const exitSelectionMode = () => {
    dragCleanupRef.current?.()
    dragCleanupRef.current = null
    setSelectionMode(false)
    setSelected(new Set())
    setFocus(null)
  }

  /** 选择模式下：点击单格切换选中，拖动框选把范围内格子并入选中（保序累积） */
  const startSelectionDrag = (
    lineId: string,
    date: string,
    rowIndex: number,
    colIndex: number,
    event: ReactMouseEvent,
  ) => {
    if (event.button !== 0) return
    event.preventDefault()
    containerRef.current?.focus({ preventScroll: true })
    dragCleanupRef.current?.()
    dragCleanupRef.current = null

    const key = cellKey(lineId, date)
    const base = new Set(selected)
    const anchor = { r: rowIndex, c: colIndex }
    let moved = false

    const applyRange = (target: { r: number; c: number }) => {
      const r1 = Math.min(anchor.r, target.r)
      const r2 = Math.max(anchor.r, target.r)
      const c1 = Math.min(anchor.c, target.c)
      const c2 = Math.max(anchor.c, target.c)
      const next = new Set(base)
      for (let r = r1; r <= r2; r += 1) {
        for (let c = c1; c <= c2; c += 1) {
          next.add(cellKey(lines[r].line_id, days[c]))
        }
      }
      setSelected(next)
    }

    const handleMove = (moveEvent: MouseEvent) => {
      const target = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY)
      const cellElement = target?.closest('td[data-row]') as HTMLElement | null
      if (!cellElement) return
      const row = Number(cellElement.getAttribute('data-row'))
      const col = Number(cellElement.getAttribute('data-col'))
      if (Number.isNaN(row) || Number.isNaN(col)) return
      if (row !== anchor.r || col !== anchor.c) moved = true
      if (moved) applyRange({ r: row, c: col })
    }
    const handleUp = () => {
      window.removeEventListener('mousemove', handleMove)
      window.removeEventListener('mouseup', handleUp)
      dragCleanupRef.current = null
      if (!moved) {
        const next = new Set(base)
        if (next.has(key)) next.delete(key)
        else next.add(key)
        setSelected(next)
      }
    }
    window.addEventListener('mousemove', handleMove)
    window.addEventListener('mouseup', handleUp)
    dragCleanupRef.current = handleUp
  }

  const handleCellMouseDown = (
    lineId: string,
    date: string,
    rowIndex: number,
    colIndex: number,
    event: ReactMouseEvent,
  ) => {
    if (selectionMode) {
      startSelectionDrag(lineId, date, rowIndex, colIndex, event)
      return
    }
    if (editing?.lineId === lineId && editing.date === date) return
    containerRef.current?.focus({ preventScroll: true })
    dragCleanupRef.current?.()
    dragCleanupRef.current = null
    anchorRef.current = { r: rowIndex, c: colIndex }
    setFocus({ lineId, date })
    setSelected(new Set([cellKey(lineId, date)]))
    startCellDragPan(event)
  }

  const isCellDirty = (lineId: string, date: string) => cellKey(lineId, date) in draft

  /** 写入草稿：值与原值一致时移除 dirty 标记 */
  const setCellDraft = (next: DraftMap, lineId: string, date: string, value: number | null) => {
    const key = cellKey(lineId, date)
    const baseline = cellOf(lineId, date)?.batch_count ?? null
    if (value === baseline) delete next[key]
    else next[key] = value
  }

  const applyBatch = (
    mutate: (current: number | null) => number | null,
    describe: (count: number) => string,
    onApplied?: (next: DraftMap) => void,
  ) => {
    if (!editable || selectedCount === 0) return
    const next = { ...draft }
    let changed = 0
    selectedKeys.forEach(({ lineId, date }) => {
      if (eventOf(lineId, date)) return
      const nextValue = mutate(valueOf(lineId, date))
      const before = cellKey(lineId, date) in next ? next[cellKey(lineId, date)] : valueOf(lineId, date)
      if (before === nextValue) return
      setCellDraft(next, lineId, date, nextValue)
      changed += 1
    })
    if (changed === 0) {
      message.warning('所选格无可修改或为占产事件格')
      return
    }
    onDraftChange(next)
    message.success(describe(changed))
    onApplied?.(next)
  }

  /** 选择模式下批量创建占产事件：按行取所选日期最早~最晚成一个区间，跳过区间内已有批数或占产事件的行 */
  const applyBulkEvents = async () => {
    if (!editable || selectedCount === 0 || bulkEventSaving) return
    if (!onEventsCreate) return
    const eventType = bulkEventText.trim()
    if (!eventType) {
      message.warning('请输入占产事件')
      return
    }
    const datesByLine = new Map<string, string[]>()
    selectedKeys.forEach(({ lineId, date }) => {
      const list = datesByLine.get(lineId) ?? []
      list.push(date)
      datesByLine.set(lineId, list)
    })
    const payloads: PlanBulkEventPayload[] = []
    let skipped = 0
    datesByLine.forEach((dates, lineId) => {
      const line = lines.find((item) => item.line_id === lineId)
      if (!line) return
      const sorted = [...dates].sort()
      const start = sorted[0]
      const end = sorted[sorted.length - 1]
      const startCol = dayIndex.get(start)
      const endCol = dayIndex.get(end)
      if (startCol === undefined || endCol === undefined) return
      let conflict = false
      for (let c = startCol; c <= endCol; c += 1) {
        const targetDate = days[c]
        if (eventOf(lineId, targetDate) || valueOf(lineId, targetDate) !== null) {
          conflict = true
          break
        }
      }
      if (conflict) {
        skipped += 1
        return
      }
      payloads.push({ line, startDate: start, endDate: end, eventType })
    })
    if (payloads.length === 0) {
      message.warning('所选日期区间内已有批数或占产事件，未创建事件')
      return
    }
    setBulkEventSaving(true)
    try {
      const ok = await onEventsCreate(payloads)
      if (!ok) return
      if (skipped > 0) message.warning(`已跳过 ${skipped} 行（区间内已有批数或占产事件）`)
      setBulkEventText('')
      exitSelectionMode()
    } finally {
      setBulkEventSaving(false)
    }
  }

  const startEditing = (cell: FocusCell, initial: number | null) => {
    if (!editable) return
    setEditing(cell)
    setEditValue(initial)
  }

  const commitEditing = (lineId: string, date: string, value: number | null) => {
    const next = { ...draft }
    const normalized = value === null || value <= 0 ? null : Math.trunc(value)
    setCellDraft(next, lineId, date, normalized)
    onDraftChange(next)
    setEditing(null)
    // 编辑结束把焦点交还矩阵容器，便于继续用方向键 / 撤销快捷键
    containerRef.current?.focus({ preventScroll: true })
  }

  const clearCells = () => {
    if (!editable) return
    const targets = selectedCount > 0 ? selectedKeys : focus ? [focus] : []
    if (targets.length === 0) return
    const next = { ...draft }
    let changed = 0
    targets.forEach(({ lineId, date }) => {
      if (eventOf(lineId, date)) return
      if (valueOf(lineId, date) === null) return
      setCellDraft(next, lineId, date, null)
      changed += 1
    })
    if (changed === 0) return
    onDraftChange(next)
    message.success(`已清空 ${changed} 格`)
  }

  const moveFocus = (deltaRow: number, deltaCol: number) => {
    if (lines.length === 0 || days.length === 0) return
    let currentRow = focus ? (lineIndex.get(focus.lineId) ?? 0) : 0
    let currentCol = focus ? (dayIndex.get(focus.date) ?? 0) : 0
    if (!focus) {
      currentRow = deltaRow < 0 ? lines.length - 1 : deltaRow > 0 ? 0 : 0
      currentCol = deltaCol < 0 ? days.length - 1 : deltaCol > 0 ? 0 : 0
    } else {
      currentRow = Math.max(0, Math.min(lines.length - 1, currentRow + deltaRow))
      currentCol = Math.max(0, Math.min(days.length - 1, currentCol + deltaCol))
    }
    const nextFocus = { lineId: lines[currentRow].line_id, date: days[currentCol] }
    anchorRef.current = { r: currentRow, c: currentCol }
    setSelected(new Set([cellKey(nextFocus.lineId, nextFocus.date)]))
    setFocus(nextFocus)
  }

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement
    if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return
    if (target.isContentEditable) return
    if (editing) return

    const mod = event.ctrlKey || event.metaKey
    const key = event.key

    if (selectionMode) {
      if (key === 'Escape') {
        event.preventDefault()
        exitSelectionMode()
      }
      return
    }

    if (mod && key.toLowerCase() === 'z') {
      event.preventDefault()
      if (!editable) return
      if (event.shiftKey) onRedo?.()
      else onUndo?.()
      return
    }
    if (mod && key.toLowerCase() === 'y') {
      event.preventDefault()
      if (!editable) return
      onRedo?.()
      return
    }
    if (mod) return

    if (key === 'ArrowUp') {
      event.preventDefault()
      moveFocus(-1, 0)
      return
    }
    if (key === 'ArrowDown') {
      event.preventDefault()
      moveFocus(1, 0)
      return
    }
    if (key === 'ArrowLeft') {
      event.preventDefault()
      moveFocus(0, -1)
      return
    }
    if (key === 'ArrowRight') {
      event.preventDefault()
      moveFocus(0, 1)
      return
    }
    if (key === 'Tab') {
      event.preventDefault()
      const row = focus ? (lineIndex.get(focus.lineId) ?? 0) : 0
      const col = focus ? (dayIndex.get(focus.date) ?? 0) : 0
      if (!focus) {
        moveFocus(0, 0)
        return
      }
      let nextCol = col + (event.shiftKey ? -1 : 1)
      let nextRow = row
      if (nextCol >= days.length) {
        nextCol = 0
        nextRow = Math.min(lines.length - 1, row + 1)
      } else if (nextCol < 0) {
        nextCol = days.length - 1
        nextRow = Math.max(0, row - 1)
      }
      anchorRef.current = { r: nextRow, c: nextCol }
      const nextFocus = { lineId: lines[nextRow].line_id, date: days[nextCol] }
      setSelected(new Set([cellKey(nextFocus.lineId, nextFocus.date)]))
      setFocus(nextFocus)
      return
    }
    if (key === 'Enter') {
      if (!editable || !focus) return
      event.preventDefault()
      if (eventOf(focus.lineId, focus.date)) return
      startEditing(focus, valueOf(focus.lineId, focus.date))
      return
    }
    if (key === 'Delete' || key === 'Backspace') {
      event.preventDefault()
      clearCells()
      return
    }
    if (key === 'Escape') {
      setSelected(new Set())
      setEditing(null)
      return
    }
    if (/^[0-9]$/.test(key)) {
      if (!editable || !focus) return
      event.preventDefault()
      if (eventOf(focus.lineId, focus.date)) return
      startEditing(focus, Number(key))
    }
  }

  const handleCopy = (event: ReactClipboardEvent<HTMLDivElement>) => {
    if (selectionMode) return
    if (selected.size === 0) return
    if (window.getSelection()?.toString()) return
    const tsv = serializeSelectionTsv(lines, days, selected, (lineId, date) => valueOf(lineId, date))
    if (!tsv) return
    event.preventDefault()
    event.clipboardData.setData('text/plain', tsv)
  }

  const handlePaste = (event: ReactClipboardEvent<HTMLDivElement>) => {
    if (selectionMode || !editable) return
    const parsed = parseClipboardMatrix(event.clipboardData.getData('text/plain'))
    if (!parsed) return
    event.preventDefault()
    const startRow = selectionBounds
      ? selectionBounds.minRow
      : focus
        ? (lineIndex.get(focus.lineId) ?? 0)
        : 0
    const startCol = selectionBounds
      ? selectionBounds.minCol
      : focus
        ? (dayIndex.get(focus.date) ?? 0)
        : 0
    const next = { ...draft }
    let written = 0
    parsed.forEach((row, r) => {
      row.forEach((value, c) => {
        if (value === undefined) return
        const targetLine = lines[startRow + r]
        const targetDate = days[startCol + c]
        if (!targetLine || !targetDate) return
        if (eventOf(targetLine.line_id, targetDate)) return
        setCellDraft(next, targetLine.line_id, targetDate, value)
        written += 1
      })
    })
    if (written === 0) {
      message.warning('没有可粘贴的单元格')
      return
    }
    onDraftChange(next)
    message.success(`已粘贴 ${written} 格`)
  }

  const isFlashCell = (lineId: string, date: string) =>
    locateFlash?.lineId === lineId && locateFlash.date === date
  const isFlashRow = (lineId: string) => locateFlash?.lineId === lineId && !locateFlash.date
  const isFocusCell = (lineId: string, date: string) =>
    focus?.lineId === lineId && focus.date === date && !editing

  const cellClassName = (
    lineId: string,
    date: string,
    selectedCell: boolean,
    hasBatch = false,
    hasNote = false,
    hasEvent = false,
  ) => {
    const classes = ['relative', 'border-b', 'border-r', 'border-[var(--border-default)]', 'p-0']
    if (isFlashCell(lineId, date)) {
      classes.push('bg-[var(--sem-warning-bg)]', 'ring-2', 'ring-inset', 'ring-[var(--sem-warning)]')
    } else if (selectedCell) {
      classes.push('bg-[var(--brand-header-tint)]')
    } else if (hasEvent) {
      classes.push('bg-[var(--sem-warning-bg)]')
    } else if (hasBatch) {
      classes.push('bg-[var(--sem-success-bg)]')
    } else if (hasNote) {
      classes.push('bg-[var(--sem-info-bg)]')
    }
    if (isFocusCell(lineId, date)) {
      classes.push('ring-2', 'ring-inset', 'ring-[var(--brand-primary)]')
    }
    if (selectionMode) classes.push('cursor-pointer')
    return classes.join(' ')
  }

  const renderSelectionCheck = (selectedCell: boolean) => (
    <span
      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border text-[10px] leading-none ${
        selectedCell
          ? 'border-transparent bg-[var(--brand-primary)] text-[var(--brand-on-primary)]'
          : 'border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-tertiary)]'
      }`}
    >
      <CheckOutlined />
    </span>
  )

  const handleScrollPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const container = scrollRef.current
    if (!container || event.pointerType === 'touch') return
    if (event.button !== 0 && event.button !== 1) return
    const target = event.target as HTMLElement
    if (target.closest('button, a, input, textarea, select')) return
    if (event.button === 0 && target.closest('[data-cell-key]')) return
    const captureEl = event.currentTarget
    panRef.current = {
      startX: event.clientX,
      startLeft: container.scrollLeft,
      pointerId: event.pointerId,
      captureEl,
    }
    setPanning(true)
    captureEl.setPointerCapture?.(event.pointerId)
    event.preventDefault()
  }

  const startCellDragPan = (event: ReactMouseEvent) => {
    const container = scrollRef.current
    if (!container || event.button !== 0) return
    const target = event.target as HTMLElement
    if (target.closest('input, textarea, select, button, a')) return
    const startX = event.clientX
    const startLeft = container.scrollLeft
    let moved = false
    const handleMove = (moveEvent: MouseEvent) => {
      const dx = moveEvent.clientX - startX
      if (!moved && Math.abs(dx) <= 4) return
      moved = true
      setPanning(true)
      container.scrollLeft = startLeft - dx
    }
    const handleUp = () => {
      window.removeEventListener('mousemove', handleMove)
      window.removeEventListener('mouseup', handleUp)
      if (moved) setPanning(false)
    }
    window.addEventListener('mousemove', handleMove)
    window.addEventListener('mouseup', handleUp)
  }

  const handleScrollPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const pan = panRef.current
    const container = scrollRef.current
    if (!pan || !container) return
    const dx = event.clientX - pan.startX
    if (dx !== 0) container.scrollLeft = pan.startLeft - dx
  }

  const handleScrollPointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    const pan = panRef.current
    if (!pan) return
    if (pan.captureEl.hasPointerCapture?.(pan.pointerId)) pan.captureEl.releasePointerCapture(pan.pointerId)
    panRef.current = null
    setPanning(false)
    if (event.type === 'pointercancel') return
  }

  const handleBodyScroll = (event: ReactUIEvent<HTMLDivElement>) => {
    const header = headerScrollRef.current
    if (header) header.scrollLeft = event.currentTarget.scrollLeft
  }

  return (
    <div
      ref={containerRef}
      tabIndex={-1}
      className="flex min-h-0 flex-1 flex-col gap-2 outline-none"
      onKeyDown={handleKeyDown}
      onCopy={handleCopy}
      onPaste={handlePaste}
    >
      <div className="flex min-h-10 shrink-0 flex-wrap items-center gap-2 rounded-[var(--radius-panel)] border border-[var(--color-hairline)] bg-[var(--bg-surface)] px-3 py-1.5">
        {selectionMode ? (
          <>
            <span className="font-medium">已选 {selectedCount} 格</span>
            {selectedCount > 0 ? (
              <>
                <Space size="small">
                  <Button size="small" onClick={() => applyBatch((v) => (v ?? 0) + 1, (n) => `已对 ${n} 格 +1`)}>
                    +1
                  </Button>
                  <Button
                    size="small"
                    onClick={() =>
                      applyBatch((v) => ((v ?? 0) - 1 > 0 ? (v ?? 0) - 1 : null), (n) => `已对 ${n} 格 -1`)
                    }
                  >
                    -1
                  </Button>
                  <Button size="small" onClick={() => applyBatch(() => null, (n) => `已清空 ${n} 格`)}>
                    清空
                  </Button>
                </Space>
                <Space size="small">
                  <span className="text-[var(--text-secondary)]">设为</span>
                  <InputNumber
                    size="small"
                    min={0}
                    precision={0}
                    step={1}
                    placeholder="批数"
                    value={bulkValue}
                    onChange={(next) => setBulkValue(next === null ? null : Number(next))}
                  />
                  <Button
                    size="small"
                    type="primary"
                    onClick={() => {
                      if (bulkValue === null || !Number.isInteger(bulkValue) || bulkValue < 0) return
                      const target = bulkValue
                      applyBatch(
                        () => (target === 0 ? null : target),
                        (n) => `已对 ${n} 格设为 ${target} 批`,
                        (next) => {
                          exitSelectionMode()
                          void onAutoSave?.(next)
                        },
                      )
                    }}
                  >
                    应用
                  </Button>
                </Space>
                <Space size="small">
                  <span className="text-[var(--text-secondary)]">批量填事件</span>
                  <Input
                    size="small"
                    maxLength={32}
                    placeholder="占产事件"
                    style={{ width: 140 }}
                    value={bulkEventText}
                    onChange={(changeEvent) => setBulkEventText(changeEvent.target.value)}
                  />
                  <Button size="small" loading={bulkEventSaving} onClick={() => void applyBulkEvents()}>
                    填充事件
                  </Button>
                </Space>
              </>
            ) : (
              <span className="text-[var(--text-secondary)]">点击或拖动框选日期格，可批量改批数或填占产事件</span>
            )}
            <Button type="link" size="small" className="ml-auto" onClick={exitSelectionMode}>
              退出选择
            </Button>
          </>
        ) : (
          <>
            <FieldHint>双击日期格编辑（可选填批数或填占产事件）；Enter 快捷改批数；批量编辑请先选择日期</FieldHint>
            {editable && (
              <Button size="small" className="ml-auto" onClick={enterSelectionMode}>
                选择日期编辑
              </Button>
            )}
          </>
        )}
      </div>

      <div
        ref={headerScrollRef}
        className={`sticky top-0 z-40 cursor-grab overflow-hidden rounded-t-[var(--radius-panel)] border border-b-0 border-[var(--color-hairline)] bg-[var(--bg-surface)] ${
          panning ? 'cursor-grabbing' : ''
        }`}
        title="拖拽表头或表内区域左右移动"
        onPointerDown={handleScrollPointerDown}
        onPointerMove={handleScrollPointerMove}
        onPointerUp={handleScrollPointerEnd}
        onPointerCancel={handleScrollPointerEnd}
      >
        <table
          className="table-fixed border-separate border-spacing-0 select-none text-[length:var(--fs-body)]"
          style={{ width: tableWidth }}
        >
          <colgroup>
            <col style={{ width: STEP_COL_WIDTH }} />
            <col style={{ width: BATCH_COL_WIDTH }} />
            {days.map((day) => (
              <col key={`head-col-${day}`} style={{ width: DAY_COL_WIDTH }} />
            ))}
            <col style={{ width: TOTAL_COL_WIDTH }} />
            <col style={{ width: OUTPUT_COL_WIDTH }} />
          </colgroup>
          <thead>
            <tr>
              <th className="sticky left-0 z-30 border-b border-r border-[var(--border-default)] bg-[var(--brand-header-tint)] px-3 py-2 text-center font-medium">
                车间 / 生产步骤
              </th>
              <th className="sticky left-[240px] z-30 whitespace-nowrap border-b border-r border-[var(--border-default)] bg-[var(--brand-header-tint)] px-2 py-2 text-center font-medium">
                批量 KG
              </th>
              {days.map((day) => {
                const weekday = weekdayOf(day)
                const rest = weekday === 0 || weekday === 6
                return (
                  <th
                    key={day}
                    title={day}
                    className={`z-20 border-b border-r border-[var(--border-default)] bg-[var(--brand-header-tint)] px-1 py-1 text-center font-medium ${
                      rest ? 'text-[var(--text-tertiary)]' : ''
                    }`}
                  >
                    <div className="leading-4">{Number(day.slice(8, 10))}</div>
                    <div className="text-[length:var(--fs-caption)] font-normal text-[var(--text-tertiary)]">
                      {WEEKDAYS[weekday]}
                    </div>
                  </th>
                )
              })}
              <th className="z-20 whitespace-nowrap border-b border-r border-[var(--border-default)] bg-[var(--brand-header-tint)] px-2 py-2 text-center font-medium">
                合计批数
              </th>
              <th className="z-20 whitespace-nowrap border-b border-[var(--border-default)] bg-[var(--brand-header-tint)] px-2 py-2 text-center font-medium">
                <div className="flex w-full items-center justify-center text-center">产量 KG</div>
              </th>
            </tr>
          </thead>
        </table>
      </div>
      <div
        ref={scrollRef}
        className={`overflow-x-auto rounded-b-[var(--radius-panel)] border border-t-0 border-[var(--color-hairline)] bg-[var(--bg-surface)] ${
          panning ? 'cursor-grabbing' : ''
        }`}
        onScroll={handleBodyScroll}
        onPointerDown={handleScrollPointerDown}
        onPointerMove={handleScrollPointerMove}
        onPointerUp={handleScrollPointerEnd}
        onPointerCancel={handleScrollPointerEnd}
      >
        <table
          className="table-fixed border-separate border-spacing-0 select-none text-[length:var(--fs-body)]"
          style={{ width: tableWidth }}
        >
          <colgroup>
            <col style={{ width: STEP_COL_WIDTH }} />
            <col style={{ width: BATCH_COL_WIDTH }} />
            {days.map((day) => (
              <col key={`col-${day}`} style={{ width: DAY_COL_WIDTH }} />
            ))}
            <col style={{ width: TOTAL_COL_WIDTH }} />
            <col style={{ width: OUTPUT_COL_WIDTH }} />
          </colgroup>
          <tbody>
            {lines.map((line, rowIndex) => {
              const previous = lines[rowIndex - 1]
              const newWorkshop = !previous || previous.workshop_id !== line.workshop_id
              const natureMeta = productionStatusMeta(PLAN_NATURE, line.plan_nature)
              const zeroMeta = line.zero_status ? productionStatusMeta(PLAN_ZERO_STATUS, line.zero_status) : null
              const lineTotal = totals.lineTotals.get(line.line_id) ?? {
                batches: line.total_batches,
                outputKg: Number(line.total_output_kg),
              }
              const rowFlash = isFlashRow(line.line_id)
              return (
                <FragmentRow key={line.line_id} newWorkshop={newWorkshop} line={line} daysCount={days.length}>
                  <tr data-line-id={line.line_id} className="group">
                    <td
                      className={`sticky left-0 z-10 cursor-grab overflow-hidden border-b border-r border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-1 ${
                        rowFlash ? 'ring-2 ring-inset ring-[var(--sem-warning)]' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="min-w-0 flex-1 text-left">
                          <div
                            className="flex items-center justify-start gap-1.5 whitespace-nowrap"
                            title={`${line.workshop_name}（${line.workshop_code}） / ${line.step_name}${
                              line.product_name && line.product_name !== line.step_name ? ` / ${line.product_name}` : ''
                            }`}
                          >
                            <span className="text-[length:var(--fs-body)] font-semibold text-[var(--text-primary)]">
                              {line.step_name}
                            </span>
                            {line.product_name && line.product_name !== line.step_name && (
                              <span className="truncate text-[length:var(--fs-caption)] text-[var(--text-tertiary)]">
                                {line.product_name}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 flex items-center justify-start gap-1 whitespace-nowrap">
                            <StatusBadge tone={natureMeta.tone}>{natureMeta.label}</StatusBadge>
                            {zeroMeta && <StatusBadge tone={zeroMeta.tone}>{zeroMeta.label}</StatusBadge>}
                          </div>
                        </div>
                        <span className="flex shrink-0 items-center gap-0.5 self-center">
                          <Button
                            type="text"
                            size="small"
                            icon={<EditOutlined />}
                            className="px-1"
                            title={editable ? '编辑计划行' : '查看计划行详情'}
                            aria-label={editable ? '编辑计划行' : '查看计划行详情'}
                            onClick={() => onLineEdit(line)}
                          >
                            {editable ? '编辑' : '详情'}
                          </Button>
                          {editable && (
                            <Button
                              type="text"
                              size="small"
                              icon={<PlusOutlined />}
                              className="px-1"
                              title="新增占产事件"
                              aria-label="新增占产事件"
                              onClick={() => onEventCreate(line)}
                            />
                          )}
                          {editable && onLineDelete && (
                            <Button
                              type="text"
                              size="small"
                              danger
                              icon={<DeleteOutlined />}
                              className="px-1"
                              title="删除计划行"
                              aria-label="删除计划行"
                              onClick={() => onLineDelete(line)}
                            />
                          )}
                        </span>
                      </div>
                    </td>
                    <td className="sticky left-[240px] z-10 border-b border-r border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-1 text-center text-[var(--text-secondary)]">
                      {line.batch_size_kg}
                    </td>
                    {days.map((day, colIndex) => {
                      const cell = cellOf(line.line_id, day)
                      const event = eventOf(line.line_id, day)
                      const value = valueOf(line.line_id, day)
                      const dirty = isCellDirty(line.line_id, day)
                      const selectedCell = selected.has(cellKey(line.line_id, day))
                      if (event) {
                        const eventMeta = productionStatusMeta(PLAN_EVENT_TYPE, event.event_type, {
                          label: event.event_type,
                          tone: 'warning',
                        })
                        const eventFullText = event.note ? `${eventMeta.label}：${event.note}` : eventMeta.label
                        return (
                          <td
                            key={day}
                            data-row={rowIndex}
                            data-col={colIndex}
                            data-cell-key={cellKey(line.line_id, day)}
                            className={cellClassName(line.line_id, day, selectedCell, false, false, true)}
                            onMouseDown={(mouseEvent) => handleCellMouseDown(line.line_id, day, rowIndex, colIndex, mouseEvent)}
                            onDoubleClick={() => {
                              if (selectionMode) return
                              onEventEdit(line, event)
                            }}
                          >
                            {selectionMode ? (
                              <div className="flex h-9 items-center justify-center">
                                {renderSelectionCheck(selectedCell)}
                              </div>
                            ) : (
                              <div className="flex h-9 w-full flex-col items-center justify-center overflow-hidden">
                                <Popover
                                  trigger={['hover', 'click']}
                                  placement="top"
                                  mouseEnterDelay={0.15}
                                  content={
                                    <div className="max-w-[240px] whitespace-pre-wrap break-words text-[length:var(--fs-caption)]">
                                      {eventFullText}
                                    </div>
                                  }
                                >
                                  <span
                                    className="line-clamp-2 w-full break-all px-0.5 text-center text-[10px] leading-[11px] text-[var(--sem-warning)]"
                                    onDoubleClick={(mouseEvent) => {
                                      if (selectionMode) return
                                      mouseEvent.stopPropagation()
                                      onEventEdit(line, event)
                                    }}
                                  >
                                    {eventMeta.label}
                                  </span>
                                </Popover>
                              </div>
                            )}
                          </td>
                        )
                      }
                      const isEditing = editing?.lineId === line.line_id && editing.date === day
                      const note = cell?.note ?? null
                      const outputText =
                        value !== null && value > 0 ? formatCellOutput(value * Number(line.batch_size_kg)) : null
                      return (
                        <td
                          key={day}
                          data-row={rowIndex}
                          data-col={colIndex}
                          data-cell-key={cellKey(line.line_id, day)}
                          className={cellClassName(line.line_id, day, selectedCell, value !== null, !!note, false)}
                          onMouseDown={(mouseEvent) => handleCellMouseDown(line.line_id, day, rowIndex, colIndex, mouseEvent)}
                          onDoubleClick={() => {
                            if (!editable || selectionMode) return
                            onCellEdit(line, day, value)
                          }}
                        >
                          {isEditing ? (
                            <InputNumber
                              autoFocus
                              size="small"
                              min={0}
                              precision={0}
                              step={1}
                              controls={false}
                              value={editValue}
                              onChange={(next) => setEditValue(next === null ? null : Number(next))}
                              onFocus={(focusEvent) => focusEvent.target.select()}
                              onBlur={() => commitEditing(line.line_id, day, editValue)}
                              onKeyDown={(keyboardEvent) => {
                                if (keyboardEvent.key === 'Enter') {
                                  ;(keyboardEvent.target as HTMLInputElement).blur()
                                }
                                if (keyboardEvent.key === 'Escape') {
                                  setEditing(null)
                                  containerRef.current?.focus({ preventScroll: true })
                                }
                              }}
                              className="h-9 w-full"
                            />
                          ) : selectionMode ? (
                            <div className="flex h-9 flex-col items-center justify-center gap-0.5 leading-none">
                              {renderSelectionCheck(selectedCell)}
                              {value !== null && (
                                <span className="text-[length:var(--fs-caption)] leading-none">{value}</span>
                              )}
                            </div>
                          ) : (
                            <div className="flex h-9 w-full flex-col items-center justify-center overflow-hidden leading-none">
                              {value !== null && (
                                <span
                                  className={`tabular-nums leading-none ${
                                    dirty ? 'font-medium text-[var(--brand-primary)]' : ''
                                  } ${outputText || note ? 'text-[length:var(--fs-caption)]' : ''}`}
                                >
                                  {value}
                                </span>
                              )}
                              {outputText && !note && (
                                <span className="mt-0.5 w-full overflow-hidden whitespace-nowrap text-center text-[9px] leading-[10px] text-[var(--text-tertiary)] tabular-nums">
                                  {outputText}
                                </span>
                              )}
                              {outputText && note && (
                                <Popover
                                  trigger={['hover', 'click']}
                                  placement="top"
                                  mouseEnterDelay={0.15}
                                  content={
                                    <div className="max-w-[240px] whitespace-pre-wrap break-words text-[length:var(--fs-caption)]">
                                      {note}
                                    </div>
                                  }
                                >
                                  <span
                                    className="mt-0.5 w-full overflow-hidden whitespace-nowrap text-center text-[9px] leading-[10px] text-[var(--text-tertiary)] tabular-nums"
                                    onDoubleClick={(mouseEvent) => {
                                      if (!editable || selectionMode) return
                                      mouseEvent.stopPropagation()
                                      onCellEdit(line, day, value)
                                    }}
                                  >
                                    {outputText}
                                    <span className="ml-0.5 text-[var(--sem-info)]">·</span>
                                  </span>
                                </Popover>
                              )}
                              {!outputText && note && (
                                <Popover
                                  trigger={['hover', 'click']}
                                  placement="top"
                                  mouseEnterDelay={0.15}
                                  content={
                                    <div className="max-w-[240px] whitespace-pre-wrap break-words text-[length:var(--fs-caption)]">
                                      {note}
                                    </div>
                                  }
                                >
                                  <span
                                    className={`w-full overflow-hidden break-all px-0.5 text-center text-[var(--sem-info)] ${
                                      value !== null
                                        ? 'line-clamp-1 text-[9px] leading-[10px]'
                                        : 'line-clamp-2 text-[10px] leading-[11px]'
                                    }`}
                                    onDoubleClick={(mouseEvent) => {
                                      if (!editable || selectionMode) return
                                      mouseEvent.stopPropagation()
                                      onCellEdit(line, day, value)
                                    }}
                                  >
                                    {note}
                                  </span>
                                </Popover>
                              )}
                            </div>
                          )}
                        </td>
                      )
                    })}
                    <td className="border-b border-r border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-1 text-center font-medium">
                      {lineTotal.batches}
                    </td>
                    <td className="border-b border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-1">
                      <div className="flex w-full items-center justify-center text-center tabular-nums">
                        {Number(lineTotal.outputKg).toLocaleString()}
                      </div>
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
          <td colSpan={daysCount + 4} className="border-b border-[var(--border-default)] bg-[var(--bg-canvas)] p-0">
            <div className="sticky left-0 inline-flex w-[240px] items-center justify-start gap-2 px-3 py-1.5">
              <span className="text-[length:var(--fs-body)] font-semibold text-[var(--text-primary)]">
                {line.workshop_name}
              </span>
              <span className="rounded bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[length:var(--fs-caption)] text-[var(--text-secondary)]">
                {line.workshop_code}
              </span>
              <span className="text-[length:var(--fs-caption)] text-[var(--text-tertiary)]">
                {line.workshop_block === 'cephalosporin' ? '头孢' : '非头孢'}
              </span>
            </div>
          </td>
        </tr>
      )}
      {children}
    </>
  )
}
