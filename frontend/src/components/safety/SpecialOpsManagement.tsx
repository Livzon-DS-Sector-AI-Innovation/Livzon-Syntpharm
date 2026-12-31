'use client'
import { formatError } from '@/lib/errors'

import { useAppError } from '@/components/common/AppErrorProvider'
import DepartmentTreeSelect from '@/components/common/DepartmentTreeSelect'
import PersonSelect from '@/components/common/PersonSelect'
import { UserLabel } from '@/components/common/UserAvatar'
import {
  useState,
  useEffect,
  useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  Table,
  Button,
  Space,
  Input,
  Select,
  DatePicker,
  Tag,
  Card,
  Typography,
  Drawer,
  Descriptions,
  Switch,
  Tooltip,
  Modal,
  Statistic,
  Form,
  Row,
  Col,
} from 'antd'
import type { ColumnsType } from 'antd/es/table'
import {
  SearchOutlined, ExportOutlined, EyeOutlined, PlusOutlined,
  SafetyCertificateOutlined,
  EnvironmentOutlined, ClockCircleOutlined, RobotOutlined,
  SendOutlined, CheckCircleOutlined, CloseCircleOutlined,
  EditOutlined, DeleteOutlined, AlertOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import type { Dayjs } from 'dayjs'
import {
  getSpecialOperationReports,
  getSpecialOperationLedgerStats,
  createSpecialOperationReport,
  updateSpecialOperationReport,
  deleteSpecialOperationReport,
  submitSpecialOperationReport,
  approveSpecialOperationReport,
  rejectSpecialOperationReport,
  setSpecialOperationReportCritical,
  parseSpecialOpsExportQuery,
  submitSpecialOpsExportJob,
  fetchSpecialOpsExportJob,
  downloadSpecialOpsExportJobAction,
} from '@/actions/safety'
import type { SpecialOperationReport, SpecialOperationReportFormData, SpecialOperationLedgerStats } from '@/types/safety'
import { usePollingJob } from '@/hooks/usePollingJob'
import { useListRefresh } from '@/hooks/useListRefresh'
import { queryKeys } from '@/lib/query/keys'

import {
  T, OP_TYPE_CONFIG, OP_LEVEL_LABELS, OP_LEVEL_OPTIONS,
  STATUS_CONFIG, STATUS_OPTIONS, RISK_LEVEL_OPTIONS, OP_TYPE_KEYS,
} from './SpecialOpsConstants'

const { Text } = Typography
const { TextArea } = Input
const { RangePicker } = DatePicker

// ═══════════════════════════════════════════════════════════
// Main Component
// ═══════════════════════════════════════════════════════════

interface SpecialOpsManagementProps {
  initialStats?: SpecialOperationLedgerStats[]
}

export default function SpecialOpsManagement({ initialStats }: SpecialOpsManagementProps) {
  const { message, modal } = useAppError()
  const [form] = Form.useForm()

  // ── Data State ──
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)

  // ── Stats ──

  // ── Filters ──
  const [statusFilter, setStatusFilter] = useState<string>('')
  const [opType, setOpType] = useState<string | undefined>()
  const [opLevel, setOpLevel] = useState<string | undefined>()
  const [riskLevel, setRiskLevel] = useState<string | undefined>()
  const [dept, setDept] = useState<string | undefined>()
  const [dateRange, setDateRange] = useState<[Dayjs, Dayjs] | null>(null)
  const [keyword, setKeyword] = useState('')
  const [debouncedKeyword, setDebouncedKeyword] = useState('')
  const keywordTimer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const handleKeywordChange = (value: string) => {
    setKeyword(value)
    clearTimeout(keywordTimer.current)
    keywordTimer.current = setTimeout(() => setDebouncedKeyword(value), 300)
  }

  const [isCritical, setIsCritical] = useState<boolean | undefined>()

  // ── Detail drawer ──
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [detailItem, setDetailItem] = useState<SpecialOperationReport | null>(null)

  // ── Export modal ──
  const [exportModalOpen, setExportModalOpen] = useState(false)
  const [exportQuery, setExportQuery] = useState('')
  const [exportLoading, setExportLoading] = useState(false)
  const [exportExplanation, setExportExplanation] = useState('')
  const [exportJobId, setExportJobId] = useState<string | null>(null)
  const [exportStartedAt, setExportStartedAt] = useState<number | null>(null)
  const downloadAttemptedRef = useRef(false)

  // ── Report drawer (create/edit) ──
  const [reportDrawerOpen, setReportDrawerOpen] = useState(false)
  const [editingReport, setEditingReport] = useState<SpecialOperationReport | null>(null)
  const [reportSubmitting, setReportSubmitting] = useState(false)

  // ── Reject modal ──
  const [rejectVisible, setRejectVisible] = useState(false)
  const [rejectId, setRejectId] = useState('')
  const [rejectReason, setRejectReason] = useState('')

  // ── Init form when editing ──
  useEffect(() => {
    if (editingReport && reportDrawerOpen) {
      form.setFieldsValue({
        ...editingReport,
        planned_start_time: editingReport.planned_start_time ? dayjs(editingReport.planned_start_time) : undefined,
        planned_end_time: editingReport.planned_end_time ? dayjs(editingReport.planned_end_time) : undefined,
      })
    }
  }, [editingReport, reportDrawerOpen, form])

  // ── Fetch stats ──
  const { data: fetchedStats } = useQuery({
    queryKey: queryKeys.specialOpsManagementStats,
    queryFn: async () => {
      const res = await getSpecialOperationLedgerStats()
      if (res.code === 200 && res.data) return res.data
      return []
    },
    enabled: !initialStats?.length,
  })

  // Use initialStats if provided, otherwise use fetched stats
  const stats = initialStats?.length ? initialStats : (fetchedStats || [])

  // ── Fetch data (all statuses) ──
  // `AGENTS.md:549` — 数据获取：使用 React Query，禁止 useEffect + setState.
  // This component already used `useQuery` for the stats above; the list was still
  // hand-rolled, so the two idioms sat side by side. The filter state is the cache
  // key, and the eight mutation sites invalidate instead of calling a refetch by hand.
  const refreshList = useListRefresh()

  const { data: queryResult, isLoading: loading } = useQuery({
    queryKey: [
      ...queryKeys.specialOpsManagement,
      page,
      pageSize,
      statusFilter,
      opType,
      opLevel,
      riskLevel,
      dept,
      dateRange,
      debouncedKeyword,
      isCritical,
    ],
    queryFn: () =>
      getSpecialOperationReports({
        page,
        page_size: pageSize,
        status: statusFilter || undefined,
        operation_type: opType,
        operation_level: opLevel,
        risk_level: riskLevel,
        department: dept,
        date_from: dateRange?.[0]?.format('YYYY-MM-DD'),
        date_to: dateRange?.[1]?.format('YYYY-MM-DD'),
        keyword: debouncedKeyword || undefined,
        is_critical: isCritical,
      }),
  })

  const data = queryResult?.data || []
  const total = queryResult?.meta?.total || 0

  const refresh = () => refreshList([queryKeys.specialOpsManagement])

  // ── AI Export ──

  const exportJob = usePollingJob({
    jobId: exportJobId,
    startedAt: exportStartedAt,
    queryKey: queryKeys.safetySpecialOpsExportJob(exportJobId),
    fetchJob: async (id) => {
      const state = await fetchSpecialOpsExportJob(id)
      return {
        job_id: id,
        status: state.status,
        result: state.result ?? null,
        error: state.error ?? null,
      }
    },
  })

  const handleAIExport = async () => {
    if (!exportQuery.trim()) {
      await downloadExcel({})
      return
    }
    setExportLoading(true)
    try {
      const parseData = await parseSpecialOpsExportQuery(exportQuery)
      setExportExplanation(parseData.data?.explanation || '')
      await downloadExcel(parseData.data || {})
    } catch {
      message.error('AI 解析失败，使用当前筛选条件导出')
      await downloadExcel({})
    }
  }

  const downloadExcel = async (aiFilters: Record<string, unknown>) => {
    try {
      const body: Record<string, unknown> = {
        ...aiFilters,
        operation_type: aiFilters.operation_type || opType,
        operation_level: aiFilters.operation_level || opLevel,
        risk_level: aiFilters.risk_level || riskLevel,
        department: aiFilters.department || dept,
        date_from: aiFilters.date_from || dateRange?.[0]?.format('YYYY-MM-DD'),
        date_to: aiFilters.date_to || dateRange?.[1]?.format('YYYY-MM-DD'),
        keyword: aiFilters.keyword || keyword || undefined,
        is_critical: aiFilters.is_critical ?? isCritical,
      }
      Object.keys(body).forEach(k => { if (body[k] === undefined || body[k] === null || body[k] === '') delete body[k] })

      const jobId = await submitSpecialOpsExportJob(body as Parameters<typeof submitSpecialOpsExportJob>[0])
      downloadAttemptedRef.current = false
      setExportStartedAt(Date.now())
      setExportJobId(jobId)
      setExportModalOpen(false)
      setExportQuery('')
      setExportExplanation('')
    } catch {
      message.error('导出失败')
      setExportLoading(false)
    }
  }

  useEffect(() => {
    if (!exportJobId) return
    const finish = () => {
      setExportLoading(false)
      setExportJobId(null)
      setExportStartedAt(null)
    }
    if (exportJob.phase === 'done') {
      if (downloadAttemptedRef.current) return
      downloadAttemptedRef.current = true
      void (async () => {
        try {
          const { blob, filename } = await downloadSpecialOpsExportJobAction(exportJobId)
          const url = window.URL.createObjectURL(blob)
          const a = document.createElement('a')
          a.href = url
          a.download = filename
          document.body.appendChild(a)
          a.click()
          window.URL.revokeObjectURL(url)
          document.body.removeChild(a)
          message.success('导出成功')
        } catch (error: unknown) {
          message.error(formatError(error, '导出失败'))
        } finally {
          finish()
        }
      })()
    } else if (exportJob.phase === 'failed') {
      message.error(formatError({ message: exportJob.errorMessage }, '导出失败'))
      finish()
    } else if (exportJob.phase === 'timeout') {
      message.error('导出超时，请重试')
      finish()
    } else if (exportJob.phase === 'unavailable') {
      message.warning('导出任务状态不可用（服务可能已重启），请重新导出')
      finish()
    }
  }, [exportJob.phase, exportJob.errorMessage, exportJobId, message])

  // ── Report CRUD ──
  const handleCreateReport = () => {
    setEditingReport(null)
    form.resetFields()
    setReportDrawerOpen(true)
  }

  const handleEditReport = (record: SpecialOperationReport) => {
    setEditingReport(record)
    setReportDrawerOpen(true)
  }

  const handleReportSubmit = async () => {
    try {
      const values = await form.validateFields()
      setReportSubmitting(true)
      const formatted = {
        ...values,
        planned_start_time: values.planned_start_time?.toISOString?.(),
        planned_end_time: values.planned_end_time?.toISOString?.(),
      }
      if (editingReport) {
        const r = await updateSpecialOperationReport(editingReport.id, formatted)
        if (r.code === 200) {
          message.success('已更新')
          setReportDrawerOpen(false)
          refresh()
        } else {
          message.error(formatError({ message: r.message }, '更新失败'))
        }
      } else {
        const r = await createSpecialOperationReport(formatted as SpecialOperationReportFormData)
        if (r.code === 200) {
          message.success('已创建')
          setReportDrawerOpen(false)
          form.resetFields()
          refresh()
        } else {
          message.error(formatError({ message: r.message }, '创建失败'))
        }
      }
    } catch {
      // form validation error
    } finally {
      setReportSubmitting(false)
    }
  }

  const handleDelete = (id: string) => {
    modal.confirm({
      title: '确认删除', content: '确定要删除该报备吗？',
      onOk: async () => {
        const r = await deleteSpecialOperationReport(id)
        if (r.code === 200) { message.success('已删除'); refresh() }
        else { message.error(formatError({ message: r.message }, '删除失败')) }
      },
    })
  }

  // ── Workflow actions ──
  const handleFlowSubmit = async (id: string) => {
    const r = await submitSpecialOperationReport(id)
    if (r.code === 200) {
      const item = r.data as SpecialOperationReport
      if (item.is_critical) {
        message.success(`已提交 · AI判定为关键作业${item.is_critical_reason ? `（${item.is_critical_reason}）` : ''}`)
      } else {
        message.success(`已提交${item.is_critical_reason ? ` · ${item.is_critical_reason}` : ''}`)
      }
      refresh()
    }
    else { message.error(formatError({ message: r.message }, '提交失败')) }
  }

  const handleApprove = async (id: string) => {
    const r = await approveSpecialOperationReport(id)
    if (r.code === 200) { message.success('已审批'); refresh() }
    else { message.error(formatError({ message: r.message }, '审批失败')) }
  }

  const handleOpenReject = (id: string) => { setRejectId(id); setRejectReason(''); setRejectVisible(true) }

  const handleReject = async () => {
    if (!rejectReason.trim()) { message.error('请填写驳回原因'); return }
    const r = await rejectSpecialOperationReport(rejectId, rejectReason)
    if (r.code === 200) { message.success('已驳回'); setRejectVisible(false); refresh() }
    else { message.error(formatError({ message: r.message }, '驳回失败')) }
  }

  const handleToggleCritical = async (id: string, checked: boolean) => {
    const r = await setSpecialOperationReportCritical(id, checked)
    if (r.code === 200) {
      message.success(checked ? '已标记为关键作业' : '已取消关键作业标记')
      refresh()
    }
    else { message.error(formatError({ message: r.message }, '操作失败')) }
  }

  // ── Build stats map ──
  const statsMap: Record<string, { count: number; critical: number }> = {}
  stats.forEach(s => { statsMap[s.operation_type] = { count: s.count, critical: s.critical_count } })

  // ── Shared card style ──
  const cardStyle: React.CSSProperties = {
    borderRadius: 12,
    border: `1px solid ${T.hairline}`,
    backgroundColor: T.canvas,
  }

  // ── Columns ──
  const columns: ColumnsType<SpecialOperationReport> = [
    {
      title: '报备编号', dataIndex: 'report_no', key: 'report_no', width: 140,
      render: (v, r) => (
        <Button type="link" size="small"
          style={{ fontWeight: 500, fontFamily: 'monospace', fontSize: 13, padding: 0 }}
          onClick={() => { setDetailItem(r); setDrawerOpen(true) }}
        >{v}</Button>
      ),
    },
    {
      title: '作业类型', dataIndex: 'operation_type', key: 'op_type', width: 100,
      render: (v: string) => {
        const cfg = OP_TYPE_CONFIG[v]
        return <Tag style={{ color: cfg?.color, backgroundColor: cfg?.bg, border: 'none', borderRadius: 6, fontWeight: 600, fontSize: 12 }}>{cfg?.label || v}</Tag>
      },
    },
    {
      title: '作业级别', dataIndex: 'operation_level', key: 'op_level', width: 80,
      render: (v: string) => {
        const label = OP_LEVEL_LABELS[v]
        const color = v === 'special' ? T.error : v === 'grade1' ? T.warning : T.slate
        return <Text style={{ color, fontSize: 13 }}>{label || v}</Text>
      },
    },
    {
      title: '作业地点', dataIndex: 'location', key: 'location', width: 120, ellipsis: true,
      render: (v) => (
        <Space size={4}>
          <EnvironmentOutlined style={{ color: T.muted, fontSize: 11 }} />
          <Text style={{ color: T.steel, fontSize: 13 }}>{v || '-'}</Text>
        </Space>
      ),
    },
    {
      title: '作业内容', dataIndex: 'work_description', key: 'desc', width: 160, ellipsis: true,
      render: (v) => <Tooltip title={v}><Text style={{ fontSize: 13 }}>{v || '-'}</Text></Tooltip>,
    },
    {
      title: '作业部门', dataIndex: 'department', key: 'dept', width: 100, ellipsis: true,
      render: (v) => <Text style={{ color: T.steel, fontSize: 13 }}>{v || '-'}</Text>,
    },
    {
      title: '计划时间', key: 'time', width: 170,
      render: (_, r) => {
        const start = r.planned_start_time ? dayjs(r.planned_start_time).format('MM-DD HH:mm') : '-'
        const end = r.planned_end_time ? dayjs(r.planned_end_time).format('MM-DD HH:mm') : '-'
        return (
          <Space size={4}>
            <ClockCircleOutlined style={{ color: T.muted, fontSize: 11 }} />
            <Text style={{ color: T.charcoal, fontSize: 12 }}>{start} ~ {end}</Text>
          </Space>
        )
      },
    },
    {
      title: '报备人', dataIndex: 'applicant_name', key: 'applicant', width: 100,
      render: (v: string | null | undefined) => (v ? <UserLabel name={v} /> : <Text style={{ color: T.steel, fontSize: 13 }}>-</Text>),
    },
    {
      title: '审批状态', dataIndex: 'status', key: 'status', width: 85,
      render: (s: string) => {
        const cfg = STATUS_CONFIG[s] || { color: T.steel, bg: T.surface, label: s }
        return <Tag style={{ color: cfg.color, backgroundColor: cfg.bg, border: 'none', borderRadius: 6, fontWeight: 600, fontSize: 12 }}>{cfg.label}</Tag>
      },
    },
    {
      title: '审批时间', dataIndex: 'approved_at', key: 'approved_at', width: 110,
      render: (v: string) => (
        <Text style={{ color: T.steel, fontSize: 12 }}>{v ? dayjs(v).format('YYYY-MM-DD HH:mm') : '-'}</Text>
      ),
    },
    {
      title: '关键作业', dataIndex: 'is_critical', key: 'critical', width: 85,
      render: (v: boolean) => v
        ? <Tag style={{ color: T.error, backgroundColor: T.rose, border: 'none', borderRadius: 6, fontWeight: 600, fontSize: 12 }}>关键</Tag>
        : <Text style={{ color: T.muted, fontSize: 13 }}>-</Text>,
    },
    {
      title: '操作', key: 'action', width: 280, fixed: 'right',
      render: (_, record) => (
        <Space size={2}>
          {/* Draft: submit, edit, delete */}
          {record.status === 'draft' && (
            <>
              <Button type="link" size="small" icon={<SendOutlined />}
                style={{ color: T.primary, padding: '0 4px' }}
                onClick={() => handleFlowSubmit(record.id)}
              >提交</Button>
              <Button type="link" size="small" icon={<EditOutlined />}
                style={{ color: '#0075de', padding: '0 4px' }}
                onClick={() => handleEditReport(record)}
              >编辑</Button>
            </>
          )}
          {/* Submitted: approve, reject, edit */}
          {record.status === 'submitted' && (
            <>
              <Button type="link" size="small" icon={<CheckCircleOutlined />}
                style={{ color: T.success, padding: '0 4px' }}
                onClick={() => handleApprove(record.id)}
              >审批</Button>
              <Button type="link" size="small" icon={<CloseCircleOutlined />}
                style={{ color: T.error, padding: '0 4px' }}
                onClick={() => handleOpenReject(record.id)}
              >驳回</Button>
            </>
          )}
          {/* Approved: view only */}
          {record.status === 'approved' && (
            <Button type="link" size="small" icon={<EyeOutlined />}
              style={{ color: T.steel, padding: '0 4px' }}
              onClick={() => { setDetailItem(record); setDrawerOpen(true) }}
            >查看</Button>
          )}
          {/* Rejected: edit, delete */}
          {record.status === 'rejected' && (
            <>
              <Button type="link" size="small" icon={<EditOutlined />}
                style={{ color: '#0075de', padding: '0 4px' }}
                onClick={() => handleEditReport(record)}
              >编辑</Button>
            </>
          )}
          {/* Delete for non-approved */}
          {record.status !== 'approved' && (
            <Button type="link" size="small" danger icon={<DeleteOutlined />}
              style={{ padding: '0 4px' }}
              onClick={() => handleDelete(record.id)}
            >删除</Button>
          )}
          {/* Critical toggle */}
          <Tooltip title="关键作业">
            <Switch
              size="small"
              checked={record.is_critical}
              onChange={(v) => handleToggleCritical(record.id, v)}
              style={{ marginLeft: 4 }}
            />
          </Tooltip>
        </Space>
      ),
    },
  ]

  // ── Report form content (per field spec: only ✅ business fields) ──
  const reportFormContent = (
    <Form form={form} layout="vertical">
      <Row gutter={16}>
        <Col span={12}>
          <Form.Item name="report_no" label="报备编号" rules={[{ required: true, message: '请输入报备编号' }]}>
            <Input placeholder="报备编号" style={{ borderRadius: 8 }} />
          </Form.Item>
        </Col>
        <Col span={12}>
          <Form.Item name="operation_type" label="作业类型" rules={[{ required: true, message: '请选择作业类型' }]}>
            <Select
              options={Object.entries(OP_TYPE_CONFIG).map(([k, v]) => ({ value: k, label: v.label }))}
              placeholder="选择作业类型"
              style={{ borderRadius: 8 }}
            />
          </Form.Item>
        </Col>
      </Row>
      <Row gutter={16}>
        <Col span={8}>
          <Form.Item name="operation_level" label="作业级别" initialValue="grade2">
            <Select options={OP_LEVEL_OPTIONS} style={{ borderRadius: 8 }} />
          </Form.Item>
        </Col>
        <Col span={8}>
          <Form.Item name="department" label="报备部门">
            <DepartmentTreeSelect valueField="name" placeholder="选择部门" />
          </Form.Item>
        </Col>
        <Col span={8}>
          <Form.Item name="location" label="作业地点">
            <Input placeholder="地点" style={{ borderRadius: 8 }} />
          </Form.Item>
        </Col>
      </Row>
      <Row gutter={16}>
        <Col span={12}>
          <Form.Item
            name="applicant_name"
            label="报备申请人"
            getValueFromEvent={(person: { name?: string } | null) => person?.name ?? ''}
          >
            <PersonSelect placeholder="搜索姓名选择报备申请人" />
          </Form.Item>
        </Col>
      </Row>
      <Row gutter={16}>
        <Col span={12}>
          <Form.Item name="planned_start_time" label="计划开始时间">
            <DatePicker showTime style={{ width: '100%', borderRadius: 8 }} />
          </Form.Item>
        </Col>
        <Col span={12}>
          <Form.Item name="planned_end_time" label="计划结束时间">
            <DatePicker showTime style={{ width: '100%', borderRadius: 8 }} />
          </Form.Item>
        </Col>
      </Row>
      <Form.Item name="work_description" label="作业内容描述">
        <TextArea rows={3} placeholder="作业内容描述" style={{ borderRadius: 8 }} />
      </Form.Item>
      <Form.Item name="notes" label="备注">
        <TextArea rows={2} placeholder="备注" style={{ borderRadius: 8 }} />
      </Form.Item>
    </Form>
  )

  // ═══════════════════════════════════════════════════════════
  // Render
  // ═══════════════════════════════════════════════════════════
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, paddingBottom: 24 }}>
      {/* ── Header ── */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <Text strong style={{ fontSize: 18, color: T.ink }}>特殊作业管理</Text>
          <div style={{ color: T.slate, fontSize: 13, marginTop: 2 }}>
            GB 30871-2022 · 8类特殊作业 · 报备审批 · 台账汇总
          </div>
        </div>
        <Space>
          <Button
            icon={<ExportOutlined />}
            onClick={() => setExportModalOpen(true)}
            style={{
              borderRadius: 8, height: 40, fontWeight: 500,
              border: `1px solid ${T.hairline}`,
              color: T.charcoal, backgroundColor: T.canvas,
            }}
          >
            导出Excel
          </Button>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={handleCreateReport}
            style={{ borderRadius: 8, height: 40, fontWeight: 500 }}
          >
            新建报备
          </Button>
        </Space>
      </div>

      {/* ── Stats Cards Row ── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12 }}>
        {OP_TYPE_KEYS.map((key) => {
          const cfg = OP_TYPE_CONFIG[key]
          const st = statsMap[key] || { count: 0, critical: 0 }
          return (
            <Card
              key={key}
              variant="borderless"
              style={{
                ...cardStyle,
                borderLeft: `3px solid ${cfg.color}`,
              }}
              styles={{ body: { padding: '12px 16px' } }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div>
                  <div style={{ color: T.slate, fontSize: 12, marginBottom: 4 }}>
                    <span style={{ color: cfg.color, marginRight: 4 }}>{cfg.icon}</span>
                    {cfg.label}
                  </div>
                  <Statistic
                    value={st.count}
                    styles={{ content: { fontSize: 24, fontWeight: 700, color: T.ink } }}
                    suffix={
                      st.critical > 0
                        ? <Tag style={{ fontSize: 10, color: T.error, backgroundColor: T.rose, border: 'none', borderRadius: 4, marginLeft: 6 }}>关键{st.critical}</Tag>
                        : undefined
                    }
                  />
                </div>
                <Tooltip title={`${cfg.label} 已审批/审批中 ${st.count} 项${st.critical > 0 ? `，其中关键作业 ${st.critical} 项` : ''}`}>
                  <div style={{
                    width: 40, height: 40, borderRadius: 20,
                    backgroundColor: cfg.bg,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    color: cfg.color, fontSize: 18,
                  }}>
                    {cfg.icon}
                  </div>
                </Tooltip>
              </div>
            </Card>
          )
        })}
      </div>

      {/* ── Filter Bar ── */}
      <Card
        variant="borderless"
        style={cardStyle}
        styles={{ body: { padding: '12px 16px' } }}
      >
        <Space wrap size="middle">
          <Select
            placeholder="状态"
            style={{ width: 110, borderRadius: 8 }}
            value={statusFilter || undefined}
            onChange={(v) => setStatusFilter(v || '')}
            options={STATUS_OPTIONS}
            allowClear
          />
          <Select
            placeholder="作业类型" allowClear
            style={{ width: 130, borderRadius: 8 }}
            value={opType} onChange={setOpType}
            options={Object.entries(OP_TYPE_CONFIG).map(([k, v]) => ({ value: k, label: v.label }))}
          />
          <Select
            placeholder="作业级别" allowClear
            style={{ width: 110, borderRadius: 8 }}
            value={opLevel} onChange={setOpLevel}
            options={OP_LEVEL_OPTIONS}
          />
          <Select
            placeholder="风险等级" allowClear
            style={{ width: 120, borderRadius: 8 }}
            value={riskLevel} onChange={setRiskLevel}
            options={RISK_LEVEL_OPTIONS}
          />
          <Input
            placeholder="部门"
            value={dept} onChange={(e) => setDept(e.target.value || undefined)}
            style={{ width: 110, borderRadius: 8 }}
            allowClear
          />
          <RangePicker
            value={dateRange}
            onChange={(v) => setDateRange(v as [Dayjs, Dayjs] | null)}
            style={{ borderRadius: 8 }}
            placeholder={['开始日期', '结束日期']}
          />
          <Input
            placeholder="搜索编号/地点/内容"
            prefix={<SearchOutlined style={{ color: T.muted }} />}
            style={{ width: 200, borderRadius: 8 }}
            value={keyword}
            onChange={(e) => handleKeywordChange(e.target.value)}
            onPressEnter={(e) => {
              const v = (e.target as HTMLInputElement).value
              setKeyword(v)
              setDebouncedKeyword(v)
              setPage(1)
            }}
            allowClear
          />
          <Space>
            <AlertOutlined style={{ color: T.error }} />
            <Text style={{ color: T.steel, fontSize: 12 }}>关键作业</Text>
            <Switch
              size="small"
              checked={isCritical === true}
              onChange={(v) => setIsCritical(v ? true : undefined)}
            />
          </Space>
          <Button
            icon={<SearchOutlined />}
            onClick={() => setPage(1)}
            style={{ borderRadius: 8 }}
          >
            查询
          </Button>
        </Space>
      </Card>

      {/* ── Table Card ── */}
      <Card
        variant="borderless"
        style={cardStyle}
        styles={{ body: { padding: 0 } }}
      >
        <Table<SpecialOperationReport>
          columns={columns}
          dataSource={data}
          rowKey="id"
          loading={loading}
          scroll={{ x: 1600 }}
          size="middle"
          pagination={{
            current: page,
            pageSize,
            total,
            showSizeChanger: true,
            showTotal: (t) => <Text style={{ color: T.steel }}>共 {t} 条</Text>,
            onChange: (p, ps) => { setPage(p); setPageSize(ps) },
          }}
        />
      </Card>

      {/* ── Detail Drawer (read-only) ── */}
      <Drawer forceRender
        title={<Space><SafetyCertificateOutlined style={{ color: T.primary }} /><span>详情</span></Space>}
        placement="right"
        size="large"
        open={drawerOpen}
        onClose={() => { setDrawerOpen(false); setDetailItem(null) }}
      >
        {detailItem && (
          <Descriptions column={2} size="small" bordered labelStyle={{ fontWeight: 600, color: T.slate }}>
            <Descriptions.Item label="报备编号">{detailItem.report_no}</Descriptions.Item>
            <Descriptions.Item label="作业类型">
              <Tag style={{ color: OP_TYPE_CONFIG[detailItem.operation_type]?.color, backgroundColor: OP_TYPE_CONFIG[detailItem.operation_type]?.bg, border: 'none', borderRadius: 6, fontWeight: 600 }}>
                {OP_TYPE_CONFIG[detailItem.operation_type]?.label || detailItem.operation_type}
              </Tag>
            </Descriptions.Item>
            <Descriptions.Item label="作业级别">{OP_LEVEL_LABELS[detailItem.operation_level] || detailItem.operation_level}</Descriptions.Item>
            <Descriptions.Item label="审批状态">
              {(() => {
                const sc = STATUS_CONFIG[detailItem.status] || { color: T.steel, bg: T.surface, label: detailItem.status }
                return <Tag style={{ color: sc.color, backgroundColor: sc.bg, border: 'none', borderRadius: 6, fontWeight: 600 }}>{sc.label}</Tag>
              })()}
            </Descriptions.Item>
            <Descriptions.Item label="作业地点">{detailItem.location || '-'}</Descriptions.Item>
            <Descriptions.Item label="设备位号">{detailItem.equipment_tag || '-'}</Descriptions.Item>
            <Descriptions.Item label="作业部门">{detailItem.department || '-'}</Descriptions.Item>
            <Descriptions.Item label="风险等级">{detailItem.risk_level || '-'}</Descriptions.Item>
            <Descriptions.Item label="报备人">{detailItem.applicant_name ? <UserLabel name={detailItem.applicant_name} /> : '-'}</Descriptions.Item>
            <Descriptions.Item label="作业负责人">{detailItem.work_leader_name || '-'}</Descriptions.Item>
            <Descriptions.Item label="监护人">{detailItem.guardian_name || '-'}</Descriptions.Item>
            <Descriptions.Item label="操作人">{detailItem.operator_names || '-'}</Descriptions.Item>
            <Descriptions.Item label="审批人">{detailItem.approver_name || '-'}</Descriptions.Item>
            <Descriptions.Item label="审批时间">{detailItem.approved_at ? dayjs(detailItem.approved_at).format('YYYY-MM-DD HH:mm') : '-'}</Descriptions.Item>
            <Descriptions.Item label="计划开始">{detailItem.planned_start_time ? dayjs(detailItem.planned_start_time).format('YYYY-MM-DD HH:mm') : '-'}</Descriptions.Item>
            <Descriptions.Item label="计划结束">{detailItem.planned_end_time ? dayjs(detailItem.planned_end_time).format('YYYY-MM-DD HH:mm') : '-'}</Descriptions.Item>
            <Descriptions.Item label="创建时间">{detailItem.created_at ? dayjs(detailItem.created_at).format('YYYY-MM-DD HH:mm') : '-'}</Descriptions.Item>
            <Descriptions.Item label="关键作业" span={2}>
              {detailItem.is_critical ? (
                <Tag style={{ color: T.error, backgroundColor: T.rose, border: 'none', borderRadius: 6, fontWeight: 600 }}>是</Tag>
              ) : <Tag>否</Tag>}
              {detailItem.is_critical_reason && (
                <Text style={{ color: T.slate, marginLeft: 8, fontSize: 12 }}>判定理由：{detailItem.is_critical_reason}</Text>
              )}
            </Descriptions.Item>
            <Descriptions.Item label="作业内容" span={2}>{detailItem.work_description || '-'}</Descriptions.Item>
            <Descriptions.Item label="安全措施" span={2}>{detailItem.safety_measures || '-'}</Descriptions.Item>
            <Descriptions.Item label="应急装备" span={2}>{detailItem.emergency_equipment || '-'}</Descriptions.Item>
            <Descriptions.Item label="气体分析" span={2}>{detailItem.gas_analysis || '-'}</Descriptions.Item>
            <Descriptions.Item label="风险评估" span={2}>{detailItem.risk_assessment || '-'}</Descriptions.Item>
            <Descriptions.Item label="驳回原因" span={2}>{detailItem.rejection_reason || '-'}</Descriptions.Item>
            <Descriptions.Item label="备注" span={2}>{detailItem.notes || '-'}</Descriptions.Item>
          </Descriptions>
        )}
      </Drawer>

      {/* ── Report Drawer (create/edit) ── */}
      <Drawer forceRender
        title={
          <Space>
            <SafetyCertificateOutlined style={{ color: T.primary }} />
            <span>{editingReport ? (editingReport.status === 'approved' ? '查看报备' : '编辑报备') : '新建报备'}</span>
          </Space>
        }
        placement="right"
        size="large"
        open={reportDrawerOpen}
        onClose={() => { setReportDrawerOpen(false); setEditingReport(null) }}
        extra={
          editingReport?.status !== 'approved' ? (
            <Space>
              <Button
                onClick={() => { setReportDrawerOpen(false); setEditingReport(null) }}
                style={{ borderRadius: 8 }}
              >
                取消
              </Button>
              <Button
                type="primary"
                icon={<PlusOutlined />}
                loading={reportSubmitting}
                onClick={handleReportSubmit}
                style={{ borderRadius: 8 }}
              >
                {editingReport ? '更新' : '创建'}
              </Button>
            </Space>
          ) : (
            <Button
              onClick={() => { setReportDrawerOpen(false); setEditingReport(null) }}
              style={{ borderRadius: 8 }}
            >
              关闭
            </Button>
          )
        }
      >
        {reportFormContent}
      </Drawer>

      {/* ── Reject Modal ── */}
      <Modal forceRender
        title="驳回原因"
        open={rejectVisible}
        onOk={handleReject}
        onCancel={() => setRejectVisible(false)}
        okText="确认驳回"
        cancelText="取消"
        okButtonProps={{
          style: { borderRadius: 8, backgroundColor: T.error, borderColor: T.error },
        }}
        cancelButtonProps={{ style: { borderRadius: 8 } }}
      >
        <TextArea
          rows={4}
          placeholder="请输入驳回原因"
          value={rejectReason}
          onChange={e => setRejectReason(e.target.value)}
          style={{ borderRadius: 8 }}
        />
      </Modal>

      {/* ── AI Export Modal ── */}
      <Modal forceRender
        title={
          <Space>
            <RobotOutlined style={{ color: T.primary }} />
            <span>AI 智能导出</span>
          </Space>
        }
        open={exportModalOpen}
        onCancel={() => { setExportModalOpen(false); setExportQuery(''); setExportExplanation('') }}
        footer={[
          <Button
            key="cancel"
            onClick={() => { setExportModalOpen(false); setExportQuery(''); setExportExplanation('') }}
            style={{ borderRadius: 8 }}
          >
            取消
          </Button>,
          <Button
            key="export"
            type="primary"
            icon={<ExportOutlined />}
            loading={exportLoading}
            onClick={handleAIExport}
            style={{ borderRadius: 8 }}
          >
            导出 Excel
          </Button>,
        ]}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Text style={{ color: T.slate, fontSize: 13 }}>
            用自然语言描述你想导出哪些特殊作业，AI 会自动识别筛选条件。
          </Text>
          <Input.TextArea
            rows={4}
            placeholder={'例如：\n• 导出上月所有特级动火作业\n• 给我看今年高风险等级的受限空间作业\n• 导出张三提交的已审批报备\n• 留空则按当前筛选条件导出'}
            value={exportQuery}
            onChange={e => setExportQuery(e.target.value)}
            style={{ borderRadius: 8 }}
          />
          {exportExplanation && (
            <div style={{ backgroundColor: T.lavender, borderRadius: 8, padding: 12 }}>
              <Space>
                <RobotOutlined style={{ color: T.primary, fontSize: 12 }} />
                <Text style={{ color: T.charcoal, fontSize: 12 }}>
                  AI 解读：{exportExplanation}
                </Text>
              </Space>
            </div>
          )}
          <Text type="secondary" style={{ fontSize: 11 }}>
            提示：留空自然语言输入将按当前页面的筛选条件导出。导出上限 10,000 条。
          </Text>
        </div>
      </Modal>
    </div>
  )
}
