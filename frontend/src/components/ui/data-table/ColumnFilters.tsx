'use client'

import { useState } from 'react'
import { Button, Input, Radio } from 'antd'
import { SearchOutlined } from '@ant-design/icons'
import type { DataTableColumnFilterOption } from './types'

/** 后端联动的枚举列筛选（跨分页全库查询） */
export function ServerSelectFilterDropdown({
  title,
  options,
  value,
  onChange,
  close,
}: {
  title: string
  options: readonly DataTableColumnFilterOption[]
  value?: string | number
  onChange: (val: string | number | undefined) => void
  close: () => void
}) {
  const [kw, setKw] = useState('')
  const filtered = kw.trim()
    ? options.filter((o) => o.label.toLowerCase().includes(kw.trim().toLowerCase()))
    : options
  const selected = value === undefined || value === null ? '' : String(value)

  const handleChange = (raw: string) => {
    if (raw === '') {
      onChange(undefined)
      close()
      return
    }
    const matched = options.find((o) => String(o.value) === raw)
    onChange(matched ? matched.value : raw)
    close()
  }

  return (
    <div className="w-[216px] p-2" onKeyDown={(e) => e.stopPropagation()}>
      {options.length > 6 && (
        <div className="mb-1.5">
          <Input
            size="small"
            allowClear
            prefix={<SearchOutlined className="text-[var(--ant-color-text-tertiary)]" />}
            placeholder={`搜索${title}`}
            value={kw}
            onChange={(e) => setKw(e.target.value)}
          />
        </div>
      )}
      <div className="max-h-[220px] overflow-y-auto py-0.5">
        {filtered.length === 0 ? (
          <div className="py-3 text-center text-xs text-[var(--ant-color-text-tertiary)]">
            无匹配选项
          </div>
        ) : (
          <Radio.Group
            value={selected}
            onChange={(e) => handleChange(e.target.value as string)}
            className="flex w-full flex-col gap-1"
          >
            <Radio value="">全部</Radio>
            {filtered.map((opt) => (
              <Radio key={String(opt.value)} value={String(opt.value)}>
                <span className="block truncate">{opt.label}</span>
              </Radio>
            ))}
          </Radio.Group>
        )}
      </div>
      <div className="mt-1.5 flex items-center justify-between border-t border-[var(--ant-color-border-secondary)] pt-1.5">
        <span className="text-xs text-[var(--ant-color-text-tertiary)]">全库筛选</span>
        <Button
          type="link"
          size="small"
          disabled={value === undefined || value === ''}
          onClick={() => {
            onChange(undefined)
            setKw('')
            close()
          }}
        >
          重置
        </Button>
      </div>
    </div>
  )
}

/** 后端联动的文本列筛选（跨分页全库查询） */
export function ServerTextFilterDropdown({
  title,
  placeholder,
  value,
  onChange,
  close,
}: {
  title: string
  placeholder?: string
  value?: string | number
  onChange: (val: string | number | undefined) => void
  close: () => void
}) {
  const [draft, setDraft] = useState(() => (value !== undefined ? String(value) : ''))
  const [syncedValue, setSyncedValue] = useState(value)
  if (syncedValue !== value) {
    setSyncedValue(value)
    setDraft(value !== undefined ? String(value) : '')
  }

  const apply = () => {
    const trimmed = draft.trim()
    onChange(trimmed || undefined)
    close()
  }

  return (
    <div className="w-[228px] space-y-2 p-2.5" onKeyDown={(e) => e.stopPropagation()}>
      <Input
        size="small"
        allowClear
        placeholder={placeholder || `输入${title}（全库筛选）`}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onPressEnter={apply}
      />
      <div className="flex items-center justify-between">
        <span className="text-xs text-[var(--ant-color-text-tertiary)]">全库筛选</span>
        <div className="flex items-center gap-1.5">
          <Button
            size="small"
            onClick={() => {
              setDraft('')
              onChange(undefined)
              close()
            }}
          >
            重置
          </Button>
          <Button type="primary" size="small" icon={<SearchOutlined />} onClick={apply}>
            筛选
          </Button>
        </div>
      </div>
    </div>
  )
}

/** 本地列头关键字筛选（前端全量数据表的高基数列） */
export function LocalTextFilterDropdown({
  title,
  selectedKeys,
  setSelectedKeys,
  confirm,
  clearFilters,
}: {
  title: string
  selectedKeys: React.Key[]
  setSelectedKeys: (keys: React.Key[]) => void
  confirm: () => void
  clearFilters?: () => void
}) {
  return (
    <div className="w-[220px] space-y-2 p-2.5" onKeyDown={(e) => e.stopPropagation()}>
      <Input
        size="small"
        allowClear
        placeholder={`筛选${title}`}
        value={selectedKeys[0] ? String(selectedKeys[0]) : ''}
        onChange={(e) => setSelectedKeys(e.target.value ? [e.target.value] : [])}
        onPressEnter={() => confirm()}
      />
      <div className="flex items-center justify-end gap-1.5">
        <Button
          size="small"
          onClick={() => {
            clearFilters?.()
            confirm()
          }}
        >
          重置
        </Button>
        <Button type="primary" size="small" icon={<SearchOutlined />} onClick={() => confirm()}>
          筛选
        </Button>
      </div>
    </div>
  )
}