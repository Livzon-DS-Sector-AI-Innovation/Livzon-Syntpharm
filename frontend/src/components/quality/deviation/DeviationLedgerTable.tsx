'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import { useState,
  useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Alert,
  AutoComplete,
  Breadcrumb,
  Button,
  Empty,
  Grid,
  Input,
  Modal,
  Select,
  Space,
  Table,
  Tag,
  Tooltip,
} from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { DeleteOutlined, PlusOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons'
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
 * 列宽策略：不给列写死 px，交给 `scroll.x = 'max-content'` 按内容自适应。
 * 注意 rc-table 只要任一列配置 `ellipsis`（或固定列 + 数字 scroll.x）就会强制
 * `table-layout: fixed`、按 px 死板分配导致截断；因此这里不配 ellipsis，
 * 只对超长文本列用 CSS max-width + truncate 兜底。
 */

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
    title: filters.title,
    reasonCategory: filters.reason_category,
    status: filters.status,
    department: filters.department,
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
      title: filters.title,
      reason_category: filters.reason_category,
      status: filters.status,
      department: filters.department,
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

  const submitBatchStatus = async (targetStatus: string) => {
    setBatchPending(true)
    const result = await batchUpdateDeviationStatus({ ids: selectedKeys, status: targetStatus })
    setBatchPending(false)
    if (result.code === 200) {
      message.success(`已更新 ${result.data?.updated ?? selectedKeys.length} 条`)
      setSelectedKeys([])
      setBatchStatus(undefined)
      router.refresh()
    } else {
      message.error(formatError(result))
    }
  }

  const handleBatchUpdate = () => {
    if (selectedKeys.length === 0) {
      message.warning('请先勾选要更新的偏差')
      return
    }
    if (!batchStatus) {
      message.warning('请选择目标状态')
      return
    }
    modal.confirm({
      title: `确认将 ${selectedKeys.length} 条偏差状态改为「${statusLabelOf(batchStatus)}」？`,
      content: '批量状态更新不经审核流程，请确认所选记录无误。',
      okText: '确认更新',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: () => submitBatchStatus(batchStatus),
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

  const screens = Grid.useBreakpoint()

  const columns: ColumnsType<DeviationLedgerItem> = [
    {
      title: '序号',
      key: 'index',
      align: 'center',
      responsive: ['sm'],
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
      render: (value: string, row) => (
        <Link
          href={deviationDetailPath(row.id)}
          className="block max-w-[420px] truncate text-[13px] leading-5 text-[var(--color-ink)] hover:text-[var(--color-primary)]"
          title={value}
        >
          {value}
        </Link>
      ),
    },
    {
      title: '发生部门',
      dataIndex: 'department',
      key: 'department',
      responsive: ['lg'],
      render: (value: string) => (
        <span className="block max-w-[180px] truncate" title={value}>
          {value}
        </span>
      ),
    },
    {
      title: '发现日期',
      dataIndex: 'discovery_date',
      key: 'discovery_date',
      responsive: ['lg'],
      render: (value: string | null) => <span className="whitespace-nowrap">{value || '-'}</span>,
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      render: (_: string, row) => {
        // 状态列固定两行：首行「状态 + 超期 + 退回信息」，次行当前处理人（头像+姓名）
        const handlers = (row.current_handlers ?? []).filter((person) => Boolean(person.name))
        const visibleHandlers = handlers.slice(0, 2)
        const restHandlerNames = handlers.slice(2).map((person) => person.name as string)
        const handlerFallback = handlers.length === 0 ? row.current_handler : null
        return (
          <div className="flex h-[47px] w-max min-w-[180px] flex-col justify-center gap-0.5">
            <div className="flex min-w-0 items-center gap-1.5 whitespace-nowrap text-[12px] leading-4">
              <Tag color={DEVIATION_STATUS_COLORS[row.status] ?? 'default'}>{row.status_label}</Tag>
              {row.is_overdue && (
                <span className="shrink-0 text-[var(--color-error)]">超期 {row.overdue_days} 天</span>
              )}
              {row.is_overdue && row.returned_step_label && (
                <span className="shrink-0 text-[var(--color-stone)]">·</span>
              )}
              {row.returned_step_label && (
                <Tooltip title={`已退回至：${row.returned_step_label}`}>
                  <span className="min-w-0 max-w-[180px] truncate text-[var(--color-error)]">
                    已退回至：{row.returned_step_label}
                  </span>
                </Tooltip>
              )}
            </div>
            <div className="flex min-w-0 items-center gap-2 whitespace-nowrap">
              {(visibleHandlers.length > 0 || handlerFallback) && (
                <span className="shrink-0 text-[12px] text-[var(--color-stone)]">节点处理人：</span>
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
      responsive: ['lg'],
      render: (_: string | null, row) =>
        row.deviation_level ? (
          <Tag color={DEVIATION_LEVEL_COLORS[row.deviation_level] ?? 'default'}>{row.level_label}</Tag>
        ) : (
          <span className="text-[var(--color-stone)]">-</span>
        ),
    },
    {
      title: '上报人',
      dataIndex: 'reporter_name',
      key: 'reporter_name',
      responsive: ['xl'],
      render: (_: string | null, row) =>
        row.reporter?.name ? (
          <PersonInline person={row.reporter} avatarSize={22} />
        ) : (
          <span className="whitespace-nowrap">{row.reporter_name || '-'}</span>
        ),
    },
    {
      title: '调查人',
      dataIndex: 'handler_names',
      key: 'handler_names',
      responsive: ['xl'],
      render: (value: string[], row) => {
        const people = (row.handlers ?? []).filter((person) => Boolean(person.name))
        if (people.length > 0) {
          const visible = people.slice(0, 2)
          const rest = people.slice(2)
          return (
            <span className="flex items-center gap-2 whitespace-nowrap">
              {visible.map((person, index) => (
                <PersonInline
                  key={person.id ?? `${person.name}-${index}`}
                  person={person}
                  avatarSize={22}
                />
              ))}
              {rest.length > 0 && (
                <Tooltip title={people.map((person) => person.name).join('、')}>
                  <span className="text-[12px] text-[var(--color-stone)]">+{rest.length}</span>
                </Tooltip>
              )}
            </span>
          )
        }
        return value.length > 0 ? (
          <span className="whitespace-nowrap">{value.join('、')}</span>
        ) : (
          '-'
        )
      },
    },
    {
      title: '操作',
      key: 'action',
      /* 窄屏不固定操作列：固定列会遮住仅剩的内容列，改为随表格横向滚动 */
      fixed: screens.lg ? 'right' : undefined,
      render: (_: unknown, row) => (
        <Space size={4}>
          <Link href={deviationDetailPath(row.id)}>
            <Button type="link" size="small">
              查看
            </Button>
          </Link>
          {row.can_delete && (
            <Button
              type="link"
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
        </Space>
      ),
    },
  ]

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <Breadcrumb
            className="mb-1"
            items={[
              { title: <Link href="/quality">质量管理</Link> },
              { title: <Link href="/quality/deviation">偏差管理</Link> },
              { title: '偏差台账' },
            ]}
          />
          <h1 className="text-[22px] font-semibold text-[var(--color-ink)]">偏差台账</h1>
          <p className="mt-1 text-[13px] text-[var(--color-slate)]">
            全部偏差的登记与流转状态，可按偏差名称、原因分类、状态与发生部门筛选
          </p>
        </div>
        <Link href="/quality/deviation/new" className="shrink-0 self-start sm:self-auto">
          <Button type="primary" icon={<PlusOutlined />}>
            新建偏差
          </Button>
        </Link>
      </header>

      {loadError && <Alert type="warning" showIcon title="台账数据加载失败" description={loadError} />}

      <section className="rounded-xl border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4">
        <div className="flex flex-wrap items-center gap-3">
          <Input
            allowClear
            prefix={<SearchOutlined className="text-[var(--color-stone)]" />}
            placeholder="偏差名称（模糊匹配）"
            className="w-full sm:w-[200px]"
            value={draft.title}
            onChange={(event) => setDraft((prev) => ({ ...prev, title: event.target.value || undefined }))}
            onPressEnter={handleSearch}
          />
          {/* 原因分类已改为自由填写，筛选侧同步允许直接输入（候选项仅作提示） */}
          <AutoComplete
            allowClear
            placeholder="原因分类（可输入）"
            className="w-full sm:w-[180px]"
            value={draft.reasonCategory}
            options={REASON_CATEGORY_OPTIONS}
            onChange={(value) => setDraft((prev) => ({ ...prev, reasonCategory: value || undefined }))}
          />
          <Select
            allowClear
            placeholder="请选择状态"
            className="w-full sm:w-[180px]"
            value={draft.status}
            options={statusOptions.map((item) => ({ value: item.value, label: item.label }))}
            onChange={(value) => setDraft((prev) => ({ ...prev, status: value }))}
          />
          <Select
            allowClear
            showSearch
            optionFilterProp="label"
            placeholder="请选择发生部门"
            className="w-full sm:w-[180px]"
            value={draft.department}
            options={departmentOptions.map((item) => ({ value: item.value, label: item.label }))}
            onChange={(value) => setDraft((prev) => ({ ...prev, department: value }))}
          />
          <Space wrap className="w-full sm:w-auto">
            <Button type="primary" icon={<SearchOutlined />} loading={isPending} onClick={handleSearch}>
              查询
            </Button>
            <Button icon={<ReloadOutlined />} onClick={handleReset}>
              重置
            </Button>
          </Space>
        </div>
      </section>

      <section className="rounded-xl border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4">
        {selectedKeys.length > 0 && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--color-surface-soft)] px-3 py-2">
            <span className="text-[13px] text-[var(--color-slate)]">已选 {selectedKeys.length} 条</span>
            <Space wrap>
              <Select
                placeholder="目标状态"
                className="w-full sm:w-[160px]"
                value={batchStatus}
                options={BATCH_TARGET_STATUSES.map((value) => ({ value, label: statusLabelOf(value) }))}
                onChange={(value) => setBatchStatus(value)}
              />
              <Button danger loading={batchPending} onClick={handleBatchUpdate}>
                批量更新状态
              </Button>
              <Button type="text" onClick={() => setSelectedKeys([])}>
                清空选择
              </Button>
            </Space>
          </div>
        )}
        <Table<DeviationLedgerItem>
          rowKey="id"
          size="middle"
          columns={columns}
          dataSource={items}
          loading={isPending}
          rowSelection={{
            selectedRowKeys: selectedKeys,
            preserveSelectedRowKeys: true,
            onChange: (keys) => setSelectedKeys(keys.map((key) => String(key))),
          }}
          scroll={{ x: 'max-content' }}
          styles={{ header: { cell: { textAlign: 'center' } } }}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无偏差记录" /> }}
          pagination={{
            current: page,
            pageSize,
            total,
            showSizeChanger: true,
            pageSizeOptions: ['10', '20', '50', '100'],
            showQuickJumper: true,
            showTotal: (count) => `共 ${count} 条`,
            onChange: (nextPage, nextPageSize) =>
              navigate(buildQuery({ page: nextPage, page_size: nextPageSize })),
          }}
        />
      </section>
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
    </div>
  )
}