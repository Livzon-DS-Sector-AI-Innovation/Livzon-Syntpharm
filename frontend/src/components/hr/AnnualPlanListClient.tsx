'use client'
import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import { uploadAnnualTrainingPlan } from '@/actions/hr'

import { useState } from 'react'
import {
  Button,
  Card,
  Row,
  Col,
  Popconfirm,
  Spin,
  Modal,
  Form,
  Select,
  Upload,
} from 'antd'
import { PlusOutlined, DeleteOutlined, EditOutlined, FileTextOutlined, UploadOutlined } from '@ant-design/icons'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AnnualTrainingPlan } from '@/types/hr'
import { fetchAnnualTrainingPlans, fetchDepartments } from '@/lib/api/client/hr'
import { createAnnualTrainingPlan, deleteAnnualTrainingPlan } from '@/actions/hr'

const YEAR_OPTIONS = [2024, 2025, 2026, 2027, 2028]

export default function AnnualPlanListClient() {
  const router = useRouter()
  const { message } = useAppError()
  const queryClient = useQueryClient()

  const [selectedYear, setSelectedYear] = useState<number | undefined>(2026)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [form] = Form.useForm()
  const [submitting, setSubmitting] = useState(false)
  const modalLoading = false

  const { data: plans = [], isLoading: loading } = useQuery<AnnualTrainingPlan[]>({
    queryKey: ['hr-annual-plans', { year: selectedYear, page_size: 200 }],
    queryFn: async () => {
      const res = await fetchAnnualTrainingPlans({
        year: selectedYear,
        page_size: 200
      })
      return res.data || []
    },
  })

  const { data: departments = [] } = useQuery<string[]>({
    queryKey: ['hr-departments-names'],
    queryFn: async () => {
      const res = await fetchDepartments({ page_size: 200 })
      return (res.data || []).map((d: { name: string }) => d.name)
    },
    enabled: isModalOpen,
  })

  const handleDelete = async (id: string) => {
    try {
      await deleteAnnualTrainingPlan(id)
      queryClient.invalidateQueries({ queryKey: ['hr-annual-plans'] })
      message.success('删除成功')
    } catch (err: unknown) {
      message.error(formatError(err, '删除失败'))
    }
  }

  const openModal = () => {
    setIsModalOpen(true)
  }

  const handleCreate = async (values: { year: number; department: string }) => {
    setSubmitting(true)
    try {
      const res = await createAnnualTrainingPlan({
        year: values.year,
        department: values.department,
        status: '草稿'
      })
      message.success('年度培训计划创建成功')
      setIsModalOpen(false)
      form.resetFields()
      const planId = res.data?.id
      if (planId) {
        router.push(`/hr/training/annual-plan?id=${planId}`)
      } else {
        queryClient.invalidateQueries({ queryKey: ['hr-annual-plans'] })
      }
    } catch (err: unknown) {
      const msg = (formatError(err, ''))
      if (msg.includes('已存在') || msg.includes('Duplicate')) {
        message.error('该部门年度培训计划已存在')
      } else {
        message.error(msg || '创建失败')
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* 顶部筛选与新建 */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="text-sm text-[var(--color-steel)]">年份：</span>
          <Select
            style={{ width: 120 }}
            value={selectedYear}
            onChange={(val) => setSelectedYear(val)}
            options={YEAR_OPTIONS.map((y) => ({ label: `${y}年`, value: y }))}
            allowClear
            placeholder="全部年份"
          />
        </div>
        <Button type="primary" icon={<PlusOutlined />} onClick={openModal}>
          新建年度计划
        </Button>
        <Upload accept=".xlsx,.xls" showUploadList={false} customRequest={async ({ file }) => {
          try {
            const d = await uploadAnnualTrainingPlan(file as File)
            message.success(d.message)
            queryClient.invalidateQueries({ queryKey: ['hr-annual-plans'] })
          } catch { message.error('上传失败') }
        }}>
          <Button icon={<UploadOutlined />}>上传计划明细</Button>
        </Upload>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Spin size="large" tip="加载中..." />
        </div>
      ) : plans.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-gray-400">
          <FileTextOutlined className="text-5xl mb-4" />
          <p>
            {selectedYear ? `${selectedYear}年暂无年度培训计划` : '暂无年度培训计划'}
          </p>
          <p className="text-sm mt-2">点击上方按钮新建</p>
        </div>
      ) : (
        <Row gutter={[16, 16]}>
          {plans.map((plan) => (
            <Col xs={24} sm={12} lg={8} key={plan.id}>
              <Card
                hoverable
                className="h-full"
                actions={[
                  <Link key="edit" href={`/hr/training/annual-plan?id=${plan.id}`}>
                    <Button type="link" icon={<EditOutlined />}>
                      编辑
                    </Button>
                  </Link>,
                  <Popconfirm
                    key="delete"
                    title="确认删除该年度培训计划？"
                    onConfirm={() => handleDelete(plan.id)}
                  >
                    <Button type="link" danger icon={<DeleteOutlined />}>
                      删除
                    </Button>
                  </Popconfirm>,
                ]}
              >
                <div className="flex items-start gap-4">
                  <div className="mt-1">
                    <FileTextOutlined className="text-2xl text-[var(--color-primary)]" />
                  </div>
                  <div>
                    <h3 className="text-[16px] font-semibold text-[var(--color-charcoal)] mb-1">
                      {plan.department}
                    </h3>
                    <p className="text-[14px] text-[var(--color-steel)]">
                      {plan.year} 年度培训计划
                    </p>
                    <p className="text-[12px] text-gray-400 mt-1">
                      状态：{plan.status}
                    </p>
                  </div>
                </div>
              </Card>
            </Col>
          ))}
        </Row>
      )}

      {/* 新建模态框 */}
      <Modal
        title="新建年度培训计划"
        open={isModalOpen}
        onCancel={() => {
          setIsModalOpen(false)
          form.resetFields()
        }}
        footer={null}
        destroyOnHidden
      >
        <Spin spinning={modalLoading} tip="加载部门列表...">
          <Form
            form={form}
            layout="vertical"
            onFinish={handleCreate}
            initialValues={{ year: new Date().getFullYear() }}
            className="mt-4"
          >
            <Form.Item
              label="年度"
              name="year"
              rules={[{ required: true, message: '请选择年度' }]}
            >
              <Select
                options={YEAR_OPTIONS.map((y) => ({ label: `${y}年`, value: y }))}
                placeholder="选择年度"
              />
            </Form.Item>

            <Form.Item
              label="部门"
              name="department"
              rules={[{ required: true, message: '请选择部门' }]}
            >
              <Select
                showSearch
                placeholder="选择部门"
                options={departments.map((d) => ({ label: d, value: d }))}
                filterOption={(input, option) =>
                  (option?.label ?? '').toLowerCase().includes(input.toLowerCase())
                }
              />
            </Form.Item>

            <Form.Item className="mb-0 flex justify-end gap-2">
              <Button onClick={() => setIsModalOpen(false)}>取消</Button>
              <Button type="primary" htmlType="submit" loading={submitting}>
                创建
              </Button>
            </Form.Item>
          </Form>
        </Spin>
      </Modal>
    </div>
  )
}
