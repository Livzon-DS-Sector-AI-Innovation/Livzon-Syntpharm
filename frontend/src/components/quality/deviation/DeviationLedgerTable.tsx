'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import { useState,
  useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Alert,
  AutoComplete,
  Button,
  Empty,
  Input,
  Modal,
  Select,
  Space,
  Tag,
  Tooltip,
} from 'antd'
import { DeleteOutlined, EyeOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons'
import {
  DataTable,
  PageContainer,
  PageHeader,
  type DataTableColumn,
} from '@/components/ui'
import { batchUpdateDeviationStatus, deleteDeviationLedger } from '@/actions/quality'
import type {
  DeviationLedgerFilters,
  DeviationLedgerItem,
  DeviationLedgerOption,
} from '@/types/quality'
import {
  DEVIATION_LEDGER_PATH,
  DEVIATION_LEVEL_COLORS,
  DEVIATION_REASON_CATEGORIES,
  DEVIATION_STATUS_COLORS,
  deviationDetailPath,
} from './constants'
import { PersonInline } from './PersonInline'

/** 批量更新只开放「作废 / 退回待AI分析」两个管理动作，避免绕过审核流 */
const BATCH_TARGET_STATUSES = ['cancelled', 'pending_ai_analysis']

/**
 * 列宽策略：表格按容器宽度自适应（auto layout）。
 * - 偏差名称列有默认宽度，随页面压缩到最小值后不再缩，文字在列宽内换行；
 * - 其余列以内容宽度为下限（单元格 nowrap），保证内容完整不截断；
 * - 所有列任何宽度都不隐藏；容器小于列最小宽度之和时由 `scroll.x` 出横向滚动条。
 */
const nowrapCell = () => ({ style: { whiteSpace: 'nowrap' as const } })

interface DeviationLedgerTableProps {
  items: DeviationLedgerItem[]
  total: number
  page: number
  pageSize: number
  /** 当前生效筛选（来自 URL），用于回填控件 */
  filters: DeviationLedgerFilters
  departmentOptions: DeviationLedgerOption[]
  statusOptions: DeviationLedgerOption[]
  /** 后端取数失败时的提示，已渲染为告警条 */
  loadError?: string | null
}

interface FilterDraft {
  title?: string
  reasonCategory?: string
  status?: string
  department?: string
}

function draftFromFilters(filters: DeviationLedgerFilters): FilterDraft {
  return {
    title: filters.title ?? undefined,
    reasonCategory: filters.reason_category ?? undefined,
    status: filters.status ?? undefined,
    department: filters.department ?? undefined,
  }
}

/** 原因分类候选：QA 审核改为自由填写后，这些值只作为筛选输入时的提示 */
const REASON_CATEGORY_OPTIONS = DEVIATION_REASON_CATEGORIES.map((value) => ({ value, label: value }))

export function DeviationLedgerTable({
  items,
  total,
  page,
  pageSize,
  filters,
  departmentOptions,
  statusOptions,
  loadError = null,
}: DeviationLedgerTableProps) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [draft, setDraft] = useState<FilterDraft>(() => draftFromFilters(filters))
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [batchStatus, setBatchStatus] = useState<string | undefined>(undefined)
  const [batchPending, setBatchPending] = useState(false)
  const { message, modal } = useAppError()

  // 浏览器前进/后退会换掉 URL：把控件回填成当前 URL 的条件
  const filterSignature = JSON.stringify(filters)
  const [syncedSignature, setSyncedSignature] = useState(filterSignature)
  if (syncedSignature !== filterSignature) {
    setSyncedSignature(filterSignature)
    setDraft(draftFromFilters(filters))
  }

  const buildQuery = (patch: Record<string, string | number | undefined>) => {
    const params = new URLSearchParams()
    const merged: Record<string, string | number | undefined> = {
      title: filters.title ?? undefined,
      reason_category: filters.reason_category ?? undefined,
      status: filters.status ?? undefined,
      department: filters.department ?? undefined,
      page: 1,
      page_size: pageSize,
      ...patch,
    }
    Object.entries(merged).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') {
        params.set(key, String(value))
      }
    })
    return `${DEVIATION_LEDGER_PATH}?${params.toString()}`
  }

  const navigate = (url: string) => {
    startTransition(() => {
      router.push(url)
    })
  }

  const handleSearch = () => {
    navigate(
      buildQuery({
        title: draft.title,
        reason_category: draft.reasonCategory,
        status: draft.status,
        department: draft.department,
        page: 1,
      }),
    )
  }

  const handleReset = () => {
    setDraft({})
    navigate(DEVIATION_LEDGER_PATH)
  }

  const statusLabelOf = (value: string): string =>
    statusOptions.find((item) => item.value === value)?.label ?? value

  const submitBatchStatus = async (ids: string[], targetStatus: string, clearSelection: () => void) => {
    setBatchPending(true)
    const result = await batchUpdateDeviationStatus({ ids, status: targetStatus })
    setBatchPending(false)
    if (result.code === 200) {
      message.success(`已更新 ${result.data?.updated ?? ids.length} 条`)
      clearSelection()
      setBatchStatus(undefined)
      router.refresh()
    } else {
      message.error(formatError(result))
    }
  }

  const handleBatchUpdate = (records: DeviationLedgerItem[], clearSelection: () => void) => {
    const ids = records.map((r) => r.id)
    if (ids.length === 0) {
      message.warning('请先勾选要更新的偏差')
      return
    }
    if (!batchStatus) {
      message.warning('请选择目标状态')
      return
    }
    modal.confirm({
      title: `确认将 ${ids.length} 条偏差状态改为「${statusLabelOf(batchStatus)}」？`,
      content: '批量状态更新不经审核流程，请确认所选记录无误。',
      okText: '确认更新',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: () => submitBatchStatus(ids, batchStatus, clearSelection),
    })
  }

  const [deleteTarget, setDeleteTarget] = useState<DeviationLedgerItem | null>(null)
  const [deleteReason, setDeleteReason] = useState('')
  const [deleting, setDeleting] = useState(false)

  const handleDelete = async () => {
    if (!deleteTarget) return
    const reason = deleteReason.trim()
    if (reason.length < 4) {
      message.warning('请填写删除原因（不少于 4 个字）')
      return
    }
    setDeleting(true)
    const result = await deleteDeviationLedger(deleteTarget.id, reason)
    setDeleting(false)
    if (result.code === 200) {
      message.success('偏差已删除')
      setSelectedKeys((prev) => prev.filter((key) => key !== deleteTarget.id))
      setDeleteTarget(null)
      setDeleteReason('')
      router.refresh()
    } else {
      message.error(formatError(result))
    }
  }

  const columns: DataTableColumn<DeviationLedgerItem>[] = [
    {
      title: '序号',
      key: 'index',
      align: 'center',
      sortable: false,
      filterable: false,
      width: 64,
      onCell: nowrapCell,
      render: (_: unknown, __: DeviationLedgerItem, index: number) => (
        <span className="whitespace-nowrap tabular-nums text-[13px] text-[var(--color-slate)]">
          {(page - 1) * pageSize + index + 1}
        </span>
      ),
    },
    {
      title: '偏差名称',
      dataIndex: 'title',
      key: 'title',
      width: 240,
      onCell: () => ({ style: { minWidth: 140, maxWidth: 280 } }),
      render: (value: string, row) => (
        <Tooltip title={value} placement="topLeft">
          <Link
            href={deviationDetailPath(row.id)}
            className="line-clamp-2 max-w-full break-words text-[13px] font-medium leading-5 text-[var(--brand-primary)] hover:underline"
          >
            {value}
          </Link>
        </Tooltip>
      ),
    },
    {
      title: '发生部门',
      dataIndex: 'department',
      key: 'department',
      columnFilter: {
        type: 'select',
        options: departmentOptions.map((item) => ({ value: item.value, label: item.label })),
        value: draft.department,
        onChange: (value) => {
          const val = value !== undefined ? String(value) : undefined
          setDraft((prev) => ({ ...prev, department: val }))
          navigate(
            buildQuery({
              title: draft.title,
              reason_category: draft.reasonCategory,
              status: draft.status,
              department: val,
              page: 1,
            }),
          )
        },
      },
      onCell: nowrapCell,
      render: (value: string) => <span className="whitespace-nowrap">{value}</span>,
    },
    {
      title: '发现日期',
      dataIndex: 'discovery_date',
      key: 'discovery_date',
      mono: true,
      onCell: nowrapCell,
      render: (value: string | null) => <span className="whitespace-nowrap">{value || '—'}</span>,
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      filterLabel: (v) => statusLabelOf(v),
      columnFilter: {
        type: 'select',
        options: statusOptions.map((item) => ({ value: item.value, label: item.label })),
        value: draft.status,
        onChange: (value) => {
          const val = value !== undefined ? String(value) : undefined
          setDraft((prev) => ({ ...prev, status: val }))
          navigate(
            buildQuery({
              title: draft.title,
              reason_category: draft.reasonCategory,
              status: val,
              department: draft.department,
              page: 1,
            }),
          )
        },
      },
      onCell: nowrapCell,
      render: (_: string, row) => {
        const handlers = (row.current_handlers ?? []).filter((person) => Boolean(person.name))
        const visibleHandlers = handlers.slice(0, 2)
        const restHandlerNames = handlers.slice(2).map((person) => person.name as string)
        const handlerFallback = handlers.length === 0 ? row.current_handler : null
        return (
          <div className="flex min-w-[180px] flex-col gap-0.5">
            <div className="flex min-w-0 items-center gap-1.5 whitespace-nowrap text-[12px] leading-4">
              <Tag color={DEVIATION_STATUS_COLORS[row.status] ?? 'default'}>{row.status_label}</Tag>
              {row.is_overdue && (
                <span className="shrink-0 text-[var(--color-error)]">超期 {row.overdue_days} 天</span>
              )}
              {row.is_overdue && row.returned_step_label && (
                <span className="shrink-0 text-[var(--color-stone)]">·</span>
              )}
              {row.returned_step_label && (
                <Tooltip title={`退回：${row.returned_step_label}`}>
                  <span className="min-w-0 text-[var(--color-error)]">退回：{row.returned_step_label}</span>
                </Tooltip>
              )}
            </div>
            <div className="flex min-w-0 items-center gap-2 whitespace-nowrap">
              {(visibleHandlers.length > 0 || handlerFallback) && (
                <span className="shrink-0 text-[12px] text-[var(--color-stone)]">处理人：</span>
              )}
              {visibleHandlers.map((person, index) => (
                <PersonInline
                  key={person.id ?? `${person.name}-${index}`}
                  person={person}
                  avatarSize={18}
                />
              ))}
              {restHandlerNames.length > 0 && (
                <Tooltip title={`处理人：${handlers.map((person) => person.name).join('、')}`}>
                  <span className="text-[12px] text-[var(--color-stone)]">+{restHandlerNames.length}</span>
                </Tooltip>
              )}
              {handlerFallback && (
                <span className="truncate text-[12px] text-[var(--color-stone)]">{handlerFallback}</span>
              )}
            </div>
          </div>
        )
      },
    },
    {
      title: '分级',
      dataIndex: 'deviation_level',
      key: 'deviation_level',
      onCell: nowrapCell,
      render: (_: string | null, row) =>
        row.deviation_level ? (
          <Tag color={DEVIATION_LEVEL_COLORS[row.deviation_level] ?? 'default'}>{row.level_label}</Tag>
        ) : (
          <span className="text-[var(--color-stone)]">—</span>
        ),
    },
    {
      title: '上报人',
      dataIndex: 'reporter_name',
      key: 'reporter_name',
      onCell: nowrapCell,
      render: (_: string | null, row) =>
        row.reporter?.name ? (
          <PersonInline person={row.reporter} avatarSize={22} />
        ) : (
          <span className="whitespace-nowrap">{row.reporter_name || '—'}</span>
        ),
    },
    {
      title: '调查人',
      dataIndex: 'handler_names',
      key: 'handler_names',
      filterable: false,
      onCell: nowrapCell,
      render: (value: string[], row) => {
        const people = (row.handlers ?? []).filter((person) => Boolean(person.name))
        if (people.length > 0) {
          return (
            <span className="flex items-center gap-2 whitespace-nowrap">
              {people.map((person, index) => (
                <PersonInline
                  key={person.id ?? `${person.name}-${index}`}
                  person={person}
                  avatarSize={22}
                />
              ))}
            </span>
          )
        }
        return value.length > 0 ? (
          <span className="whitespace-nowrap">{value.join('、')}</span>
        ) : (
          '—'
        )
      },
    },
  ]

  return (
    <PageContainer variant="list">
      <PageHeader
        title="偏差台账"
        breadcrumbs={[
          { label: '质量管理', href: '/quality' },
          { label: '偏差管理', href: '/quality/deviation' },
          { label: '偏差台账' },
        ]}
        actions={
          <Link href="/quality/deviation/new">
            <Button type="primary" icon={<PlusOutlined />}>
              新建偏差
            </Button>
          </Link>
        }
      />

      {loadError && <Alert type="warning" showIcon title="台账数据加载失败" description={loadError} />}

      <DataTable<DeviationLedgerItem>
        tableId="quality-deviation-ledger"
        rowKey="id"
        columns={columns}
        dataSource={items}
        loading={isPending}
        columnFilterMode="manual"
        search={{
          value: draft.title ?? '',
          onChange: (val) => setDraft((prev) => ({ ...prev, title: val || undefined })),
          onSearch: () => handleSearch(),
          placeholder: '搜索偏差名称…',
        }}
        extraFilters={
          <Space size="small" wrap>
            <AutoComplete
              allowClear
              placeholder="原因分类"
              className="w-[160px]"
              value={draft.reasonCategory}
              options={REASON_CATEGORY_OPTIONS}
              onChange={(value) => setDraft((prev) => ({ ...prev, reasonCategory: value || undefined }))}
            />
            <Button type="primary" icon={<SearchOutlined />} loading={isPending} onClick={handleSearch}>
              查询
            </Button>
          </Space>
        }
        onResetFilters={handleReset}
        onRefresh={() => router.refresh()}
        rowSelection={{
          selectedRowKeys: selectedKeys,
          preserveSelectedRowKeys: true,
          onChange: (keys) => setSelectedKeys(keys.map((key) => String(key))),
        }}
        selectable
        renderSingleActions={(row) => (
          <>
            <Button
              size="small"
              type="primary"
              icon={<EyeOutlined />}
              onClick={() => router.push(deviationDetailPath(row.id))}
            >
              查看详情
            </Button>
            {row.can_delete && (
              <Button
                size="small"
                danger
                icon={<DeleteOutlined />}
                onClick={() => {
                  setDeleteTarget(row)
                  setDeleteReason('')
                }}
              >
                删除
              </Button>
            )}
          </>
        )}
        renderSelectionActions={(records, { clearSelection }) => (
          <Space size="small" wrap>
            <Select
              size="small"
              placeholder="目标状态"
              className="w-[144px]"
              value={batchStatus}
              options={BATCH_TARGET_STATUSES.map((value) => ({ value, label: statusLabelOf(value) }))}
              onChange={(value) => setBatchStatus(value)}
            />
            <Button
              size="small"
              danger
              loading={batchPending}
              onClick={() => handleBatchUpdate(records, clearSelection)}
            >
              {records.length === 1 ? '更新状态' : `批量更新状态 (${records.length})`}
            </Button>
          </Space>
        )}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无偏差记录" /> }}
        pagination={{
          current: page,
          pageSize,
          total,
          pageSizeOptions: ['10', '20', '50', '100'],
          showQuickJumper: true,
          onChange: (nextPage, nextPageSize) =>
            navigate(buildQuery({ page: nextPage, page_size: nextPageSize })),
        }}
      />
      <Modal
        open={deleteTarget !== null}
        title="删除偏差"
        okText="确认删除"
        cancelText="取消"
        okButtonProps={{ danger: true, loading: deleting }}
        onOk={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      >
        <div className="space-y-3">
          <p className="text-[13px] text-[var(--color-slate,#5d5b54)]">
            将删除「{deleteTarget?.display_code} {deleteTarget?.title}」。删除后不再出现在台账中（软删除，
            数据仍可追溯），删除人与原因会记入审计日志。
          </p>
          <Input.TextArea
            rows={3}
            maxLength={200}
            showCount
            value={deleteReason}
            placeholder="请填写删除原因（不少于 4 个字）"
            onChange={(event) => setDeleteReason(event.target.value)}
          />
        </div>
      </Modal>
    </PageContainer>
  )
}