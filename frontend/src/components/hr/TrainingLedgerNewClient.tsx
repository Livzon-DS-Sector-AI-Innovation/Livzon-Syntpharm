'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  Button,
  Card,
  Form,
  Select,
  Spin,
} from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import { fetchDepartments, fetchEmployees } from '@/lib/api/client/hr'
import { createTrainingLedgerPage } from '@/actions/hr'
import type { Employee } from '@/types/hr'

export default function TrainingLedgerNewClient() {
  const router = useRouter()
  const { message } = useAppError()

  const [form] = Form.useForm()
  const [submitting, setSubmitting] = useState(false)
  const [selectedDept, setSelectedDept] = useState<string | null>(null)

  const { data: departments = [], isLoading: loading } = useQuery<string[]>({
    queryKey: ['hr-departments-names'],
    queryFn: async () => {
      const res = await fetchDepartments({ page_size: 200 })
      return (res.data || []).map((d: { name: string }) => d.name)
    },
  })

  const { data: employees = [] } = useQuery<Employee[]>({
    queryKey: ['hr-employees-by-dept', selectedDept],
    queryFn: async () => {
      if (!selectedDept) return []
      const res = await fetchEmployees({ department: selectedDept, page_size: 100 })
      return res.data || []
    },
    enabled: !!selectedDept,
  })

  const handleDeptChange = (dept: string) => {
    setSelectedDept(dept)
    form.setFieldValue('employee_number', undefined)
    if (!dept) return
  }

  const handleSubmit = async (values: { employee_number: string }) => {
    const emp = employees.find((e) => e.employee_number === values.employee_number)
    if (!emp) {
      message.error('请选择人员')
      return
    }
    setSubmitting(true)
    try {
      await createTrainingLedgerPage({
        employee_number: emp.employee_number,
        employee_name: emp.name,
        ledger_type: 'event',
      })
      message.success('培训台账创建成功')
      router.push(`/hr/training/ledger?employee_number=${emp.employee_number}`)
    } catch (err: unknown) {
      if ((formatError(err, ''))?.includes('Duplicate') || (formatError(err, ''))?.includes('已存在')) {
        message.warning('该员工的培训台账已存在')
        router.push(`/hr/training/ledger?employee_number=${emp.employee_number}`)
      } else {
        message.error(formatError(err, '创建失败'))
      }
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Spin size="large" tip="加载中..." />
      </div>
    )
  }

  return (
    <Card className="max-w-xl">
      <Form form={form} layout="vertical" onFinish={handleSubmit}>
        <Form.Item
          label="所属部门"
          name="department"
          rules={[{ required: true, message: '请选择部门' }]}
        >
          <Select
            showSearch
            placeholder="选择部门"
            options={departments.map((d) => ({ label: d, value: d }))}
            onChange={handleDeptChange}
            filterOption={(input, option) =>
              (option?.label ?? '').toLowerCase().includes(input.toLowerCase())
            }
          />
        </Form.Item>

        <Form.Item
          label="人员"
          name="employee_number"
          rules={[{ required: true, message: '请选择人员' }]}
        >
          <Select
            showSearch
            placeholder={selectedDept ? '选择人员' : '请先选择部门'}
            disabled={!selectedDept}
            options={employees.map((e) => ({
              label: `${e.name} (${e.employee_number})`,
              value: e.employee_number
            }))}
            filterOption={(input, option) =>
              (option?.label ?? '').toLowerCase().includes(input.toLowerCase())
            }
          />
        </Form.Item>

        <Form.Item className="mb-0">
          <Button type="primary" htmlType="submit" icon={<PlusOutlined />} loading={submitting}>
            创建培训台账
          </Button>
        </Form.Item>
      </Form>
    </Card>
  )
}
