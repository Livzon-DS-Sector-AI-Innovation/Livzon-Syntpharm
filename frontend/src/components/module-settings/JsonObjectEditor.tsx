'use client'

import { useRef, useState } from 'react'
import { Button, Input, Space } from 'antd'
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons'

interface JsonRow {
  id: number
  key: string
  value: string
}

interface JsonObjectEditorProps {
  /** 初始 JSON 文本（只在挂载时解析一次，避免每次输入都重建行导致光标跳动） */
  value: string
  onChange: (next: string) => void
  onValidityChange?: (ok: boolean) => void
}

/** 只有「一层键值、值都是字符串」的配置才适合表格化（映射表、对照表基本都是这种） */
export function isFlatStringObject(value: string): boolean {
  if (!value.trim()) return true
  try {
    const parsed: unknown = JSON.parse(value)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false
    return Object.values(parsed as Record<string, unknown>).every((item) => typeof item === 'string')
  } catch {
    return false
  }
}

function parseRows(value: string): JsonRow[] {
  if (!value.trim()) return []
  try {
    const parsed: unknown = JSON.parse(value)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return []
    return Object.entries(parsed as Record<string, unknown>).map(([key, item], index) => ({
      id: index,
      key,
      value: typeof item === 'string' ? item : String(item),
    }))
  } catch {
    return []
  }
}

function rowsToJson(rows: JsonRow[]): string {
  const result: Record<string, string> = {}
  for (const row of rows) {
    const key = row.key.trim()
    if (!key) continue
    result[key] = row.value
  }
  return JSON.stringify(result, null, 2)
}

/**
 * 高级配置的「表格填写」模式：一行一个键值，不用碰引号和大括号。
 *
 * 空白行只作为草稿存在（不算非法），但「有值没键名」「键名重复」会判定为不可保存，
 * 避免静默丢值。
 */
export default function JsonObjectEditor({ value, onChange, onValidityChange }: JsonObjectEditorProps) {
  const [rows, setRows] = useState<JsonRow[]>(() => parseRows(value))
  const nextId = useRef(rows.length)

  const filledKeys = rows.map((row) => row.key.trim()).filter(Boolean)
  const duplicated = filledKeys.filter((key, index) => filledKeys.indexOf(key) !== index)
  const missingKey = rows.some((row) => !row.key.trim() && row.value.trim() !== '')

  /** 所有改动都从这里出去：先算新行，再同步 JSON 与可保存状态，避免在渲染期写 ref */
  const commit = (next: JsonRow[]) => {
    setRows(next)
    onChange(rowsToJson(next))
    const keys = next.map((row) => row.key.trim()).filter(Boolean)
    const hasDuplicate = keys.some((key, index) => keys.indexOf(key) !== index)
    const hasMissingKey = next.some((row) => !row.key.trim() && row.value.trim() !== '')
    onValidityChange?.(!hasDuplicate && !hasMissingKey)
  }

  const update = (id: number, patch: Partial<JsonRow>) => {
    commit(rows.map((row) => (row.id === id ? { ...row, ...patch } : row)))
  }

  const remove = (id: number) => {
    commit(rows.filter((row) => row.id !== id))
  }

  const add = () => {
    commit([...rows, { id: nextId.current++, key: '', value: '' }])
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="text-[length:var(--fs-caption)] text-[var(--color-steel)]">
        左边填名称、右边填对应值。留空的行不会保存；键名重复会提示，避免互相覆盖。
      </div>
      <div className="flex flex-col gap-2">
        {rows.map((row) => {
          const duplicatedKey = row.key.trim() !== '' && duplicated.includes(row.key.trim())
          return (
            <Space.Compact key={row.id} block>
              <Input
                style={{ width: '40%' }}
                placeholder="名称"
                value={row.key}
                status={duplicatedKey ? 'error' : undefined}
                onChange={(event) => update(row.id, { key: event.target.value })}
              />
              <Input
                placeholder="对应值"
                value={row.value}
                onChange={(event) => update(row.id, { value: event.target.value })}
              />
              <Button icon={<DeleteOutlined />} onClick={() => remove(row.id)} title="删除这一行" />
            </Space.Compact>
          )
        })}
        {rows.length === 0 && <div className="text-[length:var(--fs-caption)] text-[var(--color-steel)]">还没有内容，点下面新增一行。</div>}
      </div>
      <div className="flex items-center gap-3">
        <Button size="small" icon={<PlusOutlined />} onClick={add}>
          新增一行
        </Button>
        {missingKey && <span className="text-[length:var(--fs-caption)] text-[var(--color-error)]">有行只填了值没填名称</span>}
        {duplicated.length > 0 && (
          <span className="text-[length:var(--fs-caption)] text-[var(--color-error)]">名称重复：{[...new Set(duplicated)].join('、')}</span>
        )}
      </div>
    </div>
  )
}