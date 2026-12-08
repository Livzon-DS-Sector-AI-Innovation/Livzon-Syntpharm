'use client'

import { formatError } from '@/lib/errors'
import { useAppError } from '@/components/common/AppErrorProvider'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import dayjs from 'dayjs'
import {
  Button,
  Input,
  Select,
  Modal,
  Form,
  DatePicker,
  Row,
  Col,
} from 'antd'
import {
  PlusOutlined,
  EditOutlined,
  DeleteOutlined,
  StopOutlined,
  CheckCircleOutlined,
  TeamOutlined,
} from '@ant-design/icons'
import {
  getContractors,
  createContractor,
  updateContractor,
  deleteContractor,
  blacklistContractor,
  activateContractor,
  updateContractorTraining,
} from '@/actions/safety'
import type { Contractor, ContractorFormData, QualificationTypeEnum } from '@/types/safety'
import {
  CONTRACTOR_STATUS_OPTIONS,
  QUALIFICATION_TYPE_OPTIONS,
  QUALIFICATION_LEVEL_OPTIONS,
  CONTRACTOR_TRAINING_STATUS_OPTIONS,
} from '@/types/safety'
import {
  DataTable,
  PageContainer,
  PageHeader,
  StatusBadge,
  type DataTableColumn,
  type StatusTone,
} from '@/components/ui'

function toStatusTone(color?: string): StatusTone {
  if (color === 'green' || color === 'success') return 'success'
  if (color === 'red' || color === 'error') return 'error'
  if (color === 'orange' || color === 'warning' || color === 'gold') return 'warning'
  if (color === 'blue' || color === 'processing') return 'brand'
  return 'neutral'
}

export default function ContractorPage() {
  const { message, modal } = useAppError()
  const [form] = Form.useForm()
  const [modalVisible, setModalVisible] = useState(false)
  const [editingRecord, setEditingRecord] = useState<Contractor | null>(null)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [statusFilter, setStatusFilter] = useState<string | undefined>()
  const [typeFilter, setTypeFilter] = useState<string | undefined>()
  const [trainingFilter, setTrainingFilter] = useState<string | undefined>()
  const [keyword, setKeyword] = useState('')

  const { data: contractorsData, isLoading, refetch } = useQuery({
    queryKey: ['safety-contractors', { page, pageSize, statusFilter, typeFilter, trainingFilter, keyword }],
    queryFn: async () => {
      const response = await getContractors({
        page,
        page_size: pageSize,
        status: statusFilter,
        qualification_type: typeFilter,
        training_status: trainingFilter,
        keyword: keyword || undefined,
      })
      if (response.code === 200) {
        return { data: response.data, total: response.meta?.total || 0 }
      }
      return { data: [], total: 0 }
    },
  })

  const data = contractorsData?.data || []
  const total = contractorsData?.total || 0

  const handleAdd = () => {
    setEditingRecord(null)
    form.resetFields()
    setModalVisible(true)
  }

  const handleEdit = (record: Contractor) => {
    setEditingRecord(record)
    form.setFieldsValue({
      ...record,
      qualification_expiry: record.qualification_expiry ? dayjs(record.qualification_expiry) : null,
      safety_license_expiry: record.safety_license_expiry ? dayjs(record.safety_license_expiry) : null,
      insurance_expiry: record.insurance_expiry ? dayjs(record.insurance_expiry) : null,
    })
    setModalVisible(true)
  }

  const handleSubmit = async () => {
    try {
      const values = await form.validateFields()
      const formattedValues = {
        ...values,
        qualification_expiry: values.qualification_expiry ? values.qualification_expiry.toISOString() : undefined,
        safety_license_expiry: values.safety_license_expiry ? values.safety_license_expiry.toISOString() : undefined,
        insurance_expiry: values.insurance_expiry ? values.insurance_expiry.toISOString() : undefined,
      }
      if (editingRecord) {
        const response = await updateContractor(editingRecord.id, formattedValues)
        if (response.code === 200) {
          message.success('更新成功')
          setModalVisible(false)
          void refetch()
        } else {
          message.error(formatError({ message: response.message }, '更新失败'))
        }
      } else {
        const response = await createContractor(formattedValues as ContractorFormData)
        if (response.code === 200) {
          message.success('创建成功')
          setModalVisible(false)
          form.resetFields()
          void refetch()
        } else {
          message.error(formatError({ message: response.message }, '创建失败'))
        }
      }
    } catch {
      /* validation error */
    }
  }

  const handleDeleteItems = (records: Contractor[], clearSelection: () => void) => {
    if (records.length === 0) return
    modal.confirm({
      title: records.length === 1 ? '确认删除' : `确认批量删除 ${records.length} 家承包商？`,
      content:
        records.length === 1
          ? `确定要删除承包商「${records[0].company_name}」吗？`
          : `确定要删除选中的 ${records.length} 家承包商吗？`,
      okText: '确认删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        let succeeded = 0
        let failed = 0
        for (const item of records) {
          const response = await deleteContractor(item.id)
          if (response.code === 200) succeeded++
          else failed++
        }
        if (failed === 0) {
          message.success(`成功删除 ${succeeded} 条记录`)
        } else {
          message.warning(`删除完成：${succeeded} 条成功，${failed} 条失败`)
        }
        clearSelection()
        void refetch()
      },
    })
  }

  const handleBatchActivate = async (records: Contractor[], clearSelection: () => void) => {
    let ok = 0
    for (const item of records) {
      if (item.status === 'active') continue
      const res = await activateContractor(item.id)
      if (res.code === 200) ok++
    }
    if (ok > 0) {
      message.success(`已激活 ${ok} 家承包商`)
      clearSelection()
      void refetch()
    }
  }

  const handleBatchTrainingPass = async (records: Contractor[], clearSelection: () => void) => {
    let ok = 0
    for (const item of records) {
      if (item.training_status === 'passed') continue
      const res = await updateContractorTraining(item.id, 'passed')
      if (res.code === 200) ok++
    }
    if (ok > 0) {
      message.success(`已标记 ${ok} 家培训合格`)
      clearSelection()
      void refetch()
    }
  }

  const handleBlacklist = async (id: string) => {
    const response = await blacklistContractor(id)
    if (response.code === 200) {
      message.success('已加入黑名单')
      void refetch()
    } else {
      message.error(formatError({ message: response.message }, '操作失败'))
    }
  }

  const handleActivate = async (id: string) => {
    const response = await activateContractor(id)
    if (response.code === 200) {
      message.success('已激活')
      void refetch()
    } else {
      message.error(formatError({ message: response.message }, '操作失败'))
    }
  }

  const handleTrainingUpdate = async (id: string, trainingStatus: string) => {
    const response = await updateContractorTraining(id, trainingStatus)
    if (response.code === 200) {
      message.success('培训状态已更新')
      void refetch()
    } else {
      message.error(formatError({ message: response.message }, '操作失败'))
    }
  }

  const columns: DataTableColumn<Contractor>[] = [
    { title: '编号', dataIndex: 'contractor_no', key: 'contractor_no', width: 130, mono: true },
    { title: '公司名称', dataIndex: 'company_name', key: 'company_name', width: 190, ellipsis: true },
    {
      title: '资质类型',
      dataIndex: 'qualification_type',
      key: 'qualification_type',
      width: 110,
      filterLabel: (v) => QUALIFICATION_TYPE_OPTIONS.find((o) => o.value === v)?.label || v,
      columnFilter: {
        type: 'select',
        options: QUALIFICATION_TYPE_OPTIONS.map((o) => ({ value: o.value, label: o.label })),
        value: typeFilter,
        onChange: (v) => {
          setTypeFilter(v !== undefined ? String(v) : undefined)
          setPage(1)
        },
      },
      render: (t: QualificationTypeEnum) => {
        const opt = QUALIFICATION_TYPE_OPTIONS.find((o) => o.value === t)
        return <StatusBadge tone="neutral" hideDot>{opt?.label || t}</StatusBadge>
      },
    },
    { title: '联系人', dataIndex: 'contact_person', key: 'contact_person', width: 100 },
    {
      title: '培训状态',
      dataIndex: 'training_status',
      key: 'training_status',
      width: 100,
      filterLabel: (v) => CONTRACTOR_TRAINING_STATUS_OPTIONS.find((o) => o.value === v)?.label || v,
      columnFilter: {
        type: 'select',
        options: CONTRACTOR_TRAINING_STATUS_OPTIONS.map((o) => ({ value: o.value, label: o.label })),
        value: trainingFilter,
        onChange: (v) => {
          setTrainingFilter(v !== undefined ? String(v) : undefined)
          setPage(1)
        },
      },
      render: (s: string) => {
        const opt = CONTRACTOR_TRAINING_STATUS_OPTIONS.find((o) => o.value === s)
        return <StatusBadge tone={toStatusTone(opt?.color)}>{opt?.label || s}</StatusBadge>
      },
    },
    {
      title: '安全绩效',
      dataIndex: 'safety_performance_score',
      key: 'score',
      width: 100,
      align: 'right',
      mono: true,
      render: (s: number | undefined) => (s !== undefined && s !== null ? `${s}分` : '—'),
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 96,
      filterLabel: (v) => CONTRACTOR_STATUS_OPTIONS.find((o) => o.value === v)?.label || v,
      columnFilter: {
        type: 'select',
        options: CONTRACTOR_STATUS_OPTIONS.map((o) => ({ value: o.value, label: o.label })),
        value: statusFilter,
        onChange: (v) => {
          setStatusFilter(v !== undefined ? String(v) : undefined)
          setPage(1)
        },
      },
      render: (s: string) => {
        const opt = CONTRACTOR_STATUS_OPTIONS.find((o) => o.value === s)
        return <StatusBadge tone={toStatusTone(opt?.color)}>{opt?.label || s}</StatusBadge>
      },
    },
  ]

  return (
    <PageContainer variant="list">
      <PageHeader
        title="承包商管理"
        actions={
          <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>
            新建承包商
          </Button>
        }
      />

      <DataTable<Contractor>
        tableId="safety-contractors"
        columns={columns}
        dataSource={data}
        rowKey="id"
        loading={isLoading}
        columnFilterMode="manual"
        scroll={{ x: 960 }}
        onRefresh={() => void refetch()}
        selectable
        renderSingleActions={(r, { clearSelection }) => (
          <>
            <Button size="small" type="primary" icon={<EditOutlined />} onClick={() => handleEdit(r)}>
              编辑
            </Button>
            {r.status !== 'active' && (
              <Button size="small" icon={<CheckCircleOutlined />} onClick={() => void handleActivate(r.id)}>
                激活
              </Button>
            )}
            {r.training_status !== 'passed' && (
              <Button
                size="small"
                icon={<TeamOutlined />}
                onClick={() => void handleTrainingUpdate(r.id, 'passed')}
              >
                培训合格
              </Button>
            )}
            {r.status !== 'blacklisted' && (
              <Button size="small" danger icon={<StopOutlined />} onClick={() => void handleBlacklist(r.id)}>
                拉黑
              </Button>
            )}
            <Button
              size="small"
              danger
              icon={<DeleteOutlined />}
              onClick={() => handleDeleteItems([r], clearSelection)}
            >
              删除
            </Button>
          </>
        )}
        renderBatchActions={(records, { clearSelection }) => (
          <>
            <Button
              size="small"
              icon={<CheckCircleOutlined />}
              onClick={() => void handleBatchActivate(records, clearSelection)}
            >
              批量激活
            </Button>
            <Button
              size="small"
              icon={<TeamOutlined />}
              onClick={() => void handleBatchTrainingPass(records, clearSelection)}
            >
              批量培训合格
            </Button>
            <Button
              size="small"
              danger
              icon={<DeleteOutlined />}
              onClick={() => handleDeleteItems(records, clearSelection)}
            >
              批量删除 ({records.length})
            </Button>
          </>
        )}
        search={{
          value: keyword,
          onChange: (val) => {
            setKeyword(val)
            setPage(1)
          },
          placeholder: '搜索承包商名称 / 编号',
        }}
        onResetFilters={() => {
          setKeyword('')
          setStatusFilter(undefined)
          setTypeFilter(undefined)
          setTrainingFilter(undefined)
          setPage(1)
        }}
        pagination={{
          current: page,
          pageSize,
          total,
          showQuickJumper: true,
          onChange: (p, ps) => {
            setPage(p)
            setPageSize(ps)
          },
        }}
      />

      <Modal
        title={editingRecord ? '编辑承包商' : '新建承包商'}
        open={modalVisible}
        onOk={handleSubmit}
        onCancel={() => setModalVisible(false)}
        width={900}
        okText="确认"
        cancelText="取消"
      >
        <Form form={form} layout="vertical" initialValues={editingRecord || { qualification_type: 'other' }}>
          <Row gutter={16}>
            <Col span={8}><Form.Item name="contractor_no" label="承包商编号" rules={[{ required: true }]}><Input /></Form.Item></Col>
            <Col span={8}><Form.Item name="company_name" label="公司名称" rules={[{ required: true }]}><Input /></Form.Item></Col>
            <Col span={8}><Form.Item name="qualification_type" label="资质类型" rules={[{ required: true }]}><Select options={QUALIFICATION_TYPE_OPTIONS.map((o) => ({ value: o.value, label: o.label }))} /></Form.Item></Col>
          </Row>
          <Row gutter={16}>
            <Col span={8}><Form.Item name="legal_representative" label="法定代表人"><Input /></Form.Item></Col>
            <Col span={8}><Form.Item name="contact_person" label="联系人" rules={[{ required: true }]}><Input /></Form.Item></Col>
            <Col span={8}><Form.Item name="contact_phone" label="联系电话"><Input /></Form.Item></Col>
          </Row>
          <Form.Item name="business_scope" label="经营范围"><Input.TextArea rows={2} /></Form.Item>
          <Row gutter={16}>
            <Col span={6}><Form.Item name="qualification_level" label="资质等级"><Select options={QUALIFICATION_LEVEL_OPTIONS.map((o) => ({ value: o.value, label: o.label }))} /></Form.Item></Col>
            <Col span={6}><Form.Item name="qualification_cert_no" label="资质证书编号"><Input /></Form.Item></Col>
            <Col span={6}><Form.Item name="qualification_expiry" label="资质有效期"><DatePicker style={{ width: '100%' }} /></Form.Item></Col>
            <Col span={6}><Form.Item name="safety_license_no" label="安全许可证"><Input /></Form.Item></Col>
          </Row>
          <Row gutter={16}>
            <Col span={8}><Form.Item name="safety_license_expiry" label="安全许可证有效期"><DatePicker style={{ width: '100%' }} /></Form.Item></Col>
            <Col span={8}><Form.Item name="insurance_expiry" label="保险有效期"><DatePicker style={{ width: '100%' }} /></Form.Item></Col>
            <Col span={8}><Form.Item name="insurance_info" label="保险信息"><Input /></Form.Item></Col>
          </Row>
          <Row gutter={16}>
            <Col span={12}><Form.Item name="safety_officer_name" label="安全负责人"><Input /></Form.Item></Col>
            <Col span={12}><Form.Item name="safety_officer_phone" label="安全负责人电话"><Input /></Form.Item></Col>
          </Row>
          <Form.Item name="notes" label="备注"><Input.TextArea rows={2} /></Form.Item>
        </Form>
      </Modal>
    </PageContainer>
  )
}
