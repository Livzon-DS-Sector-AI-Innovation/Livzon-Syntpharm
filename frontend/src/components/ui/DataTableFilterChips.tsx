'use client'

import { Flex, Tag, Typography } from 'antd'

export interface DataTableFilterChip {
  key: string
  title: string
  valueLabel: string
  clear: () => void
}

export interface DataTableFilterChipsProps {
  chips: DataTableFilterChip[]
  /** 传入时优先整体重置（含声明式筛选条），否则逐个清除列筛选 */
  onResetAll?: () => void
}

/**
 * DataTable 列头筛选的「已生效条件」标签行（Ant Design Tag 原生形态）。
 */
export function DataTableFilterChips({ chips, onResetAll }: DataTableFilterChipsProps) {
  if (chips.length === 0) return null

  return (
    <Flex wrap align="center" gap={6} style={{ marginTop: 8 }}>
      <Typography.Text type="secondary">已按列筛选：</Typography.Text>
      {chips.map((chip) => (
        <Tag key={chip.key} closable color="processing" onClose={chip.clear}>
          {chip.title}: {chip.valueLabel}
        </Tag>
      ))}
      <Typography.Link
        onClick={() => {
          if (onResetAll) {
            onResetAll()
          } else {
            chips.forEach((chip) => chip.clear())
          }
        }}
      >
        清除全部
      </Typography.Link>
    </Flex>
  )
}