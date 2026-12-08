'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { useState, useMemo, useCallback } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Button, Image, Space } from 'antd'
import {
  DeleteOutlined,
  EyeOutlined,
  PlusOutlined,
} from '@ant-design/icons'
import { useHazardStore } from '@/stores/safety'
import {
  getHazards,
  fetchHazardStats,
  deleteHazards,
  deleteHazard,
} from '@/actions/safety'
import type {
  HazardReport,
  HazardLevel,
  HazardStats,
  HazardReportQueryParams,
} from '@/types/safety'
import {
  HAZARD_LEVEL_OPTIONS,
  HAZARD_CATEGORY_OPTIONS,
  INSPECTION_CATEGORY_OPTIONS,
  getHazardCategoryLabel,
} from '@/types/safety'
import HazardRegistrationDrawer from './HazardRegistrationDrawer'
import { PersonNameWithBadge } from './PersonMatchBadge'
import dayjs from 'dayjs'
import { fileProxyUrl } from '@/lib/file-url'
import { fetchHazardCategories } from '@/lib/api/client/safety'
import {
  DataTable,
  PageContainer,
  PageHeader,
  StatusBadge,
  type DataTableColumn,
  type FilterFieldConfig,
  type StatusTone,
} from '@/components/ui'

function parsePhotoUrls(photos?: string | null): string[] {
  if (!photos) return []
  let arr: unknown[] = []
  try {
    const parsed: unknown = JSON.parse(photos)
    arr = Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
  return arr
    .map((item): string | null => {
      if (typeof item === 'string') {
        return item.startsWith('http') ? item : fileProxyUrl(item)
      }
      if (typeof item === 'object' && item !== null) {
        const att = item as Record<string, unknown>
        if (typeof att.url === 'string' && att.url) return att.url
        if (typeof att.tmp_url === 'string' && att.tmp_url) return att.tmp_url
      }
      return null
    })
    .filter((url): url is string => url !== null)
}

const RECTIFICATION_STATUS_META: Record<string, { label: string; tone: StatusTone }> = {
  pending: { label: '待整改', tone: 'warning' },
  in_progress: { label: '整改中', tone: 'brand' },
  replied: { label: '待复核', tone: 'warning' },
  level1_approved: { label: '复核中', tone: 'brand' },
  level2_approved: { label: '复核中', tone: 'brand' },
  rejected: { label: '已驳回', tone: 'error' },
  closed: { label: '已关闭', tone: 'success' },
}

const LEVEL_META: Record<string, { label: string; tone: StatusTone }> = {
  general: { label: '一般隐患', tone: 'brand' },
  serious: { label: '较重隐患', tone: 'warning' },
  major: { label: '重大隐患', tone: 'error' },
}

const STATUS_TABS = [
  { key: '', label: '全部', tone: 'neutral' as StatusTone, filterable: true },
  { key: 'pending', label: '待整改', tone: 'warning' as StatusTone, filterable: true },
  { key: 'in_progress', label: '整改中', tone: 'brand' as StatusTone, filterable: true },
  { key: 'replied', label: '待复核', tone: 'warning' as StatusTone, filterable: true },
  { key: 'rejected', label: '已驳回', tone: 'error' as StatusTone, filterable: true },
  { key: 'closed', label: '已关闭', tone: 'success' as StatusTone, filterable: true },
  { key: 'overdue', label: '逾期', tone: 'error' as StatusTone, filterable: false },
]

export default function HazardLedgerPage() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const { message: msgApi, modal } = useAppError()

  const [searchText, setSearchText] = useState('')
  const [searchKeyword, setSearchKeyword] = useState('')
  const [statusFilter, setStatusFilter] = useState<string | undefined>()
  const [levelFilter, setLevelFilter] = useState<string | undefined>()
  const [categoryFilter, setCategoryFilter] = useState<string | undefined>()
  const [inspectionCategoryFilter, setInspectionCategoryFilter] = useState<string | undefined>()
  const [deptFilter, setDeptFilter] = useState<string | undefined>()
  const [personMatchFilter, setPersonMatchFilter] = useState<'pending' | undefined>()
  const [registrationDrawerOpen, setRegistrationDrawerOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const { queryParams: hazardQueryParams, setQueryParams: setHazardQueryParams } = useHazardStore()

  const { data: categoryDict } = useQuery({
    queryKey: ['safety', 'hazard-categories'],
    queryFn: () => fetchHazardCategories(),
    staleTime: 5 * 60 * 1000,
  })

  const categoryFilterOptions = useMemo(() => {
    const seen = new Set<string>()
    const options: { value: string; label: string }[] = []
    for (const item of categoryDict ?? []) {
      if (!item.name || seen.has(item.name)) continue
      seen.add(item.name)
      options.push({ value: item.name, label: item.name })
    }
    for (const item of HAZARD_CATEGORY_OPTIONS) {
      if (seen.has(item.value)) continue
      seen.add(item.value)
      options.push({ value: item.value, label: item.label })
    }
    return options
  }, [categoryDict])

  const { data: queryData, isLoading: loading, refetch } = useQuery({
    queryKey: [
      'hazards',
      hazardQueryParams,
      statusFilter,
      levelFilter,
      categoryFilter,
      inspectionCategoryFilter,
      deptFilter,
      personMatchFilter,
      searchKeyword,
    ],
    queryFn: async () => {
      const response = await getHazards({
        ...hazardQueryParams,
        rectification_status: statusFilter,
        hazard_level: levelFilter,
        hazard_category: categoryFilter,
        inspection_category: inspectionCategoryFilter,
        department: deptFilter,
        person_match: personMatchFilter,
        keyword: searchKeyword || undefined,
      } as HazardReportQueryParams)
      if (response.code === 200) {
        return { data: response.data || [], total: response.meta?.total || 0 }
      }
      return { data: [], total: 0 }
    },
  })

  const hazards = queryData?.data ?? []
  const hazardTotal = queryData?.total ?? 0

  const { data: hazardStats = null } = useQuery<HazardStats | null>({
    queryKey: ['hazard-stats'],
    queryFn: fetchHazardStats,
  })

  const refreshStats = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['hazard-stats'] })
  }, [queryClient])

  const getTabCount = (key: string): number => {
    if (!hazardStats) return 0
    switch (key) {
      case '': return hazardStats.total
      case 'pending': return hazardStats.pending
      case 'in_progress': return hazardStats.in_progress
      case 'replied': return hazardStats.replied
      case 'rejected': return hazardStats.rejected
      case 'closed': return hazardStats.closed
      case 'overdue': return hazardStats.overdue
      default: return 0
    }
  }

  const getLevelLabel = useCallback((level: HazardLevel | string) => {
    return (
      HAZARD_LEVEL_OPTIONS.find((o) => o.value === level)?.label ||
      LEVEL_META[level]?.label ||
      level
    )
  }, [])

  const handleDeleteRecord = (record: HazardReport, clearSelection: () => void) => {
    modal.confirm({
      title: '确认删除',
      content: `确定要删除隐患「${record.hazard_no}」吗？此操作不可撤销。`,
      okText: '确认删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        setDeleting(true)
        try {
          await deleteHazard(record.id)
          msgApi.success('删除成功')
          clearSelection()
          await queryClient.invalidateQueries({ queryKey: ['hazards'] })
          refreshStats()
        } catch {
          msgApi.error('删除失败')
        } finally {
          setDeleting(false)
        }
      },
    })
  }

  const handleBatchDelete = (records: HazardReport[], clearSelection: () => void) => {
    if (records.length === 0) return
    modal.confirm({
      title: '确认批量删除',
      content: `确定要删除选中的 ${records.length} 条隐患记录吗？此操作不可撤销。`,
      okText: '确认删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        setDeleting(true)
        try {
          const result = await deleteHazards(records.map((r) => r.id))
          if (result.failed === 0) {
            msgApi.success(`成功删除 ${result.succeeded} 条记录`)
          } else {
            msgApi.warning(`删除完成：${result.succeeded} 条成功，${result.failed} 条失败`)
          }
          clearSelection()
          await queryClient.invalidateQueries({ queryKey: ['hazards'] })
          refreshStats()
        } catch {
          msgApi.error('批量删除失败')
        } finally {
          setDeleting(false)
        }
      },
    })
  }

  const filterConfigs = useMemo<FilterFieldConfig[]>(
    () => [
      {
        key: 'person_match',
        label: '人员匹配',
        type: 'select',
        placeholder: '人员匹配',
        options: [{ value: 'pending', label: '待确认' }],
        width: 116,
      },
    ],
    [],
  )

  const filterValues = useMemo(
    () => ({
      person_match: personMatchFilter,
    }),
    [personMatchFilter],
  )

  const handleFilterChange = (key: string, value: unknown) => {
    setHazardQueryParams({ page: 1 })
    const val = typeof value === 'string' && value ? value : undefined
    if (key === 'person_match') {
      setPersonMatchFilter(val as 'pending' | undefined)
    }
  }

  const handleResetFilters = () => {
    setLevelFilter(undefined)
    setCategoryFilter(undefined)
    setInspectionCategoryFilter(undefined)
    setDeptFilter(undefined)
    setPersonMatchFilter(undefined)
    setStatusFilter(undefined)
    setSearchText('')
    setSearchKeyword('')
    setHazardQueryParams({ page: 1 })
  }

  const columns: DataTableColumn<HazardReport>[] = [
    {
      title: '隐患编号',
      dataIndex: 'hazard_no',
      key: 'hazard_no',
      width: 144,
      fixed: 'left',
      mono: true,
      render: (text: string, record: HazardReport) => (
        <Link
          href={`/safety/hazard/${record.id}`}
          className="font-semibold text-[var(--brand-primary)] hover:underline"
        >
          {text}
        </Link>
      ),
    },
    {
      title: '检查名称',
      dataIndex: 'inspection_name',
      key: 'inspection_name',
      width: 148,
      ellipsis: true,
      render: (text: string) => text || <span className="text-[var(--text-tertiary)]">—</span>,
    },
    {
      title: '检查类别',
      dataIndex: 'inspection_category',
      key: 'inspection_category',
      width: 116,
      columnFilter: {
        type: 'select',
        options: INSPECTION_CATEGORY_OPTIONS.map((o) => ({ value: o.value, label: o.label })),
        value: inspectionCategoryFilter,
        onChange: (v) => {
          setHazardQueryParams({ page: 1 })
          setInspectionCategoryFilter(v !== undefined ? String(v) : undefined)
        },
      },
      render: (text: string) => {
        if (!text) return <span className="text-[var(--text-tertiary)]">—</span>
        const first = text.split(/[,，]/)[0]?.trim()
        return (
          <span>
            {first}
            {text.includes(',') || text.includes('，') ? '…' : ''}
          </span>
        )
      },
    },
    {
      title: '隐患等级',
      dataIndex: 'hazard_level',
      key: 'hazard_level',
      width: 108,
      filterLabel: (v) => getLevelLabel(v),
      columnFilter: {
        type: 'select',
        options: HAZARD_LEVEL_OPTIONS.map((o) => ({ value: o.value, label: o.label })),
        value: levelFilter,
        onChange: (v) => {
          setHazardQueryParams({ page: 1 })
          setLevelFilter(v !== undefined ? String(v) : undefined)
        },
      },
      render: (level: HazardLevel) => {
        const meta = LEVEL_META[level]
        return (
          <StatusBadge tone={meta?.tone ?? 'neutral'}>
            {getLevelLabel(level)}
          </StatusBadge>
        )
      },
    },
    {
      title: '隐患类别',
      dataIndex: 'hazard_category',
      key: 'hazard_category',
      width: 112,
      filterLabel: (v) => getHazardCategoryLabel(v),
      columnFilter: {
        type: 'select',
        options: categoryFilterOptions,
        value: categoryFilter,
        onChange: (v) => {
          setHazardQueryParams({ page: 1 })
          setCategoryFilter(v !== undefined ? String(v) : undefined)
        },
      },
      render: (category: string) => (
        <StatusBadge tone="neutral" hideDot>
          {getHazardCategoryLabel(category)}
        </StatusBadge>
      ),
    },
    {
      title: '缺陷项描述',
      dataIndex: 'description',
      key: 'description',
      width: 200,
      ellipsis: true,
    },
    {
      title: '纠正预防措施',
      dataIndex: 'capa_measures',
      key: 'capa_measures',
      width: 180,
      ellipsis: true,
      defaultHidden: true,
      render: (text: string) => text || <span className="text-[var(--text-tertiary)]">—</span>,
    },
    {
      title: '责任部门',
      dataIndex: 'department',
      key: 'department',
      width: 116,
      ellipsis: true,
      columnFilter: {
        type: 'text',
        placeholder: '输入责任部门名称',
        value: deptFilter,
        onChange: (v) => {
          setHazardQueryParams({ page: 1 })
          setDeptFilter(v !== undefined ? String(v) : undefined)
        },
      },
      render: (text: string) => text || <span className="text-[var(--text-tertiary)]">—</span>,
    },
    {
      title: '整改负责人',
      dataIndex: 'rectification_responsible_person_names',
      key: 'rectification_responsible_person_names',
      width: 150,
      render: (_text: string, record: HazardReport) => {
        const persons = record.rectification_responsible_persons ?? []
        if (persons.length > 0) {
          return (
            <Space size={4} wrap>
              {persons.map((person, index) => (
                <PersonNameWithBadge
                  key={`${person.id ?? person.name ?? 'person'}-${index}`}
                  name={person.name}
                  src={person.avatar_url}
                  pending={person.pending}
                  bound={person.id}
                />
              ))}
            </Space>
          )
        }
        const names = (
          record.rectification_responsible_person_names ||
          record.rectification_responsible_person_name ||
          ''
        )
          .split(/[,，]/)
          .map((name) => name.trim())
          .filter(Boolean)
        if (names.length === 0) return <span className="text-[var(--text-tertiary)]">—</span>
        const ids = Array.isArray(record.rectification_responsible_person_ids)
          ? record.rectification_responsible_person_ids
          : []
        return (
          <Space size={4} wrap>
            {names.map((name, index) => (
              <PersonNameWithBadge
                key={`${name}-${index}`}
                name={name}
                bound={
                  ids[index] ||
                  (names.length === 1 ? record.rectification_responsible_person : null)
                }
              />
            ))}
          </Space>
        )
      },
    },
    {
      title: '审批人',
      dataIndex: 'discovered_by_name',
      key: 'discovered_by_name',
      width: 118,
      render: (_text: string, record: HazardReport) => {
        const person = record.discovered_by_person
        return (
          <PersonNameWithBadge
            name={person?.name ?? record.discovered_by_name}
            src={person?.avatar_url}
            pending={person?.pending}
            bound={person?.id ?? record.discovered_by}
          />
        )
      },
    },
    {
      title: '检查日期',
      dataIndex: 'discovered_at',
      key: 'discovered_at',
      width: 114,
      mono: true,
      render: (date: string) =>
        date ? dayjs(date).format('YYYY-MM-DD') : <span className="text-[var(--text-tertiary)]">—</span>,
    },
    {
      title: '整改进度',
      dataIndex: 'rectification_status',
      key: 'rectification_status',
      width: 132,
      filterLabel: (v) => RECTIFICATION_STATUS_META[v]?.label ?? v,
      columnFilter: {
        type: 'select',
        options: STATUS_TABS.filter((t) => t.key && t.filterable).map((t) => ({
          value: t.key,
          label: t.label,
        })),
        value: statusFilter,
        onChange: (v) => {
          setHazardQueryParams({ page: 1 })
          setStatusFilter(v !== undefined ? String(v) : undefined)
        },
      },
      render: (status: string, record: HazardReport) => {
        const meta = RECTIFICATION_STATUS_META[status]
        const note = record.rectification_progress_note
        return (
          <div className="flex flex-col gap-0.5">
            <StatusBadge tone={meta?.tone ?? 'neutral'}>
              {meta?.label ?? (status || '—')}
            </StatusBadge>
            {note && (
              <span className="max-w-[120px] truncate text-[11px] text-[var(--text-secondary)]">
                {note}
              </span>
            )}
          </div>
        )
      },
    },
    {
      title: '关闭状态',
      dataIndex: 'status',
      key: 'status',
      width: 98,
      filterLabel: (v) => (v === 'closed' ? '已关闭' : '未关闭'),
      render: (status: string) =>
        status === 'closed' ? (
          <StatusBadge tone="success">已关闭</StatusBadge>
        ) : (
          <StatusBadge tone="neutral">未关闭</StatusBadge>
        ),
    },
    {
      title: '目标完成日期',
      dataIndex: 'deadline',
      key: 'deadline',
      width: 120,
      mono: true,
      render: (date: string) => {
        if (!date) return <span className="text-[var(--text-tertiary)]">—</span>
        const isOverdue = dayjs(date).isBefore(dayjs())
        return (
          <span
            className={
              isOverdue
                ? 'font-semibold text-[var(--status-danger)]'
                : 'text-[var(--text-primary)]'
            }
          >
            {dayjs(date).format('YYYY-MM-DD')}
          </span>
        )
      },
    },
    {
      title: '完成/关闭日期',
      dataIndex: 'closed_at',
      key: 'closed_at',
      width: 120,
      mono: true,
      defaultHidden: true,
      render: (date?: string | null) =>
        date ? dayjs(date).format('YYYY-MM-DD') : <span className="text-[var(--text-tertiary)]">—</span>,
    },
    {
      title: '整改后照片',
      dataIndex: 'rectification_photos',
      key: 'rectification_photos',
      width: 100,
      sortable: false,
      filterable: false,
      render: (json: string) => {
        const urls = parsePhotoUrls(json)
        if (urls.length === 0) return <span className="text-[var(--text-tertiary)]">—</span>
        return (
          <Space size={4}>
            <Image.PreviewGroup items={urls}>
              <Image
                src={urls[0]}
                alt="整改后照片"
                width={32}
                height={32}
                className="rounded object-cover"
              />
            </Image.PreviewGroup>
            {urls.length > 1 && (
              <span className="text-[11px] text-[var(--text-secondary)]">+{urls.length - 1}</span>
            )}
          </Space>
        )
      },
    },
  ]

  const statusTabsBar = (
    <div className="flex flex-wrap items-center gap-1.5">
      {STATUS_TABS.map((tab) => {
        const isActive =
          tab.key === '' ? statusFilter === undefined : tab.filterable && statusFilter === tab.key
        const count = getTabCount(tab.key)
        return (
          <button
            key={tab.key || 'all'}
            type="button"
            disabled={!tab.filterable}
            onClick={() => {
              if (!tab.filterable) return
              setHazardQueryParams({ page: 1 })
              setStatusFilter(tab.key === '' || statusFilter === tab.key ? undefined : tab.key)
            }}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12.5px] transition-colors ${
              isActive
                ? 'bg-[var(--brand-tint)] font-semibold text-[var(--brand-primary)] ring-1 ring-inset ring-[var(--brand-border)]'
                : tab.filterable
                  ? 'cursor-pointer text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                  : 'cursor-default text-[var(--text-tertiary)]'
            }`}
          >
            <span>{tab.label}</span>
            <span className="tabular-nums-strict font-semibold">{count}</span>
          </button>
        )
      })}
    </div>
  )

  return (
    <PageContainer variant="list">
      <PageHeader
        title="隐患台账"
        actions={
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => setRegistrationDrawerOpen(true)}
          >
            隐患登记
          </Button>
        }
      />

      <DataTable<HazardReport>
        tableId="safety-hazard-ledger"
        rowKey="id"
        columns={columns}
        dataSource={hazards}
        loading={loading}
        columnFilterMode="manual"
        defaultDensity="small"
        headerMeta={statusTabsBar}
        search={{
          value: searchText,
          onChange: (val) => {
            setSearchText(val)
            if (!val) {
              setSearchKeyword('')
              setHazardQueryParams({ page: 1 })
            }
          },
          onSearch: (val) => {
            setSearchKeyword(val.trim())
            setHazardQueryParams({ page: 1 })
          },
          placeholder: '搜索隐患编号、缺陷描述…',
        }}
        filters={filterConfigs}
        filterValues={filterValues}
        onFilterChange={handleFilterChange}
        onResetFilters={handleResetFilters}
        onRefresh={() => {
          void refetch()
          refreshStats()
        }}
        selectable
        renderSingleActions={(record, { clearSelection }) => (
          <>
            <Button
              size="small"
              type="primary"
              icon={<EyeOutlined />}
              onClick={() => router.push(`/safety/hazard/${record.id}`)}
            >
              查看详情
            </Button>
            <Button
              size="small"
              danger
              icon={<DeleteOutlined />}
              loading={deleting}
              onClick={() => handleDeleteRecord(record, clearSelection)}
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
            loading={deleting}
            onClick={() => handleBatchDelete(records, clearSelection)}
          >
            批量删除 ({records.length})
          </Button>
        )}
        pagination={{
          current: hazardQueryParams.page,
          pageSize: hazardQueryParams.page_size,
          total: hazardTotal,
          showQuickJumper: true,
          onChange: (page, pageSize) => {
            setHazardQueryParams({ page, page_size: pageSize })
          },
        }}
      />

      <HazardRegistrationDrawer
        open={registrationDrawerOpen}
        onClose={() => setRegistrationDrawerOpen(false)}
        onDone={() => {
          setRegistrationDrawerOpen(false)
          void queryClient.invalidateQueries({ queryKey: ['hazards'] })
          refreshStats()
        }}
      />
    </PageContainer>
  )
}
