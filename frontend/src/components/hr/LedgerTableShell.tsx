'use client'

import { useState, type ReactNode } from 'react'
import { Button } from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import {
  DataTable,
  PageContainer,
  PageHeader,
  StatusBadge,
  type DataTableColumn,
  type DataTableSelectionHelpers,
} from '@/components/ui'

interface LedgerTableShellProps<T extends { id: string }> {
  tableId?: string
  title: string
  total: number
  keywordPlaceholder: string
  onKeywordChange: (value: string) => void
  onResetFilters?: () => void
  onRefresh?: () => void
  columns: DataTableColumn<T>[]
  records: T[]
  loading: boolean
  page: number
  pageSize: number
  onPageChange: (page: number, pageSize: number) => void
  scrollX?: number
  onCreate: () => void
  renderSingleActions?: (record: T, helpers: DataTableSelectionHelpers) => ReactNode
  renderBatchActions?: (records: T[], helpers: DataTableSelectionHelpers) => ReactNode
  children?: ReactNode
}

/** Shared chrome for the 入职/离职 ledger tables. */
export default function LedgerTableShell<T extends { id: string }>({
  tableId,
  title,
  total,
  keywordPlaceholder,
  onKeywordChange,
  onResetFilters,
  onRefresh,
  columns,
  records,
  loading,
  page,
  pageSize,
  onPageChange,
  scrollX = 1040,
  onCreate,
  renderSingleActions,
  renderBatchActions,
  children,
}: LedgerTableShellProps<T>) {
  const [searchInput, setSearchInput] = useState('')

  return (
    <PageContainer variant="list">
      <PageHeader
        title={title}
        badge={
          <StatusBadge tone="neutral" hideDot>
            共 {total} 条
          </StatusBadge>
        }
        actions={
          <Button type="primary" icon={<PlusOutlined />} onClick={onCreate}>
            新建
          </Button>
        }
      />

      <DataTable<T>
        tableId={tableId}
        columns={columns}
        dataSource={records}
        rowKey="id"
        loading={loading}
        defaultDensity="small"
        columnFilterMode="manual"
        onRefresh={onRefresh}
        search={{
          value: searchInput,
          onChange: (val) => {
            setSearchInput(val)
            if (!val) onKeywordChange('')
          },
          onSearch: (val) => onKeywordChange(val.trim()),
          placeholder: keywordPlaceholder,
        }}
        onResetFilters={() => {
          setSearchInput('')
          onKeywordChange('')
          onResetFilters?.()
        }}
        selectable
        renderSingleActions={renderSingleActions}
        renderBatchActions={renderBatchActions}
        pagination={{
          current: page,
          pageSize,
          total,
          showQuickJumper: true,
          onChange: onPageChange,
        }}
        scroll={{ x: scrollX }}
      />

      {children}
    </PageContainer>
  )
}
