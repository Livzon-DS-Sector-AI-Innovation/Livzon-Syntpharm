'use client'

import { createContext, useContext, useState, type ReactNode } from 'react'
import { Button, Checkbox, Popover, Space } from 'antd'
import { SettingOutlined } from '@ant-design/icons'

import { ALL_KEYS, COLUMN_OPTIONS, COMPACT_KEYS } from './inboundColumns'

interface InboundColumnsContextValue {
  visibleKeys: string[]
  setVisibleKeys: (keys: string[]) => void
}

const InboundColumnsContext = createContext<InboundColumnsContextValue | null>(null)

/**
 * 可见列状态提升到页面级：工具栏（筛选上方）与表格分处两层 DOM，
 * 用 Provider 共享，避免把筛选塞进表格组件。
 */
export function InboundColumnsProvider({ children }: { children: ReactNode }) {
  const [visibleKeys, setVisibleKeys] = useState<string[]>(ALL_KEYS)
  return (
    <InboundColumnsContext.Provider value={{ visibleKeys, setVisibleKeys }}>
      {children}
    </InboundColumnsContext.Provider>
  )
}

export function useInboundVisibleColumns(): InboundColumnsContextValue {
  const context = useContext(InboundColumnsContext)
  if (!context) {
    throw new Error('useInboundVisibleColumns 必须在 InboundColumnsProvider 内使用')
  }
  return context
}

/** 列设置入口；inline=true 时嵌入筛选栏右侧，否则独立右对齐一行 */
export function InboundColumnSetting({ inline = false }: { inline?: boolean }) {
  const { visibleKeys, setVisibleKeys } = useInboundVisibleColumns()

  const content = (
    <div className="w-56">
      <Space className="mb-2">
        <Button size="small" onClick={() => setVisibleKeys(ALL_KEYS)}>
          全部显示
        </Button>
        <Button size="small" onClick={() => setVisibleKeys(COMPACT_KEYS)}>
          精简视图
        </Button>
      </Space>
      <Checkbox.Group
        className="flex flex-col gap-1"
        value={visibleKeys}
        onChange={(values) => setVisibleKeys(values.map(String))}
        options={COLUMN_OPTIONS}
      />
    </div>
  )

  const trigger = (
    <Popover content={content} title="显示列" trigger="click" placement="bottomRight">
      <Button size={inline ? 'middle' : 'small'} icon={<SettingOutlined />}>
        列设置（{visibleKeys.length}/{ALL_KEYS.length}）
      </Button>
    </Popover>
  )

  if (inline) {
    return trigger
  }

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {trigger}
    </div>
  )
}