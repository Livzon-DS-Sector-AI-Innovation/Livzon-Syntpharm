'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import { useMemo,
  useState } from 'react'
import { useQuery,
  useQueryClient } from '@tanstack/react-query'
import {
  Alert,
  Button,
  Empty,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Space,
  Tag,
} from 'antd'
import {
  DeleteOutlined,
  DownloadOutlined,
  EditOutlined,
  PlusOutlined,
  QuestionCircleOutlined,
} from '@ant-design/icons'
import {
  DataTable,
  PageContainer,
  PageHeader,
  type DataTableColumn,
} from '@/components/ui'

import {
  createWorkActivityHazardAction,
  deleteWorkActivityHazardAction,
  exportWorkActivityHazardsAction,
  updateWorkActivityHazardAction,
} from '@/actions/risk-grading'
import DepartmentTreeSelect from '@/components/common/DepartmentTreeSelect'
import { useDepartmentOptions } from '@/components/safety/useDepartmentOptions'
import { fetchRiskGradingOptions, fetchWorkActivityHazards } from '@/lib/api/client/risk-grading'
import {
  STANDARD_LINKS,
  computeRiskValue,
  deriveEvaluationGrade,
  type WorkActivityHazard,
  type WorkActivityHazardCreate,
  type WorkActivityHazardExportParams,
} from '@/types/safety/risk-grading'

const QUERY_KEY = 'work-activity-hazards'
const OPTIONS_QUERY_KEY = 'risk-grading-options'

function formatDecimal(value: string | null | undefined): string {
  if (value === null || value === undefined || value === '') return ''
  const number = Number(value)
  if (!Number.isFinite(number)) return value
  return String(Number(number.toFixed(6)))
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = window.URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  window.URL.revokeObjectURL(url)
}

function StandardLink({ href, label, field }: { href: string; label: string; field: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${field}：打开 ${label} 国家标准全文`}
      title={`查看 ${label}`}
      style={{ marginLeft: 6 }}
    >
      <QuestionCircleOutlined />
    </a>
  )
}

export default function WorkActivityLedgerClient() {
  const { message, modal } = useAppError()
  const queryClient = useQueryClient()
  const [form] = Form.useForm<WorkActivityHazardCreate>()
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [open, setOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [editing, setEditing] = useState<WorkActivityHazard | null>(null)
  const [exporting, setExporting] = useState(false)

  const [controlLevel, setControlLevel] = useState<string>()
  const [evaluationGrade, setEvaluationGrade] = useState<number>()
  const [residualRisk, setResidualRisk] = useState<string>()
  const [keyword, setKeyword] = useState<string>()
  const [keywordInput, setKeywordInput] = useState('')

  const exportParams = useMemo<WorkActivityHazardExportParams>(
    () => ({
      control_level: controlLevel,
      evaluation_grade: evaluationGrade,
      residual_risk: residualRisk,
      keyword,
    }),
    [controlLevel, evaluationGrade, residualRisk, keyword],
  )

  const { data: options } = useQuery({
    queryKey: [OPTIONS_QUERY_KEY],
    queryFn: fetchRiskGradingOptions,
    staleTime: Infinity,
  })

  const controlMeasureOptions = useMemo(() => options?.control_measures ?? [], [options])
  const residualRiskOptions = useMemo(() => options?.residual_risks ?? [], [options])
  const executionLevelOptions = useMemo(() => options?.execution_levels ?? [], [options])
  const controlMeasureLabels = useMemo(
    () => Object.fromEntries(controlMeasureOptions.map((item) => [item.value, item.label])),
    [controlMeasureOptions],
  )
  const executionLevelLabels = useMemo(
    () => Object.fromEntries(executionLevelOptions.map((item) => [item.value, item.label])),
    [executionLevelOptions],
  )
  const gradeOptions = useMemo(
    () =>
      [...new Set((options?.grade_thresholds ?? []).map((item) => item.grade))]
        .sort((a, b) => a - b)
        .map((grade) => ({ value: grade, label: `${grade}级` })),
    [options],
  )
  const likelihoodRange = options?.likelihood_range
  const exposureRange = options?.exposure_range
  const consequenceRange = options?.consequence_range
  const likelihoodMin = likelihoodRange ? Number(likelihoodRange.min) : undefined
  const likelihoodMax = likelihoodRange ? Number(likelihoodRange.max) : undefined
  const exposureMin = exposureRange ? Number(exposureRange.min) : undefined
  const exposureMax = exposureRange ? Number(exposureRange.max) : undefined
  const consequenceMin = consequenceRange ? Number(consequenceRange.min) : undefined
  const consequenceMax = consequenceRange ? Number(consequenceRange.max) : undefined
  const minRiskValue = options ? Number(options.min_risk_value) : undefined

  const { data, isLoading, refetch } = useQuery({
    queryKey: [QUERY_KEY, page, pageSize, controlLevel, evaluationGrade, residualRisk, keyword],
    queryFn: () =>
      fetchWorkActivityHazards({
        page,
        page_size: pageSize,
        ...exportParams,
      }),
  })

  const rows = data?.data ?? []
  const total = data?.meta.total ?? 0

  // 历史记录里的部门名可能已被组织撤销：补进筛选选项，保证老数据仍可筛出来
  const { options: departmentOptions } = useDepartmentOptions(rows.map((row) => row.control_level))

  const watchedL = Form.useWatch('likelihood_l', form)
  const watchedE = Form.useWatch('exposure_e', form)
  const watchedC = Form.useWatch('consequence_c', form)

  const previewD = useMemo(() => {
    const l = Number(watchedL)
    const e = Number(watchedE)
    const c = Number(watchedC)
    if (!watchedL || !watchedE || !watchedC || !Number.isFinite(l * e * c)) return null
    return computeRiskValue(l, e, c)
  }, [watchedL, watchedE, watchedC])

  const previewGrade = previewD === null ? null : deriveEvaluationGrade(previewD, options?.grade_thresholds)
  const belowGate = previewD !== null && minRiskValue !== undefined && previewD <= minRiskValue

  const resetFilters = () => {
    setControlLevel(undefined)
    setEvaluationGrade(undefined)
    setResidualRisk(undefined)
    setKeyword(undefined)
    setKeywordInput('')
    setPage(1)
  }

  const openCreate = () => {
    setEditing(null)
    form.resetFields()
    setOpen(true)
  }

  const openEdit = (record: WorkActivityHazard) => {
    setEditing(record)
    form.setFieldsValue({
      position_location: record.position_location,
      area_activity: record.area_activity,
      hazard_name_or_event: record.hazard_name_or_event,
      possible_harm: record.possible_harm,
      hazard_type: record.hazard_type,
      likelihood_l: Number(record.likelihood_l),
      exposure_e: Number(record.exposure_e),
      consequence_c: Number(record.consequence_c),
      control_measures: record.control_measures,
      residual_risk: record.residual_risk,
      control_level: record.control_level,
      execution_level: record.execution_level,
    })
    setOpen(true)
  }

  const closeEditor = () => {
    setOpen(false)
    setEditing(null)
    form.resetFields()
  }

  const handleSubmit = async () => {
    let values: WorkActivityHazardCreate
    try {
      values = await form.validateFields()
    } catch {
      return
    }
    const d = computeRiskValue(Number(values.likelihood_l), Number(values.exposure_e), Number(values.consequence_c))
    if (minRiskValue !== undefined && d <= minRiskValue) {
      message.error(`风险值 D=${formatDecimal(String(d))} 必须大于 ${minRiskValue}，不允许提交`)
      return
    }
    setSubmitting(true)
    try {
      if (editing) {
        await updateWorkActivityHazardAction(editing.id, values)
        message.success('更新成功')
      } else {
        await createWorkActivityHazardAction(values)
        message.success('创建成功')
      }
      closeEditor()
      await queryClient.invalidateQueries({ queryKey: [QUERY_KEY] })
    } catch {
      message.error(editing ? '更新失败' : '创建失败')
    } finally {
      setSubmitting(false)
    }
  }

  const handleDeleteRecords = (records: WorkActivityHazard[], clearSelection: () => void) => {
    if (records.length === 0) return
    modal.confirm({
      title: records.length === 1 ? '确认删除该记录？' : `确认批量删除 ${records.length} 条记录？`,
      content: '删除后列表不再显示，但数据行保留。',
      okText: '删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        let succeeded = 0
        let failed = 0
        for (const record of records) {
          try {
            await deleteWorkActivityHazardAction(record.id)
            succeeded++
          } catch {
            failed++
          }
        }
        if (failed === 0) {
          message.success(`成功删除 ${succeeded} 条记录`)
        } else {
          message.warning(`删除完成：${succeeded} 条成功，${failed} 条失败`)
        }
        clearSelection()
        if (rows.length <= succeeded && page > 1) {
          setPage(page - 1)
        }
        await queryClient.invalidateQueries({ queryKey: [QUERY_KEY] })
      },
    })
  }

  const handleExport = async () => {
    setExporting(true)
    try {
      const { blob, filename } = await exportWorkActivityHazardsAction(exportParams)
      downloadBlob(blob, filename)
      message.success('导出成功')
    } catch (error: unknown) {
      message.error(formatError(error, '导出失败'))
    } finally {
      setExporting(false)
    }
  }

  const residualRiskLabelMap = useMemo(
    () => Object.fromEntries(residualRiskOptions.map((item) => [item.value, item.label])),
    [residualRiskOptions],
  )
  const gradeLabelMap = useMemo(
    () => Object.fromEntries(gradeOptions.map((item) => [String(item.value), item.label])),
    [gradeOptions],
  )

  const columns: DataTableColumn<WorkActivityHazard>[] = [
    { title: '岗位/地点', dataIndex: 'position_location', width: 160, fixed: 'left' },
    { title: '区域/活动', dataIndex: 'area_activity', width: 160, ellipsis: true },
    { title: '危险源名称或潜在事件', dataIndex: 'hazard_name_or_event', width: 210, ellipsis: true },
    { title: '可能导致的危害', dataIndex: 'possible_harm', width: 200, ellipsis: true },
    { title: '危险源类型', dataIndex: 'hazard_type', width: 150, ellipsis: true },
    { title: 'L', dataIndex: 'likelihood_l', width: 76, mono: true, render: (value: string) => formatDecimal(value) },
    { title: 'E', dataIndex: 'exposure_e', width: 76, mono: true, render: (value: string) => formatDecimal(value) },
    { title: 'C', dataIndex: 'consequence_c', width: 76, mono: true, render: (value: string) => formatDecimal(value) },
    { title: 'D（风险值）', dataIndex: 'risk_value_d', width: 112, mono: true, render: (value: string) => formatDecimal(value) },
    {
      title: '评价级别',
      dataIndex: 'evaluation_grade',
      width: 108,
      filterLabel: (v) => gradeLabelMap[v] ?? `${v}级`,
      columnFilter: {
        type: 'select',
        options: gradeOptions,
        value: evaluationGrade,
        onChange: (v) => {
          setPage(1)
          setEvaluationGrade(v !== undefined ? Number(v) : undefined)
        },
      },
      render: (_value: number, record) => <Tag color="blue">{record.evaluation_grade_label}</Tag>,
    },
    {
      title: '控制措施',
      dataIndex: 'control_measures',
      width: 260,
      ellipsis: true,
      filterable: false,
      render: (value: string[]) => value.map((key) => controlMeasureLabels[key] ?? key).join('；'),
    },
    {
      title: '残余风险',
      dataIndex: 'residual_risk',
      width: 130,
      filterLabel: (v) => residualRiskLabelMap[v] ?? v,
      columnFilter: {
        type: 'select',
        options: residualRiskOptions,
        value: residualRisk,
        onChange: (v) => {
          setPage(1)
          setResidualRisk(v !== undefined ? String(v) : undefined)
        },
      },
      render: (_value: string, record) => record.residual_risk_label,
    },
    {
      title: '管控层级',
      dataIndex: 'control_level',
      width: 160,
      ellipsis: true,
      columnFilter: {
        type: 'select',
        options: departmentOptions.map((o) => ({ value: String(o.value), label: String(o.label) })),
        value: controlLevel,
        onChange: (v) => {
          setPage(1)
          setControlLevel(v !== undefined ? String(v) : undefined)
        },
      },
    },
    {
      title: '执行层级',
      dataIndex: 'execution_level',
      width: 108,
      filterLabel: (v) => executionLevelLabels[v] ?? v,
      render: (value: string) => executionLevelLabels[value] ?? value,
    },
  ]

  return (
    <PageContainer variant="list">
      <PageHeader
        title="作业活动危险源台账"
        actions={
          <Space>
            <Button icon={<DownloadOutlined />} loading={exporting} onClick={handleExport}>
              导出当前筛选
            </Button>
            <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
              新建
            </Button>
          </Space>
        }
      />

      <DataTable<WorkActivityHazard>
        tableId="safety-work-activity-hazard-ledger"
        rowKey="id"
        loading={isLoading}
        columns={columns}
        dataSource={rows}
        columnFilterMode="manual"
        defaultDensity="small"
        locale={{ emptyText: <Empty description="暂无作业活动危险源台账记录" /> }}
        search={{
          value: keywordInput,
          onChange: (value) => {
            setKeywordInput(value)
            if (!value) {
              setKeyword(undefined)
              setPage(1)
            }
          },
          onSearch: (value) => {
            setKeyword(value.trim() || undefined)
            setPage(1)
          },
          placeholder: '搜索岗位/地点、区域/活动、危险源名称…',
        }}
        onResetFilters={resetFilters}
        onRefresh={() => void refetch()}
        selectable
        renderSingleActions={(record, { clearSelection }) => (
          <>
            <Button
              size="small"
              type="primary"
              icon={<EditOutlined />}
              onClick={() => openEdit(record)}
            >
              编辑
            </Button>
            <Button
              size="small"
              danger
              icon={<DeleteOutlined />}
              onClick={() => handleDeleteRecords([record], clearSelection)}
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
            onClick={() => handleDeleteRecords(records, clearSelection)}
          >
            批量删除 ({records.length})
          </Button>
        )}
        pagination={{
          current: page,
          pageSize,
          total,
          onChange: (nextPage, nextPageSize) => {
            setPage(nextPage)
            setPageSize(nextPageSize)
          },
        }}
      />

      <Modal
        title={editing ? '编辑作业活动危险源' : '新建作业活动危险源'}
        open={open}
        width={880}
        onCancel={closeEditor}
        onOk={handleSubmit}
        okText="保存"
        cancelText="取消"
        confirmLoading={submitting}
        okButtonProps={{ disabled: belowGate }}
        destroyOnHidden
      >
        <Form form={form} layout="vertical" requiredMark>
          <Form.Item
            name="position_location"
            label="岗位/地点"
            rules={[{ required: true, whitespace: true, message: '请填写岗位/地点' }]}
          >
            <Input maxLength={255} placeholder="一期自由文本，如：101车间反应岗" />
          </Form.Item>
          <Form.Item
            name="area_activity"
            label="区域/活动"
            rules={[{ required: true, whitespace: true, message: '请填写区域/活动' }]}
          >
            <Input maxLength={255} placeholder="一期自由文本，如：反应釜投料" />
          </Form.Item>
          <Form.Item
            name="hazard_name_or_event"
            label="危险源名称或潜在事件"
            rules={[{ required: true, whitespace: true, message: '请填写危险源名称或潜在事件' }]}
          >
            <Input.TextArea rows={2} maxLength={5000} />
          </Form.Item>
          <Form.Item
            name="possible_harm"
            label={
              <span>
                可能导致的危害
                <StandardLink
                  href={STANDARD_LINKS.possibleHarm.href}
                  label={STANDARD_LINKS.possibleHarm.label}
                  field="可能导致的危害"
                />
              </span>
            }
            rules={[{ required: true, whitespace: true, message: '请填写可能导致的危害' }]}
          >
            <Input.TextArea rows={2} maxLength={5000} />
          </Form.Item>
          <Form.Item
            name="hazard_type"
            label={
              <span>
                危险源类型
                <StandardLink
                  href={STANDARD_LINKS.hazardType.href}
                  label={STANDARD_LINKS.hazardType.label}
                  field="危险源类型"
                />
              </span>
            }
            rules={[{ required: true, whitespace: true, message: '请填写危险源类型' }]}
          >
            <Input.TextArea rows={2} maxLength={5000} />
          </Form.Item>

          <Space size="large" align="start" wrap>
            <Form.Item
              name="likelihood_l"
              label={likelihoodRange ? `可能性 L（${likelihoodRange.min}–${likelihoodRange.max}）` : '可能性 L'}
              rules={[
                { required: true, message: '请填写可能性 L' },
                {
                  type: 'number',
                  min: likelihoodMin,
                  max: likelihoodMax,
                  message: `可能性 L 必须在 ${likelihoodRange?.min ?? ''}–${likelihoodRange?.max ?? ''} 之间`,
                },
              ]}
            >
              <InputNumber
                min={likelihoodMin}
                max={likelihoodMax}
                step={0.1}
                precision={6}
                style={{ width: 160 }}
              />
            </Form.Item>
            <Form.Item
              name="exposure_e"
              label={exposureRange ? `发生频次 E（${exposureRange.min}–${exposureRange.max}）` : '发生频次 E'}
              rules={[
                { required: true, message: '请填写发生频次 E' },
                {
                  type: 'number',
                  min: exposureMin,
                  max: exposureMax,
                  message: `发生频次 E 必须在 ${exposureRange?.min ?? ''}–${exposureRange?.max ?? ''} 之间`,
                },
              ]}
            >
              <InputNumber min={exposureMin} max={exposureMax} step={0.1} precision={6} style={{ width: 160 }} />
            </Form.Item>
            <Form.Item
              name="consequence_c"
              label={consequenceRange ? `后果 C（${consequenceRange.min}–${consequenceRange.max}）` : '后果 C'}
              rules={[
                { required: true, message: '请填写后果 C' },
                {
                  type: 'number',
                  min: consequenceMin,
                  max: consequenceMax,
                  message: `后果 C 必须在 ${consequenceRange?.min ?? ''}–${consequenceRange?.max ?? ''} 之间`,
                },
              ]}
            >
              <InputNumber min={consequenceMin} max={consequenceMax} step={1} precision={6} style={{ width: 160 }} />
            </Form.Item>
            <Form.Item label="风险值 D（自动计算）">
              <Input
                readOnly
                value={previewD === null ? '' : formatDecimal(String(previewD))}
                placeholder="由 L×E×C 自动计算"
                style={{ width: 160 }}
              />
            </Form.Item>
            <Form.Item label="评价级别（自动计算）">
              <Input
                readOnly
                value={previewGrade === null ? '' : `${previewGrade}级`}
                placeholder="按 D 值自动对应"
                style={{ width: 160 }}
              />
            </Form.Item>
          </Space>

          {belowGate && (
            <Alert
              type="error"
              showIcon
              style={{ marginBottom: 16 }}
              message={`风险值 D=${formatDecimal(String(previewD))} 不满足 D > ${minRiskValue ?? ''}，不允许提交`}
            />
          )}

          <Form.Item
            name="control_measures"
            label="控制措施"
            rules={[{ required: true, type: 'array', min: 1, message: '请至少选择一项控制措施' }]}
          >
            <Select mode="multiple" options={controlMeasureOptions} placeholder="可多选" />
          </Form.Item>
          <Form.Item
            name="residual_risk"
            label="残余风险"
            rules={[{ required: true, message: '请选择残余风险' }]}
          >
            <Select options={residualRiskOptions} placeholder="仅 1–3 级" />
          </Form.Item>
          <Form.Item
            name="control_level"
            label="管控层级"
            rules={[{ required: true, message: '请选择管控层级' }]}
            tooltip="可选组织架构中的任意部门"
          >
            <DepartmentTreeSelect valueField="name" placeholder="请选择部门（可搜索）" />
          </Form.Item>
          <Form.Item
            name="execution_level"
            label="执行层级"
            rules={[{ required: true, message: '请选择执行层级' }]}
          >
            <Select options={executionLevelOptions} placeholder="车间 / 班组长" />
          </Form.Item>
        </Form>
      </Modal>
    </PageContainer>
  )
}
