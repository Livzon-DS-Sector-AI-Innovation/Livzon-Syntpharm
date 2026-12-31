'use client'

import { type Ref, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Col,
  DatePicker,
  Divider,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Row,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  Tooltip,
  TreeSelect,
} from 'antd'
import type { TableColumnsType, TableProps } from 'antd'
import {
  DeleteOutlined,
  DownloadOutlined,
  FilterOutlined,
  SettingOutlined,
  UploadOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import { useQuery } from '@tanstack/react-query'
import {
  batchDeleteQcEquipmentsAction,
  createQcEquipmentExportAction,
  deleteQcEquipmentAction,
  reactivateQcEquipmentAction,
  resetQcEquipmentUserViewAction,
  saveQcEquipmentUserViewAction,
} from '@/actions/qc-equipment'
import { useAppError } from '@/components/common/AppErrorProvider'
import { DataUnavailable } from '@/components/common/DataUnavailable'
import DepartmentTreeSelect from '@/components/common/DepartmentTreeSelect'
import PersonSelect, { type PickedPerson } from '@/components/common/PersonSelect'
import { UserLabel } from '@/components/common/UserAvatar'
import { StatCard } from '@/components/ui'
import { useListRefresh } from '@/hooks/useListRefresh'
import { useIsMobile } from '@/hooks/useMediaQuery'
import { usePermission } from '@/hooks/usePermission'
import { usePollingJob, type PollingJobState } from '@/hooks/usePollingJob'
import { useUrlFilterState } from '@/hooks/useUrlFilterState'
import {
  downloadQcExportBlobClient,
  fetchQcEquipmentLocationsClient,
  fetchQcEquipmentSettingsClient,
  fetchQcEquipmentViewClient,
  fetchQcEquipmentsClient,
  fetchQcExportTaskClient,
} from '@/lib/api/client/qc-equipment'
import { PERM } from '@/lib/permissions/codes'
import { queryKeys } from '@/lib/query/keys'
import { filenameDateStamp, saveBlob } from '@/lib/utils/download'
import type {
  QcEquipmentItem,
  QcEquipmentListQuery,
  QcExportTaskStatus,
  QcLocationNode,
} from '@/types/qc-equipment'
import { BatchImportModal } from './BatchImportModal'
import {
  ALL_QC_COLUMN_KEYS,
  DUE_STATE_META,
  QC_EQUIPMENT_COLUMNS,
  STATUS_META,
  STATUS_OPTIONS,
} from './columnDefs'
import { EquipmentDetailDrawer } from './EquipmentDetailDrawer'
import { EquipmentFormModal } from './EquipmentFormModal'

interface LocationTreeOption {
  value: string
  title: string
  children?: LocationTreeOption[]
}

function toLocationOptions(nodes: QcLocationNode[]): LocationTreeOption[] {
  return nodes.map((n) => ({
    value: n.id,
    title: n.name,
    children: n.children && n.children.length > 0 ? toLocationOptions(n.children) : undefined,
  }))
}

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

function orderColumnsByCanonical(keys: string[]): string[] {
  const selected = new Set(keys)
  return ALL_QC_COLUMN_KEYS.filter((k) => selected.has(k))
}

const DEFAULT_FILTERS = {
  keyword: '',
  include_retired: false,
  statuses: [] as string[],
  equipment_code: '',
  name: '',
  team_dept_id: '',
  location_id: '',
  owner_user_id: '',
  manufacturer: '',
  model_spec: '',
  serial_no: '',
  asset_no: '',
  remarks: '',
  commissioning_from: '',
  commissioning_to: '',
  need_ext_calibration: '',
  is_ext_physical_send: '',
  ext_cal_cycle_months: '',
  ext_due_states: [] as string[],
  ext_cal_agency: '',
  ext_cal_basis: '',
  ext_cal_params: '',
  last_ext_from: '',
  last_ext_to: '',
  ext_next_from: '',
  ext_next_to: '',
  ext_planned_from: '',
  ext_planned_to: '',
  need_int_calibration: '',
  int_cal_cycle_months: '',
  int_due_states: [] as string[],
  int_cal_basis: '',
  int_cal_params: '',
  last_int_from: '',
  last_int_to: '',
  int_next_from: '',
  int_next_to: '',
  int_planned_from: '',
  int_planned_to: '',
  sort_by: 'equipment_code',
  sort_order: 'asc',
  page: 1,
  page_size: 20,
}

export interface EquipmentLedgerTabHandle {
  openCreate: () => void
  refresh: () => void
}

interface EquipmentLedgerTabProps {
  ref?: Ref<EquipmentLedgerTabHandle>
}

export function EquipmentLedgerTab({ ref }: EquipmentLedgerTabProps = {}) {
  const { message, modal, showError } = useAppError()
  const { can, loading: permLoading } = usePermission()
  const isMobile = useIsMobile()
  const refresh = useListRefresh()

  const [filters, setFilters, resetFilters] = useUrlFilterState({
    defaults: DEFAULT_FILTERS,
    transientKeys: ['page', 'page_size'],
    prefix: 'qc_',
  })

  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [selectedRowKeys, setSelectedRowKeys] = useState<string[]>([])
  const [batchDeleting, setBatchDeleting] = useState(false)
  const [detailId, setDetailId] = useState<string | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [editingItem, setEditingItem] = useState<QcEquipmentItem | null>(null)
  const [importOpen, setImportOpen] = useState(false)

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

  const handleResetFilters = () => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current)
    setKeywordDraft(null)
    resetFilters()
  }

  // 自定义列弹窗
  const [columnModalOpen, setColumnModalOpen] = useState(false)
  const [draftColumns, setDraftColumns] = useState<string[]>(ALL_QC_COLUMN_KEYS)
  const [savingView, setSavingView] = useState(false)

  // 退役设备重新启用弹窗
  const [reactivatingItem, setReactivatingItem] = useState<QcEquipmentItem | null>(null)
  const [reactivating, setReactivating] = useState(false)
  const [reactivateForm] = Form.useForm()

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
      saveBlob(blob, exportPolling.result?.file_name || `QC设备台账导出_${filenameDateStamp()}.xlsx`)
    } catch (err) {
      showError(err)
    } finally {
      setDownloadingExport(false)
    }
  }

  const listParams = useMemo<QcEquipmentListQuery>(() => {
    const parseTriBool = (v: string) => (v === 'true' ? true : v === 'false' ? false : undefined)
    const parseOptInt = (v: string) => {
      if (!v) return undefined
      const n = Number(v)
      return Number.isInteger(n) && n >= 1 ? n : undefined
    }
    return {
      keyword: filters.keyword || undefined,
      include_retired: filters.include_retired,
      statuses: filters.statuses.length > 0 ? [...filters.statuses] : undefined,
      equipment_code: filters.equipment_code || undefined,
      name: filters.name || undefined,
      team_dept_id: filters.team_dept_id || undefined,
      location_id: filters.location_id || undefined,
      owner_user_id: filters.owner_user_id || undefined,
      manufacturer: filters.manufacturer || undefined,
      model_spec: filters.model_spec || undefined,
      serial_no: filters.serial_no || undefined,
      asset_no: filters.asset_no || undefined,
      remarks: filters.remarks || undefined,
      commissioning_from: filters.commissioning_from || undefined,
      commissioning_to: filters.commissioning_to || undefined,
      need_ext_calibration: parseTriBool(filters.need_ext_calibration),
      is_ext_physical_send: parseTriBool(filters.is_ext_physical_send),
      ext_cal_cycle_months: parseOptInt(filters.ext_cal_cycle_months),
      ext_due_states: filters.ext_due_states.length > 0 ? [...filters.ext_due_states] : undefined,
      ext_cal_agency: filters.ext_cal_agency || undefined,
      ext_cal_basis: filters.ext_cal_basis || undefined,
      ext_cal_params: filters.ext_cal_params || undefined,
      last_ext_from: filters.last_ext_from || undefined,
      last_ext_to: filters.last_ext_to || undefined,
      ext_next_from: filters.ext_next_from || undefined,
      ext_next_to: filters.ext_next_to || undefined,
      ext_planned_from: filters.ext_planned_from || undefined,
      ext_planned_to: filters.ext_planned_to || undefined,
      need_int_calibration: parseTriBool(filters.need_int_calibration),
      int_cal_cycle_months: parseOptInt(filters.int_cal_cycle_months),
      int_due_states: filters.int_due_states.length > 0 ? [...filters.int_due_states] : undefined,
      int_cal_basis: filters.int_cal_basis || undefined,
      int_cal_params: filters.int_cal_params || undefined,
      last_int_from: filters.last_int_from || undefined,
      last_int_to: filters.last_int_to || undefined,
      int_next_from: filters.int_next_from || undefined,
      int_next_to: filters.int_next_to || undefined,
      int_planned_from: filters.int_planned_from || undefined,
      int_planned_to: filters.int_planned_to || undefined,
      sort_by: filters.sort_by || 'equipment_code',
      sort_order: filters.sort_order === 'desc' ? 'desc' : 'asc',
      page: filters.page,
      page_size: filters.page_size,
    }
  }, [filters])

  const activeAdvancedFilterCount = useMemo(() => {
    const singleValues = [
      listParams.statuses,
      listParams.equipment_code,
      listParams.name,
      listParams.team_dept_id,
      listParams.location_id,
      listParams.owner_user_id,
      listParams.manufacturer,
      listParams.model_spec,
      listParams.serial_no,
      listParams.asset_no,
      listParams.remarks,
      listParams.need_ext_calibration,
      listParams.is_ext_physical_send,
      listParams.ext_cal_cycle_months,
      listParams.ext_due_states,
      listParams.ext_cal_agency,
      listParams.ext_cal_basis,
      listParams.ext_cal_params,
      listParams.need_int_calibration,
      listParams.int_cal_cycle_months,
      listParams.int_due_states,
      listParams.int_cal_basis,
      listParams.int_cal_params,
    ]
    const dateRangePairs: Array<[string | undefined, string | undefined]> = [
      [listParams.commissioning_from, listParams.commissioning_to],
      [listParams.last_ext_from, listParams.last_ext_to],
      [listParams.ext_next_from, listParams.ext_next_to],
      [listParams.ext_planned_from, listParams.ext_planned_to],
      [listParams.last_int_from, listParams.last_int_to],
      [listParams.int_next_from, listParams.int_next_to],
      [listParams.int_planned_from, listParams.int_planned_to],
    ]
    const singleCount = singleValues.filter((v) => v !== undefined).length
    const rangeCount = dateRangePairs.filter(([from, to]) => Boolean(from || to)).length
    return singleCount + rangeCount
  }, [listParams])

  const listQuery = useQuery({
    queryKey: queryKeys.qcEquipmentList(listParams),
    queryFn: () => fetchQcEquipmentsClient(listParams),
  })
  const { refetch: refetchList } = listQuery

  useImperativeHandle(
    ref,
    () => ({
      openCreate: () => {
        setEditingItem(null)
        setFormOpen(true)
      },
      refresh: () => {
        void refetchList()
      },
    }),
    [refetchList],
  )

  const viewQuery = useQuery({
    queryKey: queryKeys.qcEquipmentView,
    queryFn: fetchQcEquipmentViewClient,
    staleTime: 60_000,
  })

  const locationQuery = useQuery({
    queryKey: queryKeys.qcEquipmentLocations,
    queryFn: fetchQcEquipmentLocationsClient,
    staleTime: 60_000,
  })

  const settingsQuery = useQuery({
    queryKey: queryKeys.qcEquipmentSettings,
    queryFn: fetchQcEquipmentSettingsClient,
    staleTime: 60_000,
  })
  const extPhysicalDays = settingsQuery.data?.ext_physical_remind_days ?? 60
  const extNormalDays = settingsQuery.data?.ext_remind_days ?? 30

  const locationOptions = useMemo(
    () => toLocationOptions(locationQuery.data ?? []),
    [locationQuery.data],
  )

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

  const visibleColumnKeys = useMemo(() => {
    const configured = viewQuery.data?.visible_columns
    if (!configured || configured.length === 0) return ALL_QC_COLUMN_KEYS
    const valid = configured.filter((k) => ALL_QC_COLUMN_KEYS.includes(k))
    return valid.length > 0 ? valid : ALL_QC_COLUMN_KEYS
  }, [viewQuery.data?.visible_columns])

  const invalidateLedger = useCallback(async () => {
    await refresh([
      queryKeys.qcEquipmentList(),
      queryKeys.qcEquipmentDetail(),
      queryKeys.qcEquipmentDashboard(),
      queryKeys.qcEquipmentAuditLogs(),
    ])
  }, [refresh])

  const handleDelete = useCallback(
    async (item: QcEquipmentItem) => {
      try {
        await deleteQcEquipmentAction(item.id)
        setSelectedRowKeys((prev) => prev.filter((id) => id !== item.id))
        message.success(`已软删除误录设备 ${item.equipment_code}，编号已释放可复用`)
        await invalidateLedger()
      } catch (err) {
        showError(err)
      }
    },
    [invalidateLedger, message, showError],
  )

  const handleReactivate = async (values: { target_status: 'normal' | 'running' | 'maintenance' | 'other'; reason?: string }) => {
    if (!reactivatingItem) return
    setReactivating(true)
    try {
      await reactivateQcEquipmentAction(reactivatingItem.id, {
        target_status: values.target_status,
        reason: values.reason?.trim() || null,
      })
      message.success(`设备 ${reactivatingItem.equipment_code} 已重新启用`)
      setReactivatingItem(null)
      reactivateForm.resetFields()
      await invalidateLedger()
    } catch (err) {
      showError(err)
    } finally {
      setReactivating(false)
    }
  }

  const handleCreateExport = async (scope: 'filtered' | 'selected') => {
    if (scope === 'selected' && selectedRowKeys.length === 0) {
      message.warning('请先勾选需要导出的设备')
      return
    }
    setCreatingExport(true)
    try {
      const isFiltered = scope === 'filtered'
      const task = await createQcEquipmentExportAction({
        mode: 'ledger',
        use_user_view: true,
        columns: visibleColumnKeys,
        selected_ids: scope === 'selected' ? selectedRowKeys : [],
        keyword: isFiltered ? (listParams.keyword ?? null) : null,
        include_retired: isFiltered ? Boolean(listParams.include_retired) : true,
        statuses: isFiltered ? (listParams.statuses ?? []) : [],
        equipment_code: isFiltered ? (listParams.equipment_code ?? null) : null,
        name: isFiltered ? (listParams.name ?? null) : null,
        manufacturer: isFiltered ? (listParams.manufacturer ?? null) : null,
        model_spec: isFiltered ? (listParams.model_spec ?? null) : null,
        serial_no: isFiltered ? (listParams.serial_no ?? null) : null,
        asset_no: isFiltered ? (listParams.asset_no ?? null) : null,
        ext_cal_agency: isFiltered ? (listParams.ext_cal_agency ?? null) : null,
        ext_cal_basis: isFiltered ? (listParams.ext_cal_basis ?? null) : null,
        ext_cal_params: isFiltered ? (listParams.ext_cal_params ?? null) : null,
        int_cal_basis: isFiltered ? (listParams.int_cal_basis ?? null) : null,
        int_cal_params: isFiltered ? (listParams.int_cal_params ?? null) : null,
        remarks: isFiltered ? (listParams.remarks ?? null) : null,
        team_dept_id: isFiltered ? (listParams.team_dept_id ?? null) : null,
        location_id: isFiltered ? (listParams.location_id ?? null) : null,
        owner_user_id: isFiltered ? (listParams.owner_user_id ?? null) : null,
        need_ext_calibration: isFiltered ? (listParams.need_ext_calibration ?? null) : null,
        is_ext_physical_send: isFiltered ? (listParams.is_ext_physical_send ?? null) : null,
        need_int_calibration: isFiltered ? (listParams.need_int_calibration ?? null) : null,
        ext_cal_cycle_months: isFiltered ? (listParams.ext_cal_cycle_months ?? null) : null,
        int_cal_cycle_months: isFiltered ? (listParams.int_cal_cycle_months ?? null) : null,
        ext_due_state: null,
        ext_due_states: isFiltered ? (listParams.ext_due_states ?? []) : [],
        int_due_state: null,
        int_due_states: isFiltered ? (listParams.int_due_states ?? []) : [],
        commissioning_from: isFiltered ? (listParams.commissioning_from ?? null) : null,
        commissioning_to: isFiltered ? (listParams.commissioning_to ?? null) : null,
        last_ext_from: isFiltered ? (listParams.last_ext_from ?? null) : null,
        last_ext_to: isFiltered ? (listParams.last_ext_to ?? null) : null,
        ext_next_from: isFiltered ? (listParams.ext_next_from ?? null) : null,
        ext_next_to: isFiltered ? (listParams.ext_next_to ?? null) : null,
        ext_planned_from: isFiltered ? (listParams.ext_planned_from ?? null) : null,
        ext_planned_to: isFiltered ? (listParams.ext_planned_to ?? null) : null,
        last_int_from: isFiltered ? (listParams.last_int_from ?? null) : null,
        last_int_to: isFiltered ? (listParams.last_int_to ?? null) : null,
        int_next_from: isFiltered ? (listParams.int_next_from ?? null) : null,
        int_next_to: isFiltered ? (listParams.int_next_to ?? null) : null,
        int_planned_from: isFiltered ? (listParams.int_planned_from ?? null) : null,
        int_planned_to: isFiltered ? (listParams.int_planned_to ?? null) : null,
        sort_by: listParams.sort_by ?? null,
        sort_order: listParams.sort_order ?? 'asc',
      })
      setExportTaskId(task.id)
      setExportStartedAt(Date.now())
      message.info('已提交后台导出任务，生成完成后可立即下载')
    } catch (err) {
      showError(err)
    } finally {
      setCreatingExport(false)
    }
  }

  const handleSaveView = async () => {
    const ordered = orderColumnsByCanonical(draftColumns)
    if (ordered.length === 0) {
      message.warning('请至少保留一列')
      return
    }
    setSavingView(true)
    try {
      await saveQcEquipmentUserViewAction({ visible_columns: ordered })
      message.success('个人列视图已保存')
      setColumnModalOpen(false)
      await refresh([queryKeys.qcEquipmentView])
    } catch (err) {
      showError(err)
    } finally {
      setSavingView(false)
    }
  }

  const handleResetView = async () => {
    setSavingView(true)
    try {
      await resetQcEquipmentUserViewAction()
      setDraftColumns(ALL_QC_COLUMN_KEYS)
      message.success('已恢复系统默认全列视图')
      setColumnModalOpen(false)
      await refresh([queryKeys.qcEquipmentView])
    } catch (err) {
      showError(err)
    } finally {
      setSavingView(false)
    }
  }

  const canUpdate = !permLoading && can(PERM.qcEquipmentUpdate)
  const canDelete = !permLoading && can(PERM.qcEquipmentDelete)
  const canImport = !permLoading && can(PERM.qcEquipmentImport)
  const canExport = !permLoading && can(PERM.qcEquipmentExport)
  const canApprove = !permLoading && can(PERM.qcEquipmentApprove)

  const columns = useMemo<TableColumnsType<QcEquipmentItem>>(() => {
    const colMap = new Map(QC_EQUIPMENT_COLUMNS.map((c) => [c.key, c]))
    const renderDueState = (state: string, days: number | null | undefined) => {
      const meta = DUE_STATE_META[state] ?? { label: state, color: 'default' }
      const suffix = days !== null && days !== undefined ? ` (${days}天)` : ''
      return <Tag color={meta.color}>{meta.label}{suffix}</Tag>
    }

    const dynamicCols: TableColumnsType<QcEquipmentItem> = visibleColumnKeys
      .map((key) => colMap.get(key))
      .filter((meta): meta is NonNullable<typeof meta> => Boolean(meta))
      .map((meta) => {
        const sortOrder =
          filters.sort_by === meta.key
            ? filters.sort_order === 'desc'
              ? ('descend' as const)
              : ('ascend' as const)
            : null

        const baseCol: TableColumnsType<QcEquipmentItem>[number] = {
          title: meta.label,
          dataIndex: meta.key,
          key: meta.key,
          width: meta.defaultWidth,
          ellipsis: true,
          sorter: meta.sortable ? true : false,
          sortOrder: meta.sortable ? sortOrder : undefined,
        }

        if (meta.key === 'equipment_code') {
          return {
            ...baseCol,
            fixed: isMobile ? undefined : 'left',
            render: (val: string, record) => (
              <Button type="link" size="small" className="p-0" onClick={() => setDetailId(record.id)}>
                {val}
              </Button>
            ),
          }
        }
        if (meta.key === 'status') {
          return {
            ...baseCol,
            render: (val: string) => {
              const info = STATUS_META[val] ?? { label: val, color: 'default' }
              return <Tag color={info.color}>{info.label}</Tag>
            },
          }
        }
        if (meta.key === 'owner_name') {
          return {
            ...baseCol,
            render: (val: string | null) => (val ? <UserLabel name={val} avatarSize={20} /> : '-'),
          }
        }
        if (meta.key === 'need_ext_calibration' || meta.key === 'need_int_calibration') {
          return {
            ...baseCol,
            render: (val: boolean) => (val ? <Tag color="processing">需要</Tag> : <Tag>免校</Tag>),
          }
        }
        if (meta.key === 'is_ext_physical_send') {
          return {
            ...baseCol,
            render: (val: boolean, record) =>
              record.need_ext_calibration ? (
                val ? (
                  <Tag color="warning">实物送外</Tag>
                ) : (
                  <Tag>现场</Tag>
                )
              ) : (
                '-'
              ),
          }
        }
        if (meta.key === 'ext_due_state') {
          return {
            ...baseCol,
            render: (_: unknown, record) => renderDueState(record.ext_due_state, record.ext_days_remaining),
          }
        }
        if (meta.key === 'int_due_state') {
          return {
            ...baseCol,
            render: (_: unknown, record) => renderDueState(record.int_due_state, record.int_days_remaining),
          }
        }
        return {
          ...baseCol,
          render: (val: unknown) => (val !== null && val !== undefined && val !== '' ? String(val) : '-'),
        }
      })

    dynamicCols.push({
      title: '操作',
      key: 'actions',
      fixed: isMobile ? undefined : 'right',
      width: 210,
      render: (_, record) => (
        <Space size={4}>
          <Button type="link" size="small" onClick={() => setDetailId(record.id)}>
            详情
          </Button>
          {canUpdate && record.status !== 'retired' ? (
            <Tooltip title={record.can_edit ? undefined : '仅本班组或管理员可编辑'}>
              <Button
                type="link"
                size="small"
                disabled={!record.can_edit}
                onClick={() => {
                  setEditingItem(record)
                  setFormOpen(true)
                }}
              >
                编辑
              </Button>
            </Tooltip>
          ) : null}
          {canApprove && record.status === 'retired' ? (
            <Button
              type="link"
              size="small"
              onClick={() => {
                setReactivatingItem(record)
                reactivateForm.setFieldsValue({ target_status: 'normal', reason: '' })
              }}
            >
              重新启用
            </Button>
          ) : null}
          {canDelete && record.status !== 'retired' ? (
            <Popconfirm
              title={`确认软删除误录设备 ${record.equipment_code}？`}
              description="仅限误录数据清理，删除后编号可复用且永久记录审计日志。"
              onConfirm={() => void handleDelete(record)}
            >
              <Button type="link" size="small" danger>
                删除
              </Button>
            </Popconfirm>
          ) : null}
        </Space>
      ),
    })

    return dynamicCols
  }, [
    visibleColumnKeys,
    filters.sort_by,
    filters.sort_order,
    canUpdate,
    canApprove,
    canDelete,
    isMobile,
    reactivateForm,
    handleDelete,
  ])

  const handleTableChange: TableProps<QcEquipmentItem>['onChange'] = (
    pagination,
    _filters,
    sorter,
    extra,
  ) => {
    const patch: Partial<typeof DEFAULT_FILTERS> = {
      page: pagination.current ?? 1,
      page_size: pagination.pageSize ?? 20,
    }
    if (extra.action === 'sort' && !Array.isArray(sorter)) {
      if (sorter.order && sorter.field) {
        patch.sort_by = String(sorter.field)
        patch.sort_order = sorter.order === 'descend' ? 'desc' : 'asc'
      } else {
        patch.sort_by = 'equipment_code'
        patch.sort_order = 'asc'
      }
      patch.page = 1
    }
    setFilters(patch)
  }

  const summary = listQuery.data?.data.status_summary
  const items = listQuery.data?.data.items ?? []
  const total = listQuery.data?.meta?.total ?? 0

  const handleBatchDelete = () => {
    if (selectedRowKeys.length === 0 || batchDeleting) return
    if (selectedRowKeys.length > 200) {
      message.warning('单次最多批量删除 200 条设备，请分批操作')
      return
    }
    const selectedIdSet = new Set(selectedRowKeys)
    const selectedCurrentItems = items.filter((item) => selectedIdSet.has(item.id))
    const retiredSelected = selectedCurrentItems.filter((item) => item.status === 'retired')
    if (retiredSelected.length > 0) {
      const preview = retiredSelected
        .map((item) => item.equipment_code)
        .sort()
        .slice(0, 5)
        .join('、')
      const suffix = retiredSelected.length > 5 ? ` 等 ${retiredSelected.length} 台` : ''
      message.warning(
        `选中的设备包含退役设备（${preview}${suffix}），退役设备历史数据永久保留且编号不可复用，禁止删除，请取消勾选退役设备后重试`,
      )
      return
    }

    const codePreview = selectedCurrentItems
      .map((item) => item.equipment_code)
      .sort()
      .slice(0, 5)
      .join('、')
    const codeDesc =
      selectedCurrentItems.length === selectedRowKeys.length && codePreview
        ? `（${codePreview}${selectedRowKeys.length > 5 ? ` 等 ${selectedRowKeys.length} 台` : ''}）`
        : ''

    modal.confirm({
      title: `确认批量软删除已勾选的 ${selectedRowKeys.length} 台设备？`,
      content: `仅限误录清理${codeDesc}：软删除后设备编号将释放可复用，操作将永久记入审计日志；若勾选列表中包含退役设备，整批操作将被拦截。`,
      okText: '确认批量删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        setBatchDeleting(true)
        try {
          const res = await batchDeleteQcEquipmentsAction({ equipment_ids: selectedRowKeys })
          message.success(res.message || `已软删除 ${res.deleted_count} 台误录设备，编号已释放可复用`)
          setSelectedRowKeys([])
          const nextTotal = Math.max(0, total - res.deleted_count)
          const maxPage = Math.max(1, Math.ceil(nextTotal / filters.page_size))
          if (filters.page > maxPage) {
            setFilters({ page: maxPage })
          }
          await invalidateLedger()
        } catch (err) {
          showError(err)
        } finally {
          setBatchDeleting(false)
        }
      },
    })
  }

  return (
    <div className="space-y-4">
      {summary ? (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4 xl:grid-cols-6">
          <StatCard label="在用设备总数" value={summary.total_active} tone="brand" hint="不含退役设备" />
          <StatCard label="正常" value={summary.normal} tone="success" />
          <StatCard label="运行" value={summary.running} tone="brand" />
          <StatCard label="维修" value={summary.maintenance} tone="warning" />
          <StatCard label="其他" value={summary.other} />
          <StatCard label="退役（归档）" value={summary.retired} hint="默认隐藏，编号锁定" />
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
              ? `导出文件已就绪（共 ${exportPolling.result?.row_count ?? 0} 条）`
              : exportPolling.phase === 'failed'
                ? `导出失败：${exportPolling.errorMessage || '请重试'}`
                : '正在后台生成 Excel 导出文件...'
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
        <div className="flex flex-col gap-2.5 md:flex-row md:flex-wrap md:items-center md:justify-between md:gap-x-3 md:gap-y-2.5">
          <div className="flex w-full flex-wrap items-center gap-2 md:w-auto">
            <div className="w-full shrink-0 md:w-56 2xl:w-72">
              <Input.Search
                allowClear
                className="w-full"
                placeholder="搜索编号 / 名称 / 型号 / 厂家 / 序列号 / 资产号"
                value={displayedKeyword}
                onChange={(e) => handleKeywordChange(e.target.value)}
                onSearch={handleKeywordSearch}
              />
            </div>
            <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-sm text-[var(--ant-color-text-secondary)]">
              <span>显示退役设备</span>
              <Switch
                size="small"
                checked={filters.include_retired}
                onChange={(checked) => setFilters({ include_retired: checked, page: 1 })}
              />
            </span>
            <Button
              size={isMobile ? 'small' : 'middle'}
              icon={<FilterOutlined />}
              color={activeAdvancedFilterCount > 0 ? 'primary' : 'default'}
              variant={
                activeAdvancedFilterCount > 0
                  ? advancedOpen
                    ? 'outlined'
                    : 'filled'
                  : 'outlined'
              }
              aria-expanded={advancedOpen}
              onClick={() => setAdvancedOpen((prev) => !prev)}
            >
              {advancedOpen ? '收起高级筛选' : '高级筛选'}
              {activeAdvancedFilterCount > 0 ? `（${activeAdvancedFilterCount}）` : ''}
            </Button>
            <Button size={isMobile ? 'small' : 'middle'} onClick={handleResetFilters}>
              重置筛选
            </Button>
          </div>

          <div className="flex w-full flex-wrap items-center gap-2 border-t border-[var(--ant-color-border-secondary)] pt-2.5 md:w-auto md:border-t-0 md:pt-0">
            <Button
              size={isMobile ? 'small' : 'middle'}
              icon={<SettingOutlined />}
              onClick={() => {
                setDraftColumns(visibleColumnKeys)
                setColumnModalOpen(true)
              }}
            >
              自定义列
            </Button>
            {canExport ? (
              <>
                <Button
                  size={isMobile ? 'small' : 'middle'}
                  icon={<DownloadOutlined />}
                  loading={creatingExport}
                  onClick={() => void handleCreateExport('filtered')}
                >
                  导出当前筛选
                </Button>
                {selectedRowKeys.length > 0 ? (
                  <Button
                    size={isMobile ? 'small' : 'middle'}
                    icon={<DownloadOutlined />}
                    loading={creatingExport}
                    onClick={() => void handleCreateExport('selected')}
                  >
                    导出勾选（{selectedRowKeys.length}）
                  </Button>
                ) : null}
              </>
            ) : null}
            {canImport ? (
              <Button
                size={isMobile ? 'small' : 'middle'}
                icon={<UploadOutlined />}
                onClick={() => setImportOpen(true)}
              >
                批量导入
              </Button>
            ) : null}
            {canDelete && selectedRowKeys.length > 0 ? (
              <Button
                danger
                size={isMobile ? 'small' : 'middle'}
                icon={<DeleteOutlined />}
                loading={batchDeleting}
                onClick={handleBatchDelete}
              >
                批量删除（{selectedRowKeys.length}）
              </Button>
            ) : null}
          </div>
        </div>

        {advancedOpen ? (
          <div className="mt-4 border-t border-[var(--ant-color-border-secondary)] pt-4">
            <Divider titlePlacement="left" plain style={{ marginTop: 0, marginBottom: 12 }}>
              基础与归属信息
            </Divider>
            <Row gutter={[12, 12]}>
              <Col xs={24} sm={12} md={6}>
                <Input
                  allowClear
                  placeholder="设备编号"
                  value={filters.equipment_code}
                  onChange={(e) => setFilters({ equipment_code: e.target.value, page: 1 })}
                />
              </Col>
              <Col xs={24} sm={12} md={6}>
                <Input
                  allowClear
                  placeholder="设备名称"
                  value={filters.name}
                  onChange={(e) => setFilters({ name: e.target.value, page: 1 })}
                />
              </Col>
              <Col xs={24} sm={12} md={6}>
                <Select
                  mode="multiple"
                  allowClear
                  className="w-full"
                  placeholder="设备状态"
                  value={filters.statuses}
                  options={STATUS_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
                  onChange={(vals) => setFilters({ statuses: vals, page: 1 })}
                />
              </Col>
              <Col xs={24} sm={12} md={6}>
                <DepartmentTreeSelect
                  allowClear
                  value={filters.team_dept_id || undefined}
                  placeholder="按归属班组筛选"
                  onChange={(val) => setFilters({ team_dept_id: val ?? '', page: 1 })}
                />
              </Col>
              <Col xs={24} sm={12} md={6}>
                <TreeSelect
                  allowClear
                  showSearch
                  className="w-full"
                  treeDefaultExpandAll
                  treeData={locationOptions}
                  treeNodeFilterProp="title"
                  placeholder="按存放位置筛选"
                  value={filters.location_id || undefined}
                  onChange={(val) => setFilters({ location_id: val ?? '', page: 1 })}
                />
              </Col>
              <Col xs={24} sm={12} md={6}>
                <PersonSelect
                  allowClear
                  value={filters.owner_user_id || undefined}
                  placeholder="按 QC 负责人筛选"
                  onChange={(person: PickedPerson | null) =>
                    setFilters({ owner_user_id: person?.id ?? '', page: 1 })
                  }
                />
              </Col>
              <Col xs={24} sm={12} md={6}>
                <Input
                  allowClear
                  placeholder="生产厂家"
                  value={filters.manufacturer}
                  onChange={(e) => setFilters({ manufacturer: e.target.value, page: 1 })}
                />
              </Col>
              <Col xs={24} sm={12} md={6}>
                <Input
                  allowClear
                  placeholder="规格型号"
                  value={filters.model_spec}
                  onChange={(e) => setFilters({ model_spec: e.target.value, page: 1 })}
                />
              </Col>
              <Col xs={24} sm={12} md={6}>
                <Input
                  allowClear
                  placeholder="出厂编号/序列号"
                  value={filters.serial_no}
                  onChange={(e) => setFilters({ serial_no: e.target.value, page: 1 })}
                />
              </Col>
              <Col xs={24} sm={12} md={6}>
                <Input
                  allowClear
                  placeholder="固定资产编号"
                  value={filters.asset_no}
                  onChange={(e) => setFilters({ asset_no: e.target.value, page: 1 })}
                />
              </Col>
              <Col xs={24} sm={12} md={6}>
                <DatePicker.RangePicker
                  className="w-full"
                  placeholder={['启用日期起', '启用日期止']}
                  value={
                    filters.commissioning_from && filters.commissioning_to
                      ? [dayjs(filters.commissioning_from), dayjs(filters.commissioning_to)]
                      : null
                  }
                  onChange={(dates) =>
                    setFilters({
                      commissioning_from: dates?.[0]?.format('YYYY-MM-DD') ?? '',
                      commissioning_to: dates?.[1]?.format('YYYY-MM-DD') ?? '',
                      page: 1,
                    })
                  }
                />
              </Col>
              <Col xs={24} sm={12} md={6}>
                <Input
                  allowClear
                  placeholder="备注"
                  value={filters.remarks}
                  onChange={(e) => setFilters({ remarks: e.target.value, page: 1 })}
                />
              </Col>
            </Row>

            <Divider titlePlacement="left" plain style={{ marginTop: 12, marginBottom: 12 }}>
              外部校准筛选
            </Divider>
            <Row gutter={[12, 12]}>
              <Col xs={24} sm={12} md={6}>
                <Select
                  allowClear
                  className="w-full"
                  placeholder="是否需要外校"
                  value={filters.need_ext_calibration || undefined}
                  options={[
                    { value: 'true', label: '需要外校' },
                    { value: 'false', label: '免外校' },
                  ]}
                  onChange={(val) => setFilters({ need_ext_calibration: val ?? '', page: 1 })}
                />
              </Col>
              <Col xs={24} sm={12} md={6}>
                <Select
                  allowClear
                  className="w-full"
                  placeholder="是否实物送外"
                  value={filters.is_ext_physical_send || undefined}
                  options={[
                    { value: 'true', label: `实物送外（提前${extPhysicalDays}天）` },
                    { value: 'false', label: `非实物送外（提前${extNormalDays}天）` },
                  ]}
                  onChange={(val) => setFilters({ is_ext_physical_send: val ?? '', page: 1 })}
                />
              </Col>
              <Col xs={24} sm={12} md={6}>
                <Select
                  mode="multiple"
                  allowClear
                  className="w-full"
                  placeholder="外校到期状态（可多选）"
                  value={filters.ext_due_states}
                  options={[
                    { value: 'overdue', label: '外校已超期' },
                    { value: 'due_soon', label: '外校即将到期' },
                    { value: 'normal', label: '外校正常' },
                    { value: 'unset', label: '外校未设日期' },
                    { value: 'not_required', label: '免外校' },
                  ]}
                  onChange={(vals) => setFilters({ ext_due_states: vals, page: 1 })}
                />
              </Col>
              <Col xs={24} sm={12} md={6}>
                <InputNumber
                  min={1}
                  max={240}
                  className="w-full"
                  placeholder="外校周期（月）"
                  value={filters.ext_cal_cycle_months ? Number(filters.ext_cal_cycle_months) : null}
                  onChange={(v) => setFilters({ ext_cal_cycle_months: v ? String(v) : '', page: 1 })}
                />
              </Col>
              <Col xs={24} sm={12} md={6}>
                <Input
                  allowClear
                  placeholder="外部校准机构"
                  value={filters.ext_cal_agency}
                  onChange={(e) => setFilters({ ext_cal_agency: e.target.value, page: 1 })}
                />
              </Col>
              <Col xs={24} sm={12} md={6}>
                <Input
                  allowClear
                  placeholder="外部校准依据"
                  value={filters.ext_cal_basis}
                  onChange={(e) => setFilters({ ext_cal_basis: e.target.value, page: 1 })}
                />
              </Col>
              <Col xs={24} sm={12} md={6}>
                <Input
                  allowClear
                  placeholder="外部校准参数"
                  value={filters.ext_cal_params}
                  onChange={(e) => setFilters({ ext_cal_params: e.target.value, page: 1 })}
                />
              </Col>
              <Col xs={24} sm={12} md={6}>
                <DatePicker.RangePicker
                  className="w-full"
                  placeholder={['上次外校起', '上次外校止']}
                  value={
                    filters.last_ext_from && filters.last_ext_to
                      ? [dayjs(filters.last_ext_from), dayjs(filters.last_ext_to)]
                      : null
                  }
                  onChange={(dates) =>
                    setFilters({
                      last_ext_from: dates?.[0]?.format('YYYY-MM-DD') ?? '',
                      last_ext_to: dates?.[1]?.format('YYYY-MM-DD') ?? '',
                      page: 1,
                    })
                  }
                />
              </Col>
              <Col xs={24} sm={12} md={6}>
                <DatePicker.RangePicker
                  className="w-full"
                  placeholder={['下次外校起', '下次外校止']}
                  value={
                    filters.ext_next_from && filters.ext_next_to
                      ? [dayjs(filters.ext_next_from), dayjs(filters.ext_next_to)]
                      : null
                  }
                  onChange={(dates) =>
                    setFilters({
                      ext_next_from: dates?.[0]?.format('YYYY-MM-DD') ?? '',
                      ext_next_to: dates?.[1]?.format('YYYY-MM-DD') ?? '',
                      page: 1,
                    })
                  }
                />
              </Col>
              <Col xs={24} sm={12} md={6}>
                <DatePicker.RangePicker
                  className="w-full"
                  placeholder={['外校计划日起', '外校计划日止']}
                  value={
                    filters.ext_planned_from && filters.ext_planned_to
                      ? [dayjs(filters.ext_planned_from), dayjs(filters.ext_planned_to)]
                      : null
                  }
                  onChange={(dates) =>
                    setFilters({
                      ext_planned_from: dates?.[0]?.format('YYYY-MM-DD') ?? '',
                      ext_planned_to: dates?.[1]?.format('YYYY-MM-DD') ?? '',
                      page: 1,
                    })
                  }
                />
              </Col>
            </Row>

            <Divider titlePlacement="left" plain style={{ marginTop: 12, marginBottom: 12 }}>
              内部校准筛选
            </Divider>
            <Row gutter={[12, 12]}>
              <Col xs={24} sm={12} md={6}>
                <Select
                  allowClear
                  className="w-full"
                  placeholder="是否需要内校"
                  value={filters.need_int_calibration || undefined}
                  options={[
                    { value: 'true', label: '需要内校' },
                    { value: 'false', label: '免内校' },
                  ]}
                  onChange={(val) => setFilters({ need_int_calibration: val ?? '', page: 1 })}
                />
              </Col>
              <Col xs={24} sm={12} md={6}>
                <Select
                  mode="multiple"
                  allowClear
                  className="w-full"
                  placeholder="内校到期状态（可多选）"
                  value={filters.int_due_states}
                  options={[
                    { value: 'overdue', label: '内校已超期' },
                    { value: 'due_soon', label: '内校即将到期' },
                    { value: 'normal', label: '内校正常' },
                    { value: 'unset', label: '内校未设日期' },
                    { value: 'not_required', label: '免内校' },
                  ]}
                  onChange={(vals) => setFilters({ int_due_states: vals, page: 1 })}
                />
              </Col>
              <Col xs={24} sm={12} md={6}>
                <InputNumber
                  min={1}
                  max={240}
                  className="w-full"
                  placeholder="内校周期（月）"
                  value={filters.int_cal_cycle_months ? Number(filters.int_cal_cycle_months) : null}
                  onChange={(v) => setFilters({ int_cal_cycle_months: v ? String(v) : '', page: 1 })}
                />
              </Col>
              <Col xs={24} sm={12} md={6}>
                <Input
                  allowClear
                  placeholder="内部校准依据"
                  value={filters.int_cal_basis}
                  onChange={(e) => setFilters({ int_cal_basis: e.target.value, page: 1 })}
                />
              </Col>
              <Col xs={24} sm={12} md={6}>
                <Input
                  allowClear
                  placeholder="内部校准参数"
                  value={filters.int_cal_params}
                  onChange={(e) => setFilters({ int_cal_params: e.target.value, page: 1 })}
                />
              </Col>
              <Col xs={24} sm={12} md={6}>
                <DatePicker.RangePicker
                  className="w-full"
                  placeholder={['上次内校起', '上次内校止']}
                  value={
                    filters.last_int_from && filters.last_int_to
                      ? [dayjs(filters.last_int_from), dayjs(filters.last_int_to)]
                      : null
                  }
                  onChange={(dates) =>
                    setFilters({
                      last_int_from: dates?.[0]?.format('YYYY-MM-DD') ?? '',
                      last_int_to: dates?.[1]?.format('YYYY-MM-DD') ?? '',
                      page: 1,
                    })
                  }
                />
              </Col>
              <Col xs={24} sm={12} md={6}>
                <DatePicker.RangePicker
                  className="w-full"
                  placeholder={['下次内校起', '下次内校止']}
                  value={
                    filters.int_next_from && filters.int_next_to
                      ? [dayjs(filters.int_next_from), dayjs(filters.int_next_to)]
                      : null
                  }
                  onChange={(dates) =>
                    setFilters({
                      int_next_from: dates?.[0]?.format('YYYY-MM-DD') ?? '',
                      int_next_to: dates?.[1]?.format('YYYY-MM-DD') ?? '',
                      page: 1,
                    })
                  }
                />
              </Col>
              <Col xs={24} sm={12} md={6}>
                <DatePicker.RangePicker
                  className="w-full"
                  placeholder={['内校计划日起', '内校计划日止']}
                  value={
                    filters.int_planned_from && filters.int_planned_to
                      ? [dayjs(filters.int_planned_from), dayjs(filters.int_planned_to)]
                      : null
                  }
                  onChange={(dates) =>
                    setFilters({
                      int_planned_from: dates?.[0]?.format('YYYY-MM-DD') ?? '',
                      int_planned_to: dates?.[1]?.format('YYYY-MM-DD') ?? '',
                      page: 1,
                    })
                  }
                />
              </Col>
            </Row>
          </div>
        ) : null}
      </Card>

      {listQuery.isError ? (
        <DataUnavailable error={listQuery.error} onRetry={() => void listQuery.refetch()} />
      ) : (
        <Table<QcEquipmentItem>
          rowKey="id"
          size="small"
          loading={listQuery.isLoading}
          dataSource={items}
          columns={columns}
          scroll={{ x: 'max-content' }}
          rowSelection={{
            selectedRowKeys,
            onChange: (keys) => setSelectedRowKeys(keys.map(String)),
          }}
          pagination={{
            current: filters.page,
            pageSize: filters.page_size,
            total,
            simple: isMobile,
            showSizeChanger: !isMobile,
            showTotal: isMobile ? undefined : (t) => `共 ${t} 台设备`,
          }}
          onChange={handleTableChange}
        />
      )}

      <EquipmentFormModal
        open={formOpen}
        editingItem={editingItem}
        onClose={() => {
          setFormOpen(false)
          setEditingItem(null)
        }}
        onSuccess={() => {
          setFormOpen(false)
          setEditingItem(null)
          void invalidateLedger()
        }}
      />

      <EquipmentDetailDrawer equipmentId={detailId} onClose={() => setDetailId(null)} />

      <BatchImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={() => void invalidateLedger()}
      />

      <Modal
        open={columnModalOpen}
        title="自定义展示列（仅对当前登录用户生效）"
        width={isMobile ? 'calc(100vw - 32px)' : 680}
        styles={{
          body: {
            maxHeight: isMobile ? '60vh' : undefined,
            overflowY: isMobile ? 'auto' : undefined,
          },
        }}
        onCancel={() => setColumnModalOpen(false)}
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2 md:flex-nowrap md:gap-0">
            <Button onClick={() => void handleResetView()} loading={savingView}>
              恢复系统默认
            </Button>
            <Space>
              <Button onClick={() => setColumnModalOpen(false)}>取消</Button>
              <Button type="primary" loading={savingView} onClick={() => void handleSaveView()}>
                保存视图
              </Button>
            </Space>
          </div>
        }
      >
        <Checkbox.Group
          className="w-full"
          value={draftColumns}
          onChange={(vals) => setDraftColumns(orderColumnsByCanonical(vals.map(String)))}
        >
          <Row gutter={[8, 8]}>
            {QC_EQUIPMENT_COLUMNS.map((col) => (
              <Col xs={12} md={8} key={col.key}>
                <Checkbox value={col.key}>
                  {col.label}
                  <span className="ml-1 text-xs text-[var(--ant-color-text-tertiary)]">({col.group})</span>
                </Checkbox>
              </Col>
            ))}
          </Row>
        </Checkbox.Group>
      </Modal>

      <Modal
        open={Boolean(reactivatingItem)}
        title={`重新启用退役设备：${reactivatingItem?.equipment_code ?? ''}`}
        width={isMobile ? 'calc(100vw - 32px)' : undefined}
        onCancel={() => setReactivatingItem(null)}
        footer={null}
        destroyOnHidden
      >
        <Form form={reactivateForm} layout="vertical" onFinish={handleReactivate}>
          <Form.Item
            name="target_status"
            label="恢复后的设备状态"
            rules={[{ required: true, message: '请选择目标状态' }]}
          >
            <Select
              options={STATUS_OPTIONS.filter((o) => o.value !== 'retired').map((o) => ({
                value: o.value,
                label: o.label,
              }))}
            />
          </Form.Item>
          <Form.Item name="reason" label="重新启用原因">
            <Input.TextArea rows={2} placeholder="选填，将记入永久审计日志" maxLength={500} />
          </Form.Item>
          <div className="flex justify-end">
            <Space>
              <Button onClick={() => setReactivatingItem(null)}>取消</Button>
              <Button type="primary" htmlType="submit" loading={reactivating}>
                确认重新启用
              </Button>
            </Space>
          </div>
        </Form>
      </Modal>
    </div>
  )
}
