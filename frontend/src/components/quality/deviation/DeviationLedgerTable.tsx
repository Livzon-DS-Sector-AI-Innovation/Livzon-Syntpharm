'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import { useState,
  useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import dayjs, { type Dayjs } from 'dayjs'
import { AutoComplete,
  Button,
  Empty,
  Input,
  Modal,
  Pagination,
  Select,
  Space,
  Tooltip,
} from 'antd'
import { DeleteOutlined, EditOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons'
import {
  DataTable,
  FilterBar,
  PageHeader,
  StatusBadge,
  type DataTableColumn,
  type FilterFieldConfig,
} from '@/components/ui'
import { DataUnavailable } from '@/components/common/DataUnavailable'
import { batchUpdateDeviationStatus, deleteDeviationLedger } from '@/actions/quality'
import type {
  DeviationLedgerFilters,
  DeviationLedgerItem,
  DeviationLedgerOption,
} from '@/types/quality'
import {
  DEVIATION_LEDGER_PATH,
  DEVIATION_REASON_CATEGORIES,
  DEVIATION_SOURCE_OPTIONS,
  deviationDetailPath,
} from './constants'
import { deviationLevelMeta, deviationStatusMeta } from './status'
import { DeviationManageModal } from './DeviationManageModal'
import { PeopleNamesInline, PersonInline } from './PersonInline'
import { UserLabel } from '@/components/common/UserAvatar'

/** 批量更新只开放「作废 / 退回待AI分析」两个管理动作，避免绕过审核流 */
const BATCH_TARGET_STATUSES = ['cancelled', 'pending_ai_analysis']

/**
 * 列宽策略：固定列宽（`tableLayout="fixed"`），仅名称列可伸缩。
 * - 偏差名称列在 110–280px 内随页面伸缩，文字按列宽换行（最多两行）；
 * - 其余列以配置宽度为基准（单元格 nowrap），保证内容完整不截断；
 * - 所有列任何宽度都不隐藏；容器小于列宽之和时由 `scroll.x` 出横向滚动条。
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
  source?: string
  status?: string
  department?: string
  dateRange?: [Dayjs | null, Dayjs | null] | null
}

function draftFromFilters(filters: DeviationLedgerFilters): FilterDraft {
  return {
    title: filters.title ?? undefined,
    reasonCategory: filters.reason_category ?? undefined,
    source: filters.source ?? undefined,
    status: filters.status ?? undefined,
    department: filters.department ?? undefined,
    dateRange:
      filters.start_date || filters.end_date
        ? [filters.start_date ? dayjs(filters.start_date) : null, filters.end_date ? dayjs(filters.end_date) : null]
        : null,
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
      source: filters.source ?? undefined,
      status: filters.status ?? undefined,
      department: filters.department ?? undefined,
      start_date: filters.start_date ?? undefined,
      end_date: filters.end_date ?? undefined,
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
        source: draft.source,
        status: draft.status,
        department: draft.department,
        start_date: draft.dateRange?.[0]?.format('YYYY-MM-DD'),
        end_date: draft.dateRange?.[1]?.format('YYYY-MM-DD'),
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
  const [manageTarget, setManageTarget] = useState<DeviationLedgerItem | null>(null)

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
      width: 56,
      onCell: nowrapCell,
      render: (_: unknown, __: DeviationLedgerItem, index: number) => (
        <span className="whitespace-nowrap tabular-nums text-[length:var(--fs-body)] text-[var(--color-slate)]">
          {(page - 1) * pageSize + index + 1}
        </span>
      ),
    },
    {
      title: '偏差名称',
      dataIndex: 'title',
      key: 'title',
      width: 190,
      onCell: () => ({ style: { minWidth: 110, maxWidth: 280 } }),
      render: (value: string, row) => (
        // 名称列宽度随页面伸缩（110~280px），文字按列宽换行（最多两行），悬停显示全称
        <Tooltip title={value} placement="topLeft">
          <Link
            href={deviationDetailPath(row.id)}
            className="line-clamp-2 max-w-full break-words text-[length:var(--fs-body)] leading-5 text-[var(--color-ink)] hover:text-[var(--color-primary)]"
          >
            {value}
          </Link>
        </Tooltip>
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 150,
      onCell: nowrapCell,
      render: (_: string, row) => {
        // 状态列只承载「状态 + 退回标记 + 当前处理人」；超期移到独立列，避免一列塞三类信息
        const handlers = (row.current_handlers ?? []).filter((person) => Boolean(person.name))
        const visibleHandlers = handlers.slice(0, 2)
        const restHandlerNames = handlers.slice(2).map((person) => person.name as string)
        const handlerFallback = handlers.length === 0 ? row.current_handler : null
        return (
          <div className="flex h-[47px] w-full flex-col items-start justify-center gap-0.5">
            <div className="flex min-w-0 items-center gap-1.5 whitespace-nowrap text-[length:var(--fs-caption)] leading-4">
              <StatusBadge tone={deviationStatusMeta(row.status).tone}>
                {row.status_label || deviationStatusMeta(row.status).label}
              </StatusBadge>
              {row.returned_step_label && (
                <Tooltip title={`退回至：${row.returned_step_label}`}>
                  <StatusBadge tone="error">退回</StatusBadge>
                </Tooltip>
              )}
            </div>
            <div className="flex min-w-0 items-center gap-2 whitespace-nowrap">
              {(visibleHandlers.length > 0 || handlerFallback) && (
                <span className="shrink-0 text-[length:var(--fs-caption)] text-[var(--color-stone)]">处理人：</span>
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
                  <span className="text-[length:var(--fs-caption)] text-[var(--color-stone)]">+{restHandlerNames.length}</span>
                </Tooltip>
              )}
              {handlerFallback && <UserLabel name={handlerFallback} avatarSize={18} fallback="-" />}
            </div>
          </div>
        )
      },
    },
    {
      title: '超期',
      dataIndex: 'overdue_days',
      key: 'overdue_days',
      align: 'right',
      width: 84,
      onCell: nowrapCell,
      render: (_: unknown, row) =>
        row.is_overdue ? (
          <span className="whitespace-nowrap tabular-nums text-[length:var(--fs-body)] font-medium text-[var(--color-error)]">
            {row.overdue_days} 天
          </span>
        ) : (
          <span className="text-[var(--color-stone)]">-</span>
        ),
    },
    {
      title: '发生部门',
      dataIndex: 'department',
      key: 'department',
      width: 120,
      render: (value: string) => <span className="break-words">{value}</span>,
    },
    {
      title: '发现日期',
      dataIndex: 'discovery_date',
      key: 'discovery_date',
      width: 104,
      onCell: nowrapCell,
      render: (value: string | null) => <span className="whitespace-nowrap">{value || '-'}</span>,
    },
    {
      title: '分级',
      dataIndex: 'deviation_level',
      key: 'deviation_level',
      width: 76,
      onCell: nowrapCell,
      render: (_: string | null, row) =>
        row.deviation_level ? (
          <StatusBadge tone={deviationLevelMeta(row.deviation_level).tone}>
            {row.level_label || deviationLevelMeta(row.deviation_level).label}
          </StatusBadge>
        ) : (
          <span className="text-[var(--color-stone)]">-</span>
        ),
    },
    {
      title: '上报人',
      dataIndex: 'reporter_name',
      key: 'reporter_name',
      width: 126,
            onCell: nowrapCell,
      render: (_: string | null, row) =>
        row.reporter?.name ? (
          <PersonInline person={row.reporter} avatarSize={22} />
        ) : (
          <UserLabel name={row.reporter_name} avatarSize={22} fallback="-" />
        ),
    },
    {
      title: '调查人',
      dataIndex: 'handler_names',
      key: 'handler_names',
      width: 126,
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
        return <PeopleNamesInline names={value} avatarSize={22} />
      },
    },
    {
      title: '操作',
      key: 'action',
      // 不固定右侧：fixed 列在 390 宽下会盖住紧邻的状态列；删除入口详情页同样有
      width: 168,
      align: 'center',
      onCell: nowrapCell,
      render: (_: unknown, row) =>
        // 「查看」与偏差名称链接重复，操作列只保留管理动作
        row.can_manage_edit || row.can_delete ? (
          <Space size={4}>
            {row.can_manage_edit && (
              <Button
                type="link"
                size="small"
                icon={<EditOutlined />}
                onClick={() => setManageTarget(row)}
              >
                管理编辑
              </Button>
            )}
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
        ) : (
          <span className="text-[var(--color-stone)]">-</span>
        ),
    },
  ]

  // 桌面 DataTable 与移动端卡片列表共用同一套筛选配置，避免两处逻辑漂移
  const searchConfig = {
    value: draft.title ?? '',
    onChange: (value: string) => setDraft((prev) => ({ ...prev, title: value || undefined })),
    onSearch: handleSearch,
    placeholder: '偏差名称（模糊匹配）',
    width: 200,
  }
  const filterFields: FilterFieldConfig[] = [
    {
      key: 'status',
      label: '状态',
      type: 'select',
      options: statusOptions.map((item) => ({ value: item.value, label: item.label })),
      width: 180,
    },
    {
      key: 'department',
      label: '发生部门',
      type: 'select',
      options: departmentOptions.map((item) => ({ value: item.value, label: item.label })),
      width: 180,
    },
    {
      key: 'source',
      label: '来源',
      type: 'select',
      options: DEVIATION_SOURCE_OPTIONS.map((value) => ({ value, label: value })),
      width: 220,
    },
    {
      key: 'dateRange',
      label: '发现日期',
      type: 'dateRange',
      width: 240,
    },
  ]
  const filterValues = {
    status: draft.status,
    department: draft.department,
    source: draft.source,
    dateRange: draft.dateRange,
  }
  // 筛选控件只回填草稿，点「查询」才跳转，保持与后端分页一致的提交语义
  const handleFilterChange = (key: string, value: unknown) =>
    setDraft((prev) =>
      key === 'dateRange'
        ? { ...prev, dateRange: (value as [Dayjs | null, Dayjs | null] | null) ?? null }
        : { ...prev, [key]: (value as string) || undefined },
    )
  const reasonFilter = (
    <div className="w-full shrink-0 sm:w-[180px]">
      <AutoComplete
        allowClear
        placeholder="原因分类（可输入）"
        className="w-full"
        value={draft.reasonCategory}
        options={REASON_CATEGORY_OPTIONS}
        onChange={(value) => setDraft((prev) => ({ ...prev, reasonCategory: value || undefined }))}
      />
    </div>
  )
  const queryButton = (
    <Button type="primary" icon={<SearchOutlined />} loading={isPending} onClick={handleSearch}>
      查询
    </Button>
  )
  // 表格的数据操作放在表头工具条（DESIGN.md §8.7），与 /settings/users 写法一致
  const createButton = (
    <Link href="/quality/deviation/new">
      <Button type="primary" icon={<PlusOutlined />}>
        新建偏差
      </Button>
    </Link>
  )
  const paginationConfig = {
    current: page,
    pageSize,
    total,
    pageSizeOptions: ['10', '20', '50', '100'],
    onChange: (nextPage: number, nextPageSize: number) =>
      navigate(buildQuery({ page: nextPage, page_size: nextPageSize })),
  }

  return (
    <div className="flex flex-col gap-4">
      {/* 面包屑由 PageHeader 提升到 AppShell 的统一面包屑，页面内不再单独渲染 */}
      <PageHeader
        title="质量事件台账"
        subtitle="全部质量事件的登记、流转和审核状态，可按名称、原因分类、状态与发生部门筛选"
        breadcrumbs={[
          { label: '质量管理', href: '/quality' },
          { label: '质量事件平台', href: '/quality/deviation' },
          { label: '质量事件台账' },
        ]}
      />

      {/* 批量操作条置于表格上方：只对当前勾选生效，不跨页 */}
      {selectedKeys.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--color-surface-soft)] px-3 py-2">
          <span className="text-[length:var(--fs-body)] text-[var(--color-slate)]">已选 {selectedKeys.length} 条</span>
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

      {/* 桌面：DataTable（后端分页，关闭只对当前页生效的本地排序/列头筛选） */}
      <div className="hidden md:block">
        <DataTable<DeviationLedgerItem>
          tableId="quality-deviation-ledger"
          serverSide
          rowKey="id"
          columns={columns}
          dataSource={items}
          loading={isPending}
          rowSelection={{
            selectedRowKeys: selectedKeys,
            preserveSelectedRowKeys: true,
            onChange: (keys) => setSelectedKeys(keys.map((key) => String(key))),
          }}
          tableLayout="fixed"
          scroll={{ x: 1152 }}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无偏差记录" /> }}
          pagination={paginationConfig}
          search={searchConfig}
          filters={filterFields}
          filterValues={filterValues}
          onFilterChange={handleFilterChange}
          onResetFilters={handleReset}
          extraFilters={reasonFilter}
          toolbarExtra={
            <>
              {queryButton}
              {createButton}
            </>
          }
          error={loadError ?? undefined}
          onRetry={handleSearch}
          onRefresh={handleSearch}
        />
      </div>

      {/* 移动端：卡片列表。手机上台账是「浏览 + 进详情」，横滑找状态列不可用 */}
      <div className="flex flex-col gap-3 md:hidden">
        <div className="rounded-[var(--radius-panel)] border border-[var(--color-hairline)] bg-[var(--bg-surface)] p-3">
          <FilterBar
            search={searchConfig}
            filters={filterFields}
            filterValues={filterValues}
            onFilterChange={handleFilterChange}
            onReset={handleReset}
            extraFilters={reasonFilter}
            actions={
              <>
                {queryButton}
                {createButton}
              </>
            }
          />
        </div>

        {loadError ? (
          <DataUnavailable error={loadError} onRetry={handleSearch} compact />
        ) : items.length === 0 ? (
          <div className="rounded-[var(--radius-panel)] border border-[var(--color-hairline)] bg-[var(--bg-surface)] p-8">
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无偏差记录" />
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {items.map((item) => {
              const handlers = (item.current_handlers ?? []).filter((person) => Boolean(person.name))
              const restCount = Math.max(0, handlers.length - 3)
              const fallback = handlers.length === 0 ? item.current_handler : null
              return (
                <article
                  key={item.id}
                  className="rounded-[var(--radius-panel)] border border-[var(--color-hairline)] bg-[var(--bg-surface)] p-3 shadow-sm"
                >
                  <div className="flex items-start justify-between gap-2">
                    <Link
                      href={deviationDetailPath(item.id)}
                      className="min-w-0 flex-1 break-words text-[length:var(--fs-body)] font-medium leading-5 text-[var(--color-ink)]"
                    >
                      {item.title}
                    </Link>
                    {item.can_manage_edit && (
                      <Button
                        type="text"
                        size="small"
                        icon={<EditOutlined />}
                        aria-label="管理编辑"
                        onClick={() => setManageTarget(item)}
                      />
                    )}
                    {item.can_delete && (
                      <Button
                        type="text"
                        size="small"
                        danger
                        icon={<DeleteOutlined />}
                        aria-label="删除偏差"
                        onClick={() => {
                          setDeleteTarget(item)
                          setDeleteReason('')
                        }}
                      />
                    )}
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <StatusBadge tone={deviationStatusMeta(item.status).tone}>
                      {item.status_label || deviationStatusMeta(item.status).label}
                    </StatusBadge>
                    {item.returned_step_label && (
                      <Tooltip title={`退回至：${item.returned_step_label}`}>
                        <StatusBadge tone="error">退回</StatusBadge>
                      </Tooltip>
                    )}
                    {item.is_overdue && <StatusBadge tone="error">超期 {item.overdue_days} 天</StatusBadge>}
                    {item.deviation_level && (
                      <StatusBadge tone={deviationLevelMeta(item.deviation_level).tone}>
                        {item.level_label || deviationLevelMeta(item.deviation_level).label}
                      </StatusBadge>
                    )}
                  </div>
                  <p className="mt-2 text-[length:var(--fs-caption)] text-[var(--color-slate)]">
                    {item.department} · 发现日期 {item.discovery_date || '-'}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[length:var(--fs-caption)] text-[var(--color-stone)]">
                    <span>处理人：</span>
                    {handlers.slice(0, 3).map((person, index) => (
                      <PersonInline
                        key={person.id ?? `${person.name}-${index}`}
                        person={person}
                        avatarSize={18}
                      />
                    ))}
                    {restCount > 0 && <span>+{restCount}</span>}
                    {fallback && <span>{fallback}</span>}
                    {handlers.length === 0 && !fallback && <span>暂无（自动跳过）</span>}
                  </div>
                </article>
              )
            })}
          </div>
        )}

        <div className="flex justify-end">
          <Pagination {...paginationConfig} size="small" showSizeChanger={false} />
        </div>
      </div>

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
          <p className="text-[length:var(--fs-body)] text-[var(--color-slate,#5d5b54)]">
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
      <DeviationManageModal
        open={manageTarget !== null}
        ledger={manageTarget}
        onCancel={() => setManageTarget(null)}
        onUpdated={() => {
          setSelectedKeys([])
          router.refresh()
        }}
      />
    </div>
  )
}