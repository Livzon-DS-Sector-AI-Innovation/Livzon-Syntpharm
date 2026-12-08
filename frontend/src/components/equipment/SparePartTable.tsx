'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { useCallback, useState } from 'react'
import { Badge, Button } from 'antd'
import {
  DeleteOutlined,
  EditOutlined,
  ImportOutlined,
  PlusOutlined,
  WarningOutlined,
} from '@ant-design/icons'
import { SparePart } from '@/types/equipment/generated-bridge'
import { useEquipmentStore } from '@/stores/equipment'
import { deleteSparePart } from '@/actions/equipment'
import { DataTable, StatusBadge, type DataTableColumn } from '@/components/ui'

interface Props {
  onRefresh?: () => void
}

export function SparePartTable({ onRefresh }: Props) {
  const { message, modal } = useAppError()
  const {
    spareParts,
    sparePartTotal,
    sparePartPage,
    sparePartPageSize,
    sparePartLoading,
    sparePartKeyword,
    setSparePartPage,
    setSparePartPageSize,
    setSparePartKeyword,
    openSparePartDrawer,
    openStockInboundDrawer,
    stockWarnings,
  } = useEquipmentStore()
  const [searchInput, setSearchInput] = useState(sparePartKeyword || '')

  const handleDeleteItems = useCallback(
    (records: SparePart[], clearSelection: () => void) => {
      if (records.length === 0) return
      modal.confirm({
        title: records.length === 1 ? '确认删除' : `确认批量删除 ${records.length} 项备件？`,
        content:
          records.length === 1
            ? `确定要删除备件「${records[0].name}」吗？`
            : `确定要删除选中的 ${records.length} 项备件吗？`,
        okText: '确认',
        cancelText: '取消',
        okButtonProps: { danger: true },
        onOk: async () => {
          let ok = 0
          let fail = 0
          for (const item of records) {
            try {
              await deleteSparePart(item.id)
              ok++
            } catch {
              fail++
            }
          }
          if (fail === 0) message.success(`成功删除 ${ok} 项备件`)
          else message.warning(`删除完成：${ok} 成功，${fail} 失败`)
          clearSelection()
          onRefresh?.()
        },
      })
    },
    [modal, message, onRefresh],
  )

  const columns: DataTableColumn<SparePart>[] = [
    { title: '编码', dataIndex: 'code', key: 'code', width: 120, mono: true },
    { title: '名称', dataIndex: 'name', key: 'name', width: 160, ellipsis: true },
    {
      title: '规格型号',
      dataIndex: 'specification',
      key: 'specification',
      width: 150,
      ellipsis: true,
      render: (t: string | null) => t || '—',
    },
    { title: '单位', dataIndex: 'unit', key: 'unit', width: 80 },
    {
      title: '分类',
      dataIndex: 'category',
      key: 'category',
      width: 110,
      render: (t: string | null) => t || '—',
    },
    {
      title: '默认供应商',
      dataIndex: 'default_supplier',
      key: 'default_supplier',
      width: 140,
      ellipsis: true,
      render: (t: string | null) => t || '—',
    },
    {
      title: '单价',
      dataIndex: 'unit_price',
      key: 'unit_price',
      width: 100,
      align: 'right',
      mono: true,
      render: (p: number | null) => (p != null ? `¥${p.toFixed(2)}` : '—'),
    },
    {
      title: '库存数量',
      dataIndex: 'current_qty',
      key: 'current_qty',
      width: 104,
      align: 'right',
      mono: true,
      render: (qty: number, r) => {
        const low = qty <= (r.min_qty ?? 0)
        return (
          <span className={low ? 'font-semibold text-[var(--status-danger)]' : 'text-[var(--text-primary)]'}>
            {qty}
          </span>
        )
      },
    },
    {
      title: '状态',
      dataIndex: 'is_active',
      key: 'is_active',
      width: 90,
      filterLabel: (v) => (v === 'true' ? '启用' : '停用'),
      render: (v: boolean) => (
        <StatusBadge tone={v ? 'success' : 'neutral'}>{v ? '启用' : '停用'}</StatusBadge>
      ),
    },
  ]

  return (
    <DataTable<SparePart>
      tableId="equipment-spare-parts"
      columns={columns}
      dataSource={spareParts}
      rowKey="id"
      defaultDensity="small"
      columnFilterMode="manual"
      loading={sparePartLoading}
      onRefresh={onRefresh}
      search={{
        value: searchInput,
        onChange: (val) => {
          setSearchInput(val)
          if (!val) setSparePartKeyword('')
        },
        onSearch: (val) => setSparePartKeyword(val.trim()),
        placeholder: '搜索备件名称 / 编码',
      }}
      onResetFilters={() => {
        setSearchInput('')
        setSparePartKeyword('')
      }}
      extraFilters={
        stockWarnings.length > 0 ? (
          <Badge count={stockWarnings.length} offset={[-4, 0]}>
            <Button icon={<WarningOutlined />} className="!border-[var(--status-warning)] !text-[var(--status-warning)]">
              库存预警
            </Button>
          </Badge>
        ) : undefined
      }
      toolbarExtra={
        <Button type="primary" icon={<PlusOutlined />} onClick={() => openSparePartDrawer()}>
          新建备件
        </Button>
      }
      selectable
      renderSingleActions={(record, { clearSelection }) => (
        <>
          <Button
            size="small"
            type="primary"
            icon={<ImportOutlined />}
            onClick={() => openStockInboundDrawer(record.id)}
          >
            入库
          </Button>
          <Button
            size="small"
            icon={<EditOutlined />}
            onClick={() => openSparePartDrawer(record)}
          >
            编辑
          </Button>
          <Button
            size="small"
            danger
            icon={<DeleteOutlined />}
            onClick={() => handleDeleteItems([record], clearSelection)}
          >
            删除
          </Button>
        </>
      )}
      renderBatchActions={(records, { clearSelection }) => (
        <Button
          size="small"
          danger
          icon={<DeleteOutlined />}
          onClick={() => handleDeleteItems(records, clearSelection)}
        >
          批量删除 ({records.length})
        </Button>
      )}
      pagination={{
        current: sparePartPage,
        pageSize: sparePartPageSize,
        total: sparePartTotal,
        showQuickJumper: true,
        onChange: (p, s) => {
          if (s !== sparePartPageSize) {
            setSparePartPageSize(s)
          } else {
            setSparePartPage(p)
          }
        },
      }}
    />
  )
}
