'use client'

import type { ReactNode } from 'react'
import { Button, Checkbox, Divider, Popover, Tooltip, Typography } from 'antd'
import { ReloadOutlined, SettingOutlined } from '@ant-design/icons'

export interface DataTableToolbarColumn {
  key: string
  title: string
}

export interface DataTableToolbarProps {
  /** 左侧业务主操作（新建 / 导出等） */
  toolbarExtra?: ReactNode
  onRefresh?: () => void
  loading?: boolean
  showTools: boolean
  configurableColumns: DataTableToolbarColumn[]
  hiddenKeys: Set<string>
  onToggleColumn: (key: string, visible: boolean) => void
  onResetColumns: () => void
}

/**
 * DataTable 右上角工具条：刷新、列显隐（Ant Design 原生控件）。
 */
export function DataTableToolbar({
  toolbarExtra,
  onRefresh,
  loading,
  showTools,
  configurableColumns,
  hiddenKeys,
  onToggleColumn,
  onResetColumns,
}: DataTableToolbarProps) {
  return (
    <div className="flex items-center gap-2">
      {toolbarExtra}
      {onRefresh && (
        <Tooltip title="刷新">
          <Button
            icon={<ReloadOutlined spin={Boolean(loading)} />}
            onClick={onRefresh}
            aria-label="刷新列表"
          />
        </Tooltip>
      )}
      {showTools && configurableColumns.length > 1 && (
        <Popover
          trigger="click"
          placement="bottomRight"
          content={
            <div className="w-[188px] space-y-2">
              <div className="flex items-center justify-between">
                <Typography.Text strong>列显示</Typography.Text>
                <Typography.Link onClick={onResetColumns}>重置</Typography.Link>
              </div>
              <Divider style={{ margin: '4px 0' }} />
              <div className="flex max-h-[240px] flex-col gap-1.5 overflow-y-auto py-0.5">
                {configurableColumns.map((col) => (
                  <Checkbox
                    key={col.key}
                    checked={!hiddenKeys.has(col.key)}
                    onChange={(e) => onToggleColumn(col.key, e.target.checked)}
                  >
                    {col.title}
                  </Checkbox>
                ))}
              </div>
            </div>
          }
        >
          <Tooltip title="列设置">
            <Button icon={<SettingOutlined />} aria-label="列设置" />
          </Tooltip>
        </Popover>
      )}
    </div>
  )
}