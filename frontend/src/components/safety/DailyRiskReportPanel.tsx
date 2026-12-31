'use client'
import { formatError } from '@/lib/errors'

import { useAppError } from '@/components/common/AppErrorProvider'
import {
  useEffect,
  useState } from 'react'
import {
  Table,
  Button,
  Space,
  Input,
  Select,
  Modal,
  Form,
  DatePicker,
  Tag,
  Row,
  Col,
  Typography,
} from 'antd'
import PersonSelect from '@/components/common/PersonSelect'
import DepartmentTreeSelect from '@/components/common/DepartmentTreeSelect'
import type { ColumnsType } from 'antd/es/table'
import {
  PlusOutlined,
  SearchOutlined,
  EditOutlined,
  DeleteOutlined,
  SendOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined
} from '@ant-design/icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useDailyRiskReportStore } from '@/stores/safety'
import {
  getDailyRiskReports,
  createDailyRiskReport,
  updateDailyRiskReport,
  deleteDailyRiskReport,
  submitDailyRiskReport,
  approveDailyRiskReport,
  rejectDailyRiskReport
} from '@/actions/safety'
import type {
  DailyRiskReport,
  DailyRiskReportFormData
} from '@/types/safety'
import {
  REPORT_STATUS_OPTIONS,
  RISK_LEVEL_OPTIONS
} from '@/types/safety'
import dayjs from 'dayjs'

const { Text: _Text } = Typography
const { TextArea } = Input

export default function DailyRiskReportPanel() {
  const { message, modal } = useAppError()
  const [form] = Form.useForm()
  const [editForm] = Form.useForm()
  const [modalVisible, setModalVisible] = useState(false)
  const [rejectVisible, setRejectVisible] = useState(false)
  const [rejectId, setRejectId] = useState<string>('')
  const [rejectReason, setRejectReason] = useState('')
  const [editingRecord, setEditingRecord] = useState<DailyRiskReport | null>(null)
  const [searchText, setSearchText] = useState('')
  const [statusFilter, setStatusFilter] = useState<string | undefined>()
  const [deptFilter, setDeptFilter] = useState<string | undefined>()

  // UI state lives in the per-domain store; list data comes from React Query.
  const {
    queryParams: dailyRiskReportQueryParams,
    setQueryParams: setDailyRiskReportQueryParams
  } = useDailyRiskReportStore()

  const queryClient = useQueryClient()

  const { data: queryData, isLoading, refetch } = useQuery({
    queryKey: ['safety-daily-risk-reports', dailyRiskReportQueryParams, statusFilter, deptFilter, searchText],
    queryFn: async () => {
      const response = await getDailyRiskReports({
        ...dailyRiskReportQueryParams,
        status: statusFilter,
        department: deptFilter,
        keyword: searchText || undefined
      })
      if (response.code === 200) {
        return { data: (response.data ?? []) as DailyRiskReport[], total: response.meta?.total || 0 }
      }
      return { data: [] as DailyRiskReport[], total: 0 }
    }
  })

  const dailyRiskReports = queryData?.data ?? []
  const dailyRiskReportTotal = queryData?.total ?? 0

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ['safety-daily-risk-reports'] })

  const handleSearch = () => {
    setDailyRiskReportQueryParams({ page: 1 })
    refetch()
  }

  const handleAdd = () => {
    setEditingRecord(null)
    form.resetFields()
    setModalVisible(true)
  }

  const handleEdit = (record: DailyRiskReport) => {
    setEditingRecord(record)
    setModalVisible(true)
  }

  // 当 editingRecord 变化且 modal 打开时，设置表单值
  useEffect(() => {
    if (editingRecord && modalVisible) {
      editForm.setFieldsValue({
        ...editingRecord,
        report_date: editingRecord.report_date ? dayjs(editingRecord.report_date) : undefined,
        planned_start_time: editingRecord.planned_start_time ? dayjs(editingRecord.planned_start_time) : undefined,
        planned_end_time: editingRecord.planned_end_time ? dayjs(editingRecord.planned_end_time) : undefined
      })
    }
  }, [editingRecord, modalVisible, editForm])

  const handleDelete = (id: string) => {
    modal.confirm({
      title: '确认删除',
      content: '确定要删除该每日风险作业报备吗？',
      onOk: async () => {
        const response = await deleteDailyRiskReport(id)
        if (response.code === 200) { message.success('删除成功'); invalidate() }
        else { message.error(formatError({ message: response.message }, '删除失败')) }
      }
    })
  }

  const handleSubmit = async () => {
    try {
      const values = editingRecord ? await editForm.validateFields() : await form.validateFields()
      const formattedValues = {
        ...values,
        report_type: values.report_type || 'regular',
        report_date: values.report_date ? values.report_date.toISOString() : undefined,
        planned_start_time: values.planned_start_time ? values.planned_start_time.toISOString() : undefined,
        planned_end_time: values.planned_end_time ? values.planned_end_time.toISOString() : undefined
      }

      if (editingRecord) {
        const response = await updateDailyRiskReport(editingRecord.id, formattedValues)
        if (response.code === 200) { message.success('更新成功'); invalidate(); setModalVisible(false) }
        else { message.error(formatError({ message: response.message }, '更新失败')) }
      } else {
        const response = await createDailyRiskReport(formattedValues as DailyRiskReportFormData)
        if (response.code === 200) { message.success('创建成功'); invalidate(); setModalVisible(false); form.resetFields() }
        else { message.error(formatError({ message: response.message }, '创建失败')) }
      }
    } catch { message.warning('表单验证失败，请检查填写内容') }
  }

  const handleSubmitFlow = async (id: string) => {
    const response = await submitDailyRiskReport(id)
    if (response.code === 200) { message.success('已提交'); invalidate() }
    else { message.error(formatError({ message: response.message }, '提交失败')) }
  }

  const handleApprove = async (id: string) => {
    const response = await approveDailyRiskReport(id)
    if (response.code === 200) { message.success('已审批'); invalidate() }
    else { message.error(formatError({ message: response.message }, '审批失败')) }
  }

  const handleOpenReject = (id: string) => {
    setRejectId(id)
    setRejectReason('')
    setRejectVisible(true)
  }

  const handleRejectConfirm = async () => {
    if (!rejectReason.trim()) { message.error('请填写驳回原因'); return }
    const response = await rejectDailyRiskReport(rejectId, rejectReason)
    if (response.code === 200) { message.success('已驳回'); invalidate(); setRejectVisible(false) }
    else { message.error(formatError({ message: response.message }, '驳回失败')) }
  }

  const columns: ColumnsType<DailyRiskReport> = [
    { title: '报备编号', dataIndex: 'report_no', key: 'report_no', width: 140 },
    {
      title: '作业日期', dataIndex: 'report_date', key: 'report_date', width: 110,
      render: (d: string) => d ? dayjs(d).format('YYYY-MM-DD') : '-'
    },
    { title: '部门', dataIndex: 'department', key: 'department', width: 100, ellipsis: true },
    { title: '作业描述', dataIndex: 'operation_description', key: 'operation_description', width: 200, ellipsis: true },
    {
      title: '风险等级', dataIndex: 'risk_level', key: 'risk_level', width: 100,
      render: (r: string) => {
        const opt = RISK_LEVEL_OPTIONS.find(o => o.value === r)
        return <Tag color={opt?.color}>{opt?.label || r || '-'}</Tag>
      }
    },
    { title: '负责人', dataIndex: 'responsible_person', key: 'responsible_person', width: 90 },
    { title: '作业人数', dataIndex: 'operator_count', key: 'operator_count', width: 80 },
    {
      title: '状态', dataIndex: 'status', key: 'status', width: 80,
      render: (s: string) => {
        const opt = REPORT_STATUS_OPTIONS.find(x => x.value === s)
        return <Tag color={opt?.color}>{opt?.label || s}</Tag>
      }
    },
    {
      title: '操作', key: 'action', width: 260, fixed: 'right',
      render: (_, record) => (
        <Space size="small">
          {record.status === 'draft' && (
            <Button type="link" size="small" icon={<SendOutlined />} onClick={() => handleSubmitFlow(record.id)}>提交</Button>
          )}
          {record.status === 'submitted' && (
            <>
              <Button type="link" size="small" icon={<CheckCircleOutlined />} onClick={() => handleApprove(record.id)}>审批</Button>
              <Button type="link" size="small" danger icon={<CloseCircleOutlined />} onClick={() => handleOpenReject(record.id)}>驳回</Button>
            </>
          )}
          {(record.status === 'draft' || record.status === 'rejected') && (
            <Button type="link" size="small" icon={<EditOutlined />} onClick={() => handleEdit(record)}>编辑</Button>
          )}
          <Button type="link" size="small" danger icon={<DeleteOutlined />} onClick={() => handleDelete(record.id)}>删除</Button>
        </Space>
      )
    },
  ]

  const formContent = (
    <>
      <Row gutter={16}>
        <Col span={12}>
          <Form.Item name="report_no" label="报备编号" rules={[{ required: true }]}>
            <Input placeholder="请输入报备编号" />
          </Form.Item>
        </Col>
        <Col span={12}>
          <Form.Item name="report_date" label="作业日期" rules={[{ required: true }]}>
            <DatePicker style={{ width: '100%' }} />
          </Form.Item>
        </Col>
      </Row>
      <Row gutter={16}>
        <Col span={12}>
          <Form.Item name="department" label="报备部门">
            <DepartmentTreeSelect valueField="name" placeholder="请选择报备部门" />
          </Form.Item>
        </Col>
        <Col span={12}>
          <Form.Item name="location" label="作业地点">
            <Input placeholder="请输入作业地点" />
          </Form.Item>
        </Col>
      </Row>
      <Row gutter={16}>
        <Col span={12}>
          <Form.Item name="risk_level" label="风险等级">
            <Select options={RISK_LEVEL_OPTIONS.map(o => ({ value: o.value, label: o.label }))} placeholder="请选择风险等级" />
          </Form.Item>
        </Col>
        <Col span={12}>
          <Form.Item
            name="responsible_person"
            label="负责人"
            getValueFromEvent={(person: { name?: string } | null) => person?.name ?? ''}
          >
            <PersonSelect placeholder="搜索姓名选择负责人" />
          </Form.Item>
        </Col>
      </Row>
      <Row gutter={16}>
        <Col span={8}>
          <Form.Item name="planned_start_time" label="开始时间">
            <DatePicker showTime style={{ width: '100%' }} />
          </Form.Item>
        </Col>
        <Col span={8}>
          <Form.Item name="planned_end_time" label="结束时间">
            <DatePicker showTime style={{ width: '100%' }} />
          </Form.Item>
        </Col>
        <Col span={8}>
          <Form.Item name="operator_count" label="作业人数">
            <Input type="number" placeholder="作业人数" />
          </Form.Item>
        </Col>
      </Row>
      <Form.Item name="operation_description" label="风险作业描述" rules={[{ required: true }]}>
        <TextArea rows={2} placeholder="请输入风险作业描述" />
      </Form.Item>
      <Form.Item name="operation_steps" label="作业步骤">
        <TextArea rows={3} placeholder="请输入作业步骤" />
      </Form.Item>
      <Row gutter={16}>
        <Col span={12}>
          <Form.Item name="hazard_factors" label="危险因素">
            <TextArea rows={2} placeholder="危险因素" />
          </Form.Item>
        </Col>
        <Col span={12}>
          <Form.Item name="control_measures" label="控制措施">
            <TextArea rows={2} placeholder="控制措施" />
          </Form.Item>
        </Col>
      </Row>
      <Row gutter={16}>
        <Col span={12}>
          <Form.Item
            name="applicant_name"
            label="申请人"
            getValueFromEvent={(person: { name?: string } | null) => person?.name ?? ''}
          >
            <PersonSelect placeholder="搜索姓名选择申请人" />
          </Form.Item>
        </Col>
        <Col span={12}>
          <Form.Item
            name="approver_name"
            label="审批人"
            getValueFromEvent={(person: { name?: string } | null) => person?.name ?? ''}
          >
            <PersonSelect placeholder="搜索姓名选择审批人" />
          </Form.Item>
        </Col>
      </Row>
      <Form.Item name="notes" label="备注">
        <TextArea rows={2} placeholder="备注" />
      </Form.Item>
    </>
  )

  return (
    <>
      <Row gutter={16} className="mb-4">
        <Col span={6}>
          <Input placeholder="搜索报备编号/作业描述/部门" prefix={<SearchOutlined />}
            value={searchText} onChange={e => setSearchText(e.target.value)} onPressEnter={handleSearch} />
        </Col>
        <Col span={5}>
          <Select placeholder="状态" allowClear value={statusFilter}
            onChange={v => { setStatusFilter(v); setDailyRiskReportQueryParams({ page: 1 }) }}
            style={{ width: '100%' }}
            options={REPORT_STATUS_OPTIONS.map(o => ({ value: o.value, label: o.label }))} />
        </Col>
        <Col span={5}>
          <Input placeholder="部门" allowClear value={deptFilter}
            onChange={e => { setDeptFilter(e.target.value || undefined); setDailyRiskReportQueryParams({ page: 1 }) }} />
        </Col>
        <Col span={3}>
          <Button type="primary" icon={<SearchOutlined />} onClick={handleSearch}>查询</Button>
        </Col>
        <Col span={5}>
          <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>新建报备</Button>
        </Col>
      </Row>

      <Table columns={columns} dataSource={dailyRiskReports} rowKey="id" loading={isLoading} scroll={{ x: 1100 }}
        pagination={{
          current: dailyRiskReportQueryParams.page, pageSize: dailyRiskReportQueryParams.page_size, total: dailyRiskReportTotal,
          showSizeChanger: true, showTotal: t => `共 ${t} 条`,
          onChange: (page, pageSize) => setDailyRiskReportQueryParams({ page, page_size: pageSize })
        }} />

      <Modal forceRender title={editingRecord ? '编辑每日风险作业报备' : '新建每日风险作业报备'} open={modalVisible}
        onOk={handleSubmit} onCancel={() => setModalVisible(false)} width={800} okText="确认" cancelText="取消">
        <Form form={editingRecord ? editForm : form} layout="vertical">
          {formContent}
        </Form>
      </Modal>

      <Modal forceRender title="驳回原因" open={rejectVisible}
        onOk={handleRejectConfirm} onCancel={() => setRejectVisible(false)} okText="确认驳回" cancelText="取消">
        <TextArea rows={4} placeholder="请输入驳回原因" value={rejectReason}
          onChange={e => setRejectReason(e.target.value)} />
      </Modal>
    </>
  )
}
