'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import { useMemo,
  useState } from 'react'
import { useQuery,
  useQueryClient } from '@tanstack/react-query'
import {
  Button,
  Empty,
  Form,
  Input,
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
} from '@ant-design/icons'
import {
  DataTable,
  PageContainer,
  PageHeader,
  type DataTableColumn,
} from '@/components/ui'

import {
  createEquipmentFacilityHazardAction,
  deleteEquipmentFacilityHazardAction,
  exportEquipmentFacilityHazardsAction,
  updateEquipmentFacilityHazardAction,
} from '@/actions/risk-grading'
import DepartmentTreeSelect from '@/components/common/DepartmentTreeSelect'
import { useDepartmentOptions } from '@/components/safety/useDepartmentOptions'
import { fetchEquipmentFacilityHazards, fetchRiskGradingOptions } from '@/lib/api/client/risk-grading'
import {
  deriveEquipmentEvaluationGrade,
  EQUIPMENT_GRADE_TAG_STYLES,
  lookupRiskEvaluation,
  toNumberOptions,
  toValueLabelOptions,
  type EquipmentFacilityHazard,
  type EquipmentFacilityHazardCreate,
  type EquipmentFacilityHazardExportParams,
} from '@/types/safety/risk-grading'

const QUERY_KEY = 'equipment-facility-hazards'
const OPTIONS_QUERY_KEY = 'risk-grading-options'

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

export default function EquipmentLedgerClient() {
  const { message, modal } = useAppError()
  const queryClient = useQueryClient()
  const [form] = Form.useForm<EquipmentFacilityHazardCreate>()
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [open, setOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [editing, setEditing] = useState<EquipmentFacilityHazard | null>(null)
  const [exporting, setExporting] = useState(false)

  const [controlLevel, setControlLevel] = useState<string>()
  const [evaluationGrade, setEvaluationGrade] = useState<number>()
  const [residualRisk, setResidualRisk] = useState<string>()
  const [keyword, setKeyword] = useState<string>()
  const [keywordInput, setKeywordInput] = useState('')

  const exportParams = useMemo<EquipmentFacilityHazardExportParams>(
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

  const equipmentMeasureOptions = useMemo(() => options?.equipment_measures ?? [], [options])
  const residualRiskOptions = useMemo(() => options?.residual_risks ?? [], [options])
  const executionLevelOptions = useMemo(() => options?.execution_levels ?? [], [options])
  const likelihoodOptions = useMemo(() => toNumberOptions(options?.likelihood_levels ?? []), [options])
  const severityOptions = useMemo(() => toValueLabelOptions(options?.severity_levels ?? []), [options])
  const gradeOptions = useMemo(
    () =>
      (options?.equipment_grade_bands ?? [])
        .slice()
        .sort((a, b) => a.grade - b.grade)
        .map((band) => ({ value: band.grade, label: band.label })),
    [options],
  )
  const equipmentMeasureLabels = useMemo(
    () => Object.fromEntries(equipmentMeasureOptions.map((item) => [item.value, item.label])),
    [equipmentMeasureOptions],
  )
  const executionLevelLabels = useMemo(
    () => Object.fromEntries(executionLevelOptions.map((item) => [item.value, item.label])),
    [executionLevelOptions],
  )
  const safetyRiskMatrix = options?.safety_risk_matrix

  const { data, isLoading, refetch } = useQuery({
    queryKey: [QUERY_KEY, page, pageSize, controlLevel, evaluationGrade, residualRisk, keyword],
    queryFn: () =>
      fetchEquipmentFacilityHazards({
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
  const watchedS = Form.useWatch('severity_s', form)

  const previewR = useMemo(() => {
    if (watchedL === undefined || watchedL === null || !watchedS) return null
    return lookupRiskEvaluation(safetyRiskMatrix, Number(watchedL), watchedS)
  }, [safetyRiskMatrix, watchedL, watchedS])

  const previewGrade = useMemo(
    () => deriveEquipmentEvaluationGrade(previewR, options?.equipment_grade_bands),
    [previewR, options],
  )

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

  const openEdit = (record: EquipmentFacilityHazard) => {
    setEditing(record)
    form.setFieldsValue({
      equipment_facility_tag: record.equipment_facility_tag,
      inspection_item: record.inspection_item,
      inspection_standard: record.inspection_standard,
      nonconformity_consequence: record.nonconformity_consequence,
      likelihood_l: record.likelihood_l,
      severity_s: record.severity_s,
      current_control_measures: record.current_control_measures,
      improvement_measures: record.improvement_measures,
      residual_risk: record.residual_risk,
      control_level: record.control_level,
      execution_level: record.execution_level,
      remarks: record.remarks,
    })
    setOpen(true)
  }

  const closeEditor = () => {
    setOpen(false)
    setEditing(null)
    form.resetFields()
  }

  const handleSubmit = async () => {
    let values: EquipmentFacilityHazardCreate
    try {
      values = await form.validateFields()
    } catch {
      return
    }
    setSubmitting(true)
    try {
      if (editing) {
        await updateEquipmentFacilityHazardAction(editing.id, values)
        message.success('更新成功')
      } else {
        await createEquipmentFacilityHazardAction(values)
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

  const handleDeleteRecords = (records: EquipmentFacilityHazard[], clearSelection: () => void) => {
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
            await deleteEquipmentFacilityHazardAction(record.id)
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
      const { blob, filename } = await exportEquipmentFacilityHazardsAction(exportParams)
      downloadBlob(blob, filename)
      message.success('导出成功')
    } catch (error) {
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

  const columns: DataTableColumn<EquipmentFacilityHazard>[] = [
    { title: '设备设施/位号', dataIndex: 'equipment_facility_tag', width: 180, fixed: 'left' },
    { title: '检查项目', dataIndex: 'inspection_item', width: 200, ellipsis: true },
    { title: '检查标准', dataIndex: 'inspection_standard', width: 220, ellipsis: true },
    { title: '不符合标准情况及后果', dataIndex: 'nonconformity_consequence', width: 220, ellipsis: true },
    { title: 'L（可能性）', dataIndex: 'likelihood_l', width: 110, mono: true },
    { title: 'S（严重性）', dataIndex: 'severity_s', width: 110, mono: true },
    {
      title: 'R（危险评价）',
      dataIndex: 'risk_evaluation_r',
      width: 118,
      mono: true,
      render: (value: number) => <Tag color="volcano">{value}</Tag>,
    },
    {
      title: '评价级别',
      dataIndex: 'evaluation_grade',
      width: 108,
      filterLabel: (v) => gradeLabelMap[v] ?? v,
      columnFilter: {
        type: 'select',
        options: gradeOptions,
        value: evaluationGrade,
        onChange: (v) => {
          setPage(1)
          setEvaluationGrade(v !== undefined ? Number(v) : undefined)
        },
      },
      render: (_value: number, record) => (
        <Tag style={EQUIPMENT_GRADE_TAG_STYLES[record.evaluation_grade]}>{record.evaluation_grade_label}</Tag>
      ),
    },
    {
      title: '现有管控措施',
      dataIndex: 'current_control_measures',
      width: 220,
      ellipsis: true,
      filterable: false,
      render: (value: string[]) => value.map((key) => equipmentMeasureLabels[key] ?? key).join('；'),
    },
    {
      title: '建议改进（新增）措施',
      dataIndex: 'improvement_measures',
      width: 220,
      ellipsis: true,
      defaultHidden: true,
      filterable: false,
      render: (value: string[]) => value.map((key) => equipmentMeasureLabels[key] ?? key).join('；'),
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
    { title: '备注', dataIndex: 'remarks', width: 180, ellipsis: true, defaultHidden: true },
  ]

  return (
    <PageContainer variant="list">
      <PageHeader
        title="设备设施危险源台账"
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

      <DataTable<EquipmentFacilityHazard>
        tableId="safety-equipment-hazard-ledger"
        rowKey="id"
        loading={isLoading}
        columns={columns}
        dataSource={rows}
        columnFilterMode="manual"
        defaultDensity="small"
        locale={{ emptyText: <Empty description="暂无设备设施危险源台账记录" /> }}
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
          placeholder: '搜索设备设施/位号、检查项目、检查标准…',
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
        title={editing ? '编辑设备设施危险源' : '新建设备设施危险源'}
        open={open}
        width={880}
        onCancel={closeEditor}
        onOk={handleSubmit}
        okText="保存"
        cancelText="取消"
        confirmLoading={submitting}
        destroyOnHidden
      >
        <Form form={form} layout="vertical" requiredMark>
          <Form.Item
            name="equipment_facility_tag"
            label="设备设施/位号"
            rules={[{ required: true, whitespace: true, message: '请填写设备设施/位号' }]}
          >
            <Input maxLength={255} placeholder="一期自由文本，如：R-101 反应釜" />
          </Form.Item>
          <Form.Item
            name="inspection_item"
            label="检查项目"
            rules={[{ required: true, whitespace: true, message: '请填写检查项目' }]}
          >
            <Input.TextArea rows={2} maxLength={5000} />
          </Form.Item>
          <Form.Item
            name="inspection_standard"
            label="检查标准"
            rules={[{ required: true, whitespace: true, message: '请填写检查标准' }]}
          >
            <Input.TextArea rows={2} maxLength={5000} />
          </Form.Item>
          <Form.Item
            name="nonconformity_consequence"
            label="不符合标准情况及后果"
            rules={[{ required: true, whitespace: true, message: '请填写不符合标准情况及后果' }]}
          >
            <Input.TextArea rows={2} maxLength={5000} />
          </Form.Item>

          <Space size="large" align="start" wrap>
            <Form.Item
              name="likelihood_l"
              label="可能性 L（1–5）"
              rules={[{ required: true, message: '请选择可能性 L' }]}
            >
              <Select options={likelihoodOptions} placeholder="1–5" style={{ width: 160 }} />
            </Form.Item>
            <Form.Item
              name="severity_s"
              label="严重性 S（A–E）"
              rules={[{ required: true, message: '请选择严重性 S' }]}
            >
              <Select options={severityOptions} placeholder="A–E" style={{ width: 160 }} />
            </Form.Item>
            <Form.Item label="危险评价 R（自动查表）">
              <Input
                readOnly
                value={previewR === null ? '' : String(previewR)}
                placeholder="按 L/S 查安全风险矩阵"
                style={{ width: 160 }}
              />
            </Form.Item>
            <Form.Item label="评价级别（自动计算）">
              <div style={{ minHeight: 32, display: 'flex', alignItems: 'center' }}>
                {previewGrade ? (
                  <Tag style={EQUIPMENT_GRADE_TAG_STYLES[previewGrade.grade]}>{previewGrade.label}</Tag>
                ) : (
                  <span className="text-[var(--color-muted)]">未选择 L / S</span>
                )}
              </div>
            </Form.Item>
          </Space>

          <Form.Item
            name="current_control_measures"
            label="现有管控措施"
            rules={[{ required: true, type: 'array', min: 1, message: '请至少选择一项现有管控措施' }]}
          >
            <Select mode="multiple" options={equipmentMeasureOptions} placeholder="可多选" />
          </Form.Item>
          <Form.Item
            name="improvement_measures"
            label="建议改进（新增）措施"
            rules={[{ required: true, type: 'array', min: 1, message: '请至少选择一项建议改进措施' }]}
          >
            <Select mode="multiple" options={equipmentMeasureOptions} placeholder="可多选" />
          </Form.Item>
          <Form.Item name="residual_risk" label="残余风险" rules={[{ required: true, message: '请选择残余风险' }]}>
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
          <Form.Item name="execution_level" label="执行层级" rules={[{ required: true, message: '请选择执行层级' }]}>
            <Select options={executionLevelOptions} placeholder="车间 / 班组长" />
          </Form.Item>
          <Form.Item
            name="remarks"
            label="备注"
            rules={[{ required: true, whitespace: true, message: '请填写备注' }]}
          >
            <Input.TextArea rows={2} maxLength={5000} />
          </Form.Item>
        </Form>
      </Modal>
    </PageContainer>
  )
}
