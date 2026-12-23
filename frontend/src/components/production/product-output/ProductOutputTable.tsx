'use client'

import type { ReactNode } from 'react'
import { Button, Space } from 'antd'
import type { TableProps } from 'antd'
import { DeleteOutlined, EditOutlined } from '@ant-design/icons'
import { DataTable, StatusBadge, type DataTableColumn } from '@/components/ui'
import dayjs from 'dayjs'
import { PRODUCT_OUTPUT_STATUS, productionStatusMeta } from '@/lib/production/status-map'
import type { ProductOutput } from '@/types/product-output'

interface Props {
  records: ProductOutput[]
  loading: boolean
  selectedRowKeys: React.Key[]
  onSelectedRowKeysChange: (keys: React.Key[]) => void
  page: number
  pageSize: number
  total: number
  onPageChange: (page: number, pageSize: number) => void
  onChange: NonNullable<TableProps<ProductOutput>['onChange']>
  onEdit: (record: ProductOutput) => void
  onDelete: (id: string) => void
  /** 批号搜索（受控） */
  search: {
    value: string
    onChange: (value: string) => void
    onSearch: () => void
    placeholder: string
  }
  /** 日期区间等额外筛选控件 */
  extraFilters: ReactNode
  /** 右侧主操作（新建/导入/同步/导出/撤销/批量删除） */
  toolbarExtra: ReactNode
}

/** 产量记录台账表（服务端分页/排序，跨页保留勾选） */
export function ProductOutputTable({
  records,
  loading,
  selectedRowKeys,
  onSelectedRowKeysChange,
  page,
  pageSize,
  total,
  onPageChange,
  onChange,
  onEdit,
  onDelete,
  search,
  extraFilters,
  toolbarExtra,
}: Props) {
  const columns: DataTableColumn<ProductOutput>[] = [
    {
      title: '批号',
      dataIndex: 'batch_no',
      key: 'batch_no',
      width: 150,
      mono: true,
      sorter: true,
    },
    {
      title: '生产日期',
      dataIndex: 'production_date',
      key: 'production_date',
      width: 120,
      mono: true,
      sorter: true,
      // 排序初值与首屏请求一致（B5 · D8）：箭头显示降序时，请求也带 production_date desc
      defaultSortOrder: 'descend',
      render: (date: string) => dayjs(date).format('YYYY-MM-DD'),
    },
    {
      title: '结束日期',
      dataIndex: 'end_date',
      key: 'end_date',
      width: 120,
      mono: true,
      sorter: true,
      render: (date: string | null) => (date ? dayjs(date).format('YYYY-MM-DD') : '-'),
    },
    {
      title: '生产状态',
      key: 'production_status',
      width: 110,
      render: (_, record) => {
        const meta = productionStatusMeta(
          PRODUCT_OUTPUT_STATUS,
          Number(record.weight) > 0 ? 'completed' : 'in_production',
        )
        return <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
      },
    },
    {
      title: '重量',
      dataIndex: 'weight',
      key: 'weight',
      width: 100,
      align: 'right',
      sorter: true,
      render: (weight: number, record) => `${weight} ${record.unit}`,
    },
    {
      title: '备注',
      dataIndex: 'notes',
      key: 'notes',
      ellipsis: true,
    },
    {
      title: '操作',
      key: 'actions',
      width: 180,
      fixed: 'right',
      render: (_, record) => (
        <Space size={4}>
          <Button type="link" size="small" icon={<EditOutlined />} onClick={() => onEdit(record)}>
            编辑
          </Button>
          <Button
            type="link"
            size="small"
            danger
            icon={<DeleteOutlined />}
            onClick={() => onDelete(record.id)}
          >
            删除
          </Button>
        </Space>
      ),
    },
  ]

  return (
    <DataTable<ProductOutput>
      tableId="production-product-output-records"
      columns={columns}
      dataSource={records}
      rowKey="id"
      loading={loading}
      serverSide
      keepSelectedAcrossPages
      rowSelection={{
        selectedRowKeys,
        onChange: (keys) => onSelectedRowKeysChange(keys),
      }}
      search={{
        value: search.value,
        onChange: search.onChange,
        onSearch: search.onSearch,
        placeholder: search.placeholder,
      }}
      extraFilters={extraFilters}
      toolbarExtra={toolbarExtra}
      onChange={onChange}
      pagination={{
        current: page,
        pageSize,
        total,
        showQuickJumper: true,
        onChange: (nextPage, nextPageSize) => onPageChange(nextPage, nextPageSize),
      }}
    />
  )
}