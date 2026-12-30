'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Alert,
  Button,
  Card,
  Input,
  Popconfirm,
  Segmented,
  Select,
  Space,
  Table,
  Tag,
  Tooltip,
} from 'antd'
import type { TableColumnsType } from 'antd'
import {
  BellOutlined,
  CalendarOutlined,
  DownloadOutlined,
  ReloadOutlined,
  SettingOutlined,
} from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import { createQcEquipmentExportAction, pushQcEquipmentRemindersAction } from '@/actions/qc-equipment'
import { useAppError } from '@/components/common/AppErrorProvider'
import { DataUnavailable } from '@/components/common/DataUnavailable'
import DepartmentTreeSelect from '@/components/common/DepartmentTreeSelect'
import { UserLabel } from '@/components/common/UserAvatar'
import { StatCard } from '@/components/ui'
import { useListRefresh } from '@/hooks/useListRefresh'
import { useIsMobile } from '@/hooks/useMediaQuery'
import { usePermission } from '@/hooks/usePermission'
import { usePollingJob, type PollingJobState } from '@/hooks/usePollingJob'
import { useUrlFilterState } from '@/hooks/useUrlFilterState'
import {
  downloadQcExportBlobClient,
  fetchQcEquipmentDashboardClient,
  fetchQcEquipmentDetailClient,
  fetchQcEquipmentSettingsClient,
  fetchQcExportTaskClient,
} from '@/lib/api/client/qc-equipment'
import { PERM } from '@/lib/permissions/codes'
import { queryKeys } from '@/lib/query/keys'
import { filenameDateStamp, saveBlob } from '@/lib/utils/download'
import type {
  QcCalibrationDashboardItem,
  QcEquipmentItem,
  QcExportTaskStatus,
} from '@/types/qc-equipment'
import { DUE_STATE_META, STATUS_META } from './columnDefs'
import { EquipmentDetailDrawer } from './EquipmentDetailDrawer'
import { EquipmentFormModal } from './EquipmentFormModal'
import { ReminderSettingsModal } from './ReminderSettingsModal'
import { ScheduleCalibrationModal } from './ScheduleCalibrationModal'
import { UpdateCalibrationModal } from './UpdateCalibrationModal'

function mapExportToPollingState(task: QcExportTaskStatus): PollingJobState<QcExportTaskStatus> {
  const isRunning = task.status === 'pending' || task.status === 'running'
  const isFailed = task.status === 'failed'
  return {
    job_id: task.id,
    status: isRunning ? 'running' : isFailed ? 'failed' : 'done',
    error: task.error_message ?? null,
    result: task,
  }
}

const DEFAULT_DASHBOARD_FILTERS = {
  cal_type: 'external',
  due_state: 'all',
  planned_state: '',
  keyword: '',
  team_dept_id: '',
  is_ext_physical_send: '',
  page: 1,
  page_size: 20,
}

export function CalibrationDashboardTab() {
  const { message, showError } = useAppError()
  const { can, loading: permLoading } = usePermission()
  const isMobile = useIsMobile()
  const refresh = useListRefresh()

  const [filters, setFilters] = useUrlFilterState({
    defaults: DEFAULT_DASHBOARD_FILTERS,
    transientKeys: ['page', 'page_size'],
    prefix: 'qcd_',
  })

  const calType: 'external' | 'internal' = filters.cal_type === 'internal' ? 'internal' : 'external'

  const [selectedRowKeys, setSelectedRowKeys] = useState<string[]>([])
  const [pushing, setPushing] = useState(false)
  const [detailId, setDetailId] = useState<string | null>(null)
  const [scheduleTarget, setScheduleTarget] = useState<QcCalibrationDashboardItem | null>(null)
  const [calRecordTarget, setCalRecordTarget] = useState<QcCalibrationDashboardItem | null>(null)
  const [editingItem, setEditingItem] = useState<QcEquipmentItem | null>(null)
  const [editModalOpen, setEditModalOpen] = useState(false)
  const [settingsModalOpen, setSettingsModalOpen] = useState(false)

  // 搜索防抖草稿（派生状态，无 useEffect + setState）
  const [keywordDraft, setKeywordDraft] = useState<{ base: string; value: string } | null>(null)
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const displayedKeyword =
    keywordDraft && keywordDraft.base === filters.keyword ? keywordDraft.value : filters.keyword

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current)
    }
  }, [])

  const handleKeywordChange = (nextValue: string) => {
    const base = filters.keyword
    setKeywordDraft({ base, value: nextValue })
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current)
    debounceTimerRef.current = setTimeout(() => {
      setFilters({ keyword: nextValue, page: 1 })
    }, 300)
  }

  const handleKeywordSearch = (nextValue: string) => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current)
    setKeywordDraft(null)
    setFilters({ keyword: nextValue, page: 1 })
  }

  // 异步导出状态
  const [exportTaskId, setExportTaskId] = useState<string | null>(null)
  const [exportStartedAt, setExportStartedAt] = useState<number | null>(null)
  const [creatingExport, setCreatingExport] = useState(false)
  const [downloadingExport, setDownloadingExport] = useState(false)

  const handleDownloadExport = async () => {
    if (!exportTaskId) return
    setDownloadingExport(true)
    try {
      const blob = await downloadQcExportBlobClient(exportTaskId)
      const fallback = `QC设备${calType === 'external' ? '外校' : '内校'}到期清单_${filenameDateStamp()}.xlsx`
      saveBlob(blob, exportPolling.result?.file_name || fallback)
    } catch (err) {
      showError(err)
    } finally {
      setDownloadingExport(false)
    }
  }

  const plannedStateParam: 'scheduled' | 'plan_overdue' | undefined =
    filters.planned_state === 'scheduled' || filters.planned_state === 'plan_overdue'
      ? filters.planned_state
      : undefined

  const queryParams = useMemo(
    () => ({
      cal_type: calType,
      due_state: filters.due_state === 'all' ? undefined : filters.due_state,
      planned_state: plannedStateParam,
      keyword: filters.keyword || undefined,
      team_dept_id: filters.team_dept_id || undefined,
      is_ext_physical_send:
        calType === 'external'
          ? filters.is_ext_physical_send === 'true'
            ? true
            : filters.is_ext_physical_send === 'false'
              ? false
              : undefined
          : undefined,
      page: filters.page,
      page_size: filters.page_size,
    }),
    [calType, filters, plannedStateParam],
  )

  const dashboardQuery = useQuery({
    queryKey: queryKeys.qcEquipmentDashboard(queryParams),
    queryFn: () => fetchQcEquipmentDashboardClient(queryParams),
  })

  const settingsQuery = useQuery({
    queryKey: queryKeys.qcEquipmentSettings,
    queryFn: fetchQcEquipmentSettingsClient,
    staleTime: 60_000,
  })

  const lastInvalidatedExportIdRef = useRef<string | null>(null)
  const fetchExportJob = useCallback(
    async (id: string) => {
      const task = await fetchQcExportTaskClient(id)
      const state = mapExportToPollingState(task)
      if (state.status === 'done' && lastInvalidatedExportIdRef.current !== id) {
        lastInvalidatedExportIdRef.current = id
        void refresh([queryKeys.qcEquipmentAuditLogs()])
      }
      return state
    },
    [refresh],
  )

  const exportPolling = usePollingJob<QcExportTaskStatus>({
    jobId: exportTaskId,
    startedAt: exportStartedAt,
    queryKey: queryKeys.qcEquipmentExportTask(exportTaskId),
    fetchJob: fetchExportJob,
  })

  const invalidateDashboard = useCallback(async () => {
    await refresh([
      queryKeys.qcEquipmentDashboard(),
      queryKeys.qcEquipmentList(),
      queryKeys.qcEquipmentDetail(),
      queryKeys.qcEquipmentReminderLogs(),
      queryKeys.qcEquipmentAuditLogs(),
      queryKeys.qcEquipmentSettings,
    ])
  }, [refresh])

  const canPush = !permLoading && can(PERM.qcEquipmentSubmit)
  const canUpdate = !permLoading && can(PERM.qcEquipmentUpdate)
  const canExport = !permLoading && can(PERM.qcEquipmentExport)
  const canApprove = !permLoading && can(PERM.qcEquipmentApprove)

  const handleOpenEdit = useCallback(
    async (equipmentId: string) => {
      try {
        const detail = await fetchQcEquipmentDetailClient(equipmentId)
        setEditingItem(detail)
        setEditModalOpen(true)
      } catch (err) {
        showError(err)
      }
    },
    [showError],
  )

  const handlePushReminders = useCallback(
    async (equipmentIds: string[]) => {
      if (equipmentIds.length === 0) {
        message.warning('请先选择需要推送提醒的设备')
        return
      }
      setPushing(true)
      try {
        const res = await pushQcEquipmentRemindersAction({
          targets: equipmentIds.map((id) => ({ equipment_id: id, cal_type: calType })),
        })
        if (res.mode === 'async') {
          message.info(
            res.message ||
              `已提交 ${res.total_targets} 台设备的后台推送任务，稍后请在「推送与审计」中查看结果`,
          )
        } else {
          const skipSuffix = res.skipped_count > 0 ? `，跳过 ${res.skipped_count} 台` : ''
          message.success(
            `飞书提醒已推送：成功 ${res.sent_count} 人次，失败 ${res.failed_count} 人次${skipSuffix}`,
          )
        }
        setSelectedRowKeys([])
        await invalidateDashboard()
      } catch (err) {
        showError(err)
      } finally {
        setPushing(false)
      }
    },
    [calType, invalidateDashboard, message, showError],
  )

  const handleExportDue = async (scope: 'filtered' | 'selected' | 'alert') => {
    if (scope === 'selected' && selectedRowKeys.length === 0) {
      message.warning('请先勾选需要导出的设备')
      return
    }
    setCreatingExport(true)
    try {
      const isFiltered = scope === 'filtered'
      const isAlert = scope === 'alert'
      const preserveCommonFilters = isFiltered || isAlert
      const task = await createQcEquipmentExportAction({
        mode: calType === 'external' ? 'due_external' : 'due_internal',
        use_user_view: false,
        include_retired: false,
        selected_ids: scope === 'selected' ? selectedRowKeys : [],
        keyword: preserveCommonFilters ? filters.keyword || null : null,
        team_dept_id: preserveCommonFilters ? filters.team_dept_id || null : null,
        due_state: isAlert
          ? 'alert'
          : isFiltered
            ? filters.due_state === 'all'
              ? null
              : filters.due_state
            : null,
        planned_state: isFiltered ? (plannedStateParam ?? null) : null,
        is_ext_physical_send:
          preserveCommonFilters && calType === 'external'
            ? filters.is_ext_physical_send === 'true'
              ? true
              : filters.is_ext_physical_send === 'false'
                ? false
                : null
            : null,
        sort_order: 'asc',
      })
      setExportTaskId(task.id)
      setExportStartedAt(Date.now())
      message.info(isAlert ? '已提交超期/临期预警清单导出任务' : '已提交校准到期清单导出任务')
    } catch (err) {
      showError(err)
    } finally {
      setCreatingExport(false)
    }
  }

  const payload = dashboardQuery.data?.data
  const activeStats = calType === 'external' ? payload?.external_stats : payload?.internal_stats
  const items = payload?.items ?? []
  const total = dashboardQuery.data?.meta?.total ?? 0
  const extPhysicalDays =
    payload?.config.ext_physical_remind_days ?? settingsQuery.data?.ext_physical_remind_days ?? 60
  const extNormalDays =
    payload?.config.ext_remind_days ?? settingsQuery.data?.ext_remind_days ?? 30

  const columns = useMemo<TableColumnsType<QcCalibrationDashboardItem>>(
    () => [
      {
        title: '设备编号',
        dataIndex: 'equipment_code',
        width: 130,
        fixed: isMobile ? undefined : 'left',
        render: (val: string, record) => (
          <Button type="link" size="small" className="p-0" onClick={() => setDetailId(record.equipment_id)}>
            {val}
          </Button>
        ),
      },
      { title: '设备名称', dataIndex: 'name', width: 170, ellipsis: true },
      {
        title: '设备状态',
        dataIndex: 'status',
        width: 90,
        render: (v: string) => (
          <Tag color={STATUS_META[v]?.color ?? 'default'}>{STATUS_META[v]?.label ?? v}</Tag>
        ),
      },
      { title: '归属班组', dataIndex: 'team_name', width: 130, render: (v: string | null) => v || '-' },
      { title: '存放位置', dataIndex: 'location_name', width: 140, render: (v: string | null) => v || '-' },
      {
        title: 'QC 负责人',
        dataIndex: 'owner_name',
        width: 130,
        render: (v: string | null) => (v ? <UserLabel name={v} avatarSize={20} /> : '-'),
      },
      ...(calType === 'external'
        ? [
            {
              title: '实物送外',
              dataIndex: 'is_ext_physical_send',
              width: 110,
              render: (v: boolean, record: QcCalibrationDashboardItem) =>
                v ? (
                  <Tag color="warning">送外({record.lead_days}天)</Tag>
                ) : (
                  <Tag>常规({record.lead_days}天)</Tag>
                ),
            },
          ]
        : []),
      {
        title: '到期状态',
        dataIndex: 'due_state',
        width: 145,
        render: (v: string, record: QcCalibrationDashboardItem) => {
          const meta = DUE_STATE_META[v] ?? { label: v, color: 'default' }
          const suffix =
            record.days_remaining !== null && record.days_remaining !== undefined
              ? ` (${record.days_remaining}天)`
              : ''
          return (
            <Tag color={meta.color}>
              {meta.label}
              {suffix}
            </Tag>
          )
        },
      },
      { title: '下次校准日期', dataIndex: 'next_cal_date', width: 120, render: (v: string | null) => v || '-' },
      {
        title: '计划校准状态',
        dataIndex: 'planned_cal_date',
        width: 165,
        render: (v: string | null, record) => {
          if (!v || record.planned_state === 'none') {
            return <span className="text-[var(--ant-color-text-tertiary)]">未标记</span>
          }
          return (
            <Space size={4}>
              <Tag color={record.planned_state === 'plan_overdue' ? 'error' : 'processing'}>
                {record.planned_state === 'plan_overdue' ? '计划已逾期' : '已安排'} {v}
              </Tag>
            </Space>
          )
        },
      },
      {
        title: '校准依据',
        dataIndex: 'cal_basis',
        width: 180,
        ellipsis: true,
        render: (v: string | null) => v || '-',
      },
      {
        title: '操作',
        key: 'actions',
        fixed: isMobile ? undefined : 'right',
        width: 245,
        render: (_, record) => {
          const scheduleBlockedByState =
            record.due_state === 'unset' || record.due_state === 'not_required'
          const scheduleDisabled = !record.can_schedule || scheduleBlockedByState
          const scheduleTooltip = !record.can_schedule
            ? '仅本班组维护人、管理员或该方向校准提醒接收人可操作'
            : record.due_state === 'unset'
              ? '请先维护下次校准日期后再标记已安排校准'
              : record.due_state === 'not_required'
                ? '免校准设备无需标记安排'
                : undefined
          return (
            <Space size={4}>
              <Tooltip title={scheduleTooltip}>
                <Button
                  type="link"
                  size="small"
                  icon={<CalendarOutlined />}
                  disabled={scheduleDisabled}
                  onClick={() => setScheduleTarget(record)}
                >
                  标记安排
                </Button>
              </Tooltip>
            {canUpdate && record.can_edit ? (
              <Button
                type="link"
                size="small"
                onClick={() => void handleOpenEdit(record.equipment_id)}
              >
                更新日期
              </Button>
            ) : !record.can_edit && record.can_schedule ? (
              <Button
                type="link"
                size="small"
                onClick={() => setCalRecordTarget(record)}
              >
                回填校准
              </Button>
            ) : canUpdate ? (
              <Tooltip title="仅本班组维护人、管理员或该方向校准提醒接收人可更新">
                <Button type="link" size="small" disabled>
                  更新日期
                </Button>
              </Tooltip>
            ) : null}
              {canPush ? (
                <Popconfirm
                  title={`向 ${record.equipment_code} 负责人及校准人推送飞书提醒卡片？`}
                  onConfirm={() => void handlePushReminders([record.equipment_id])}
                >
                  <Button type="link" size="small" icon={<BellOutlined />}>
                    推送
                  </Button>
                </Popconfirm>
              ) : null}
            </Space>
          )
        },
      },
    ],
    [calType, canPush, canUpdate, handleOpenEdit, handlePushReminders, isMobile],
  )

  const toggleDueStateFilter = (state: string) => {
    setFilters({
      due_state: filters.due_state === state ? 'all' : state,
      planned_state: '',
      page: 1,
    })
  }

  const togglePlannedStateFilter = (state: 'scheduled' | 'plan_overdue') => {
    setFilters({
      planned_state: filters.planned_state === state ? '' : state,
      due_state: 'all',
      page: 1,
    })
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="max-w-full overflow-x-auto md:overflow-visible">
          <Segmented
            size={isMobile ? 'small' : 'middle'}
            value={calType}
            onChange={(val) => {
              setSelectedRowKeys([])
              setFilters({
                cal_type: String(val),
                is_ext_physical_send: '',
                page: 1,
              })
            }}
            options={[
              {
                label: `外部校准看板（超期 ${payload?.external_stats.overdue ?? 0} / 临期 ${payload?.external_stats.due_soon ?? 0}）`,
                value: 'external',
              },
              {
                label: `内部校准看板（超期 ${payload?.internal_stats.overdue ?? 0} / 临期 ${payload?.internal_stats.due_soon ?? 0}）`,
                value: 'internal',
              },
            ]}
          />
        </div>
        <Space wrap>
          {canPush && selectedRowKeys.length > 0 ? (
            <Popconfirm
              title={`确认向已勾选的 ${selectedRowKeys.length} 台设备发送飞书校准提醒卡片？`}
              onConfirm={() => void handlePushReminders(selectedRowKeys)}
            >
              <Button type="primary" icon={<BellOutlined />} loading={pushing}>
                批量推送提醒（{selectedRowKeys.length}）
              </Button>
            </Popconfirm>
          ) : null}
          {canExport ? (
            <>
              <Button
                type="primary"
                ghost
                icon={<DownloadOutlined />}
                loading={creatingExport}
                onClick={() => void handleExportDue('alert')}
              >
                导出超期/临期清单
              </Button>
              <Button
                icon={<DownloadOutlined />}
                loading={creatingExport}
                onClick={() => void handleExportDue('filtered')}
              >
                导出当前到期清单
              </Button>
              {selectedRowKeys.length > 0 ? (
                <Button
                  icon={<DownloadOutlined />}
                  loading={creatingExport}
                  onClick={() => void handleExportDue('selected')}
                >
                  导出勾选（{selectedRowKeys.length}）
                </Button>
              ) : null}
            </>
          ) : null}
          {canApprove ? (
            <Button icon={<SettingOutlined />} onClick={() => setSettingsModalOpen(true)}>
              配置提醒规则
            </Button>
          ) : null}
          <Button
            icon={<ReloadOutlined />}
            aria-label="刷新"
            onClick={() => void dashboardQuery.refetch()}
          />
        </Space>
      </div>

      {activeStats ? (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4 xl:grid-cols-6">
          <StatCard
            label="已超期"
            value={activeStats.overdue}
            tone="error"
            active={filters.due_state === 'overdue'}
            onClick={() => toggleDueStateFilter('overdue')}
          />
          <StatCard
            label="即将到期"
            value={activeStats.due_soon}
            tone="warning"
            active={filters.due_state === 'due_soon'}
            onClick={() => toggleDueStateFilter('due_soon')}
          />
          <StatCard
            label="已标记安排"
            value={activeStats.planned}
            tone="brand"
            hint="计划日前暂停自动催办"
            active={filters.planned_state === 'scheduled'}
            onClick={() => togglePlannedStateFilter('scheduled')}
          />
          <StatCard
            label="计划已逾期"
            value={activeStats.plan_overdue}
            tone="crimson"
            hint="超计划日未回填，已恢复催办"
            active={filters.planned_state === 'plan_overdue'}
            onClick={() => togglePlannedStateFilter('plan_overdue')}
          />
          <StatCard
            label="正常在期"
            value={activeStats.normal}
            tone="success"
            active={filters.due_state === 'normal'}
            onClick={() => toggleDueStateFilter('normal')}
          />
          <StatCard
            label="未设日期"
            value={activeStats.unset}
            hint="需校准但未填下次日期"
            active={filters.due_state === 'unset'}
            onClick={() => toggleDueStateFilter('unset')}
          />
        </div>
      ) : null}

      {exportTaskId ? (
        <Alert
          type={
            exportPolling.phase === 'done'
              ? 'success'
              : exportPolling.phase === 'failed'
                ? 'error'
                : 'info'
          }
          showIcon
          title={
            exportPolling.phase === 'done'
              ? `到期清单已导出完成（共 ${exportPolling.result?.row_count ?? 0} 条）`
              : exportPolling.phase === 'failed'
                ? `导出失败：${exportPolling.errorMessage || '请重试'}`
                : '正在生成校准到期清单 Excel...'
          }
          action={
            <Space orientation={isMobile ? 'vertical' : 'horizontal'}>
              {exportPolling.phase === 'done' ? (
                <Button
                  type="primary"
                  size="small"
                  icon={<DownloadOutlined />}
                  loading={downloadingExport}
                  onClick={() => void handleDownloadExport()}
                >
                  下载 Excel
                </Button>
              ) : null}
              <Button
                size="small"
                onClick={() => {
                  setExportTaskId(null)
                  setExportStartedAt(null)
                }}
              >
                关闭
              </Button>
            </Space>
          }
        />
      ) : null}

      <Card size="small">
        <div className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center">
          <div className="w-full shrink-0 md:w-64">
            <Input.Search
              allowClear
              className="w-full"
              placeholder="搜索编号 / 设备名称 / 依据"
              value={displayedKeyword}
              onChange={(e) => handleKeywordChange(e.target.value)}
              onSearch={handleKeywordSearch}
            />
          </div>
          <div className="w-full shrink-0 md:w-48">
            <Select
              className="w-full"
              value={filters.due_state}
              options={[
                { value: 'all', label: '全部到期状态' },
                { value: 'alert', label: '待校准预警（超期+临期）' },
                { value: 'overdue', label: '已超期' },
                { value: 'due_soon', label: '即将到期' },
                { value: 'normal', label: '正常' },
                { value: 'unset', label: '未设日期' },
              ]}
              onChange={(val) => setFilters({ due_state: val, page: 1 })}
            />
          </div>
          <div className="w-full shrink-0 md:w-40">
            <Select
              allowClear
              className="w-full"
              placeholder="计划安排状态"
              value={filters.planned_state || undefined}
              options={[
                { value: 'scheduled', label: '已标记安排' },
                { value: 'plan_overdue', label: '计划已逾期' },
              ]}
              onChange={(val) => setFilters({ planned_state: val ?? '', page: 1 })}
            />
          </div>
          <div className="w-full shrink-0 md:w-52">
            <DepartmentTreeSelect
              allowClear
              value={filters.team_dept_id || undefined}
              placeholder="按归属班组筛选"
              onChange={(val) => setFilters({ team_dept_id: val ?? '', page: 1 })}
            />
          </div>
          {calType === 'external' ? (
            <div className="w-full shrink-0 md:w-48">
              <Select
                allowClear
                className="w-full"
                placeholder="实物送外方式"
                value={filters.is_ext_physical_send || undefined}
                options={[
                  { value: 'true', label: `实物送外（${extPhysicalDays}天）` },
                  { value: 'false', label: `常规现场（${extNormalDays}天）` },
                ]}
                onChange={(val) => setFilters({ is_ext_physical_send: val ?? '', page: 1 })}
              />
            </div>
          ) : null}
        </div>
      </Card>

      {dashboardQuery.isError ? (
        <DataUnavailable error={dashboardQuery.error} onRetry={() => void dashboardQuery.refetch()} />
      ) : (
        <Table<QcCalibrationDashboardItem>
          rowKey="equipment_id"
          size="small"
          loading={dashboardQuery.isLoading}
          dataSource={items}
          columns={columns}
          scroll={{ x: 'max-content' }}
          rowClassName={(record) =>
            record.planned_state === 'plan_overdue' ||
            (record.due_state === 'overdue' && record.planned_state !== 'scheduled')
              ? '[&>td]:bg-[var(--ant-color-error-bg)] hover:[&>td]:bg-[var(--ant-color-error-bg-hover)]'
              : ''
          }
          rowSelection={
            canPush || canExport
              ? {
                  selectedRowKeys,
                  onChange: (keys) => setSelectedRowKeys(keys.map(String)),
                }
              : undefined
          }
          pagination={{
            current: filters.page,
            pageSize: filters.page_size,
            total,
            simple: isMobile,
            showSizeChanger: !isMobile,
            showTotal: isMobile ? undefined : (t) => `共 ${t} 台需校准设备`,
            onChange: (page, pageSize) => setFilters({ page, page_size: pageSize }),
          }}
        />
      )}

      <EquipmentDetailDrawer equipmentId={detailId} onClose={() => setDetailId(null)} />

      <ScheduleCalibrationModal
        open={Boolean(scheduleTarget)}
        equipmentId={scheduleTarget?.equipment_id ?? null}
        equipmentCode={scheduleTarget?.equipment_code ?? ''}
        equipmentName={scheduleTarget?.name ?? ''}
        calType={calType}
        onClose={() => setScheduleTarget(null)}
        onSuccess={() => {
          setScheduleTarget(null)
          void invalidateDashboard()
        }}
      />

      <UpdateCalibrationModal
        open={Boolean(calRecordTarget)}
        record={calRecordTarget}
        calType={calType}
        onClose={() => setCalRecordTarget(null)}
        onSuccess={() => {
          setCalRecordTarget(null)
          void invalidateDashboard()
        }}
      />

      <EquipmentFormModal
        open={editModalOpen}
        editingItem={editingItem}
        onClose={() => {
          setEditModalOpen(false)
          setEditingItem(null)
        }}
        onSuccess={() => {
          setEditModalOpen(false)
          setEditingItem(null)
          void invalidateDashboard()
        }}
      />

      <ReminderSettingsModal
        open={settingsModalOpen}
        initialSettings={settingsQuery.data ?? null}
        onClose={() => setSettingsModalOpen(false)}
        onSaved={() => {
          setSettingsModalOpen(false)
          void invalidateDashboard()
        }}
      />
    </div>
  )
}
