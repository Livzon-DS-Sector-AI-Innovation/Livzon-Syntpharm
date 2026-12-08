'use client'
import { useAppError } from '@/components/common/AppErrorProvider'

import { formatError } from '@/lib/errors'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button,
  Card,
  Select,
  Tag,
} from 'antd'
import {
  CalendarOutlined,
  EnvironmentOutlined,
  UserOutlined,
  TeamOutlined,
  CheckCircleOutlined,
} from '@ant-design/icons'
import { fetchDepartments } from '@/lib/api/client/hr'
import { submitTrainingSelectTaskAction } from '@/actions/hr'
import type { components } from '@/types/generated/schema'
import { RemoteEmployeeSelect, type RemoteEmployeeOption } from '@/components/hr/RemoteEmployeeSelect'

interface TrainingSelectClientProps {
  token: string
  initialData: components['schemas']['TrainingSelectTask']
}

export default function TrainingSelectClient({
  token,
  initialData,
}: TrainingSelectClientProps) {
  const { message } = useAppError()
  const taskDept = initialData?.department || ''
  const [selectedDepts, setSelectedDepts] = useState<string[]>(taskDept ? [taskDept] : [])
  const [selectedEmployees, setSelectedEmployees] = useState<RemoteEmployeeOption[]>([])
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [resultData, setResultData] = useState<components['schemas']['TrainingSelectTask'] | null>(null)

  const { data: departments = [], isLoading: loading } = useQuery({
    queryKey: ['departments'],
    queryFn: async () => {
      const res = await fetchDepartments({ page_size: 100 })
      return (res.data || []).map((d: { name: string }) => ({ value: d.name, label: d.name }))
    },
  })

  const selectedNumbers = selectedEmployees.map((e) => e.employee_number).filter(Boolean)

  const handleSubmit = async () => {
    if (selectedNumbers.length === 0) {
      message.warning('请至少选择一位受训人员')
      return
    }
    setSubmitting(true)
    try {
      const res = await submitTrainingSelectTaskAction(token, {
        employee_numbers: selectedNumbers,
        employee_names: selectedEmployees.map((e) => e.name),
      })
      setResultData(res)
      setSubmitted(true)
      message.success('选择结果已提交')
    } catch (err: unknown) {
      message.error(formatError(err, '提交失败'))
    } finally {
      setSubmitting(false)
    }
  }

  if (submitted && resultData) {
    return (
      <Card className="shadow-sm">
        <div className="text-center py-8">
          <CheckCircleOutlined className="text-5xl text-green-500 mb-4" />
          <h2 className="text-xl font-semibold mb-2">选择结果已提交</h2>
          <p className="text-[var(--text-tertiary)] mb-6">
            已为 {initialData?.department || ''} 的 {initialData?.training_date || ''} {initialData?.subject || ''} 培训
            选择 {selectedNumbers.length} 位受训人员
          </p>

          <div className="text-left bg-[var(--bg-subtle)] rounded-lg p-4 mb-6">
            <h3 className="font-semibold mb-2">培训信息</h3>
            <div className="grid grid-cols-2 gap-2 text-sm">
              <div><span className="text-[var(--text-tertiary)]">主办部门：</span> {initialData?.department || ''}</div>
              <div><span className="text-[var(--text-tertiary)]">培训日期：</span> {initialData?.training_date || ''}</div>
              <div><span className="text-[var(--text-tertiary)]">培训主题：</span> {initialData?.subject || ''}</div>
              <div><span className="text-[var(--text-tertiary)]">培训地点：</span> {initialData?.location || '待定'}</div>
              <div><span className="text-[var(--text-tertiary)]">培训师：</span> {initialData?.trainer || '待定'}</div>
              <div><span className="text-[var(--text-tertiary)]">培训方式：</span> {initialData?.training_method || '待定'}</div>
            </div>
          </div>

          <div className="text-left">
            <h3 className="font-semibold mb-2">已选择的受训人员（{selectedEmployees.length}人）</h3>
            <div className="flex flex-wrap gap-2">
              {selectedEmployees.map((e) => (
                <Tag key={e.employee_number} color="blue">
                  {e.name} ({e.employee_number})
                </Tag>
              ))}
            </div>
          </div>
        </div>
      </Card>
    )
  }

  return (
    <div className="space-y-4">
      <Card className="shadow-sm">
        <h1 className="text-lg font-semibold mb-4">选择受训人员</h1>

        <div className="bg-[var(--bg-subtle)] rounded-lg p-4 mb-4 text-sm space-y-1">
          <div className="flex items-center gap-2">
            <CalendarOutlined className="text-gray-400" />
            <span>
              <span className="text-[var(--text-tertiary)]">培训日期：</span> {initialData?.training_date || ''}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <TeamOutlined className="text-gray-400" />
            <span>
              <span className="text-[var(--text-tertiary)]">主办部门：</span> {initialData?.department || ''}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <UserOutlined className="text-gray-400" />
            <span>
              <span className="text-[var(--text-tertiary)]">培训主题：</span> {initialData?.subject || ''}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <EnvironmentOutlined className="text-gray-400" />
            <span>
              <span className="text-[var(--text-tertiary)]">培训地点：</span> {initialData?.location || '待定'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <UserOutlined className="text-gray-400" />
            <span>
              <span className="text-[var(--text-tertiary)]">培训师：</span> {initialData?.trainer || '待定'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <UserOutlined className="text-gray-400" />
            <span>
              <span className="text-[var(--text-tertiary)]">培训方式：</span> {initialData?.training_method || '待定'}
            </span>
          </div>
        </div>
      </Card>

      <Card className="shadow-sm">
        <h2 className="font-semibold mb-3">选择受训部门</h2>
        <Select
          mode="multiple"
          placeholder="选择受训部门（可多选）"
          options={departments}
          value={selectedDepts}
          className="w-full"
          onChange={(value: string[]) => setSelectedDepts(value)}
          loading={loading}
        />
      </Card>

      <Card className="shadow-sm">
        <h2 className="font-semibold mb-3">选择受训人员（{selectedNumbers.length}人）</h2>
        <RemoteEmployeeSelect
          mode="multiple"
          source="employees"
          valueKey="employee_number"
          departments={selectedDepts}
          allowClear
          placeholder="搜索姓名或工号选择受训人员（可多选）"
          value={selectedNumbers}
          fallbackOptions={selectedEmployees}
          onSelectionChange={setSelectedEmployees}
        />
      </Card>

      <div className="flex justify-center">
        <Button
          type="primary"
          size="large"
          onClick={handleSubmit}
          loading={submitting}
          disabled={selectedNumbers.length === 0}
        >
          提交选择结果
        </Button>
      </div>
    </div>
  )
}
