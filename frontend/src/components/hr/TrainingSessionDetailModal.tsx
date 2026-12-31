'use client'
import { useAppError } from '@/components/common/AppErrorProvider'

import { formatError } from '@/lib/errors'
import { useState, useMemo } from 'react'
import {
  Button,
  DatePicker,
  Descriptions,
  Form,
  Input,
  Modal,
  Select,
  Space,
  Tag,
  TimePicker,
} from 'antd'
import dayjs from 'dayjs'
import { useQuery } from '@tanstack/react-query'
import { fetchDepartments, searchEmployees } from '@/lib/api/client/hr'
import PersonSelect from '@/components/common/PersonSelect'
import DepartmentTreeSelect from '@/components/common/DepartmentTreeSelect'
import { createTrainingSession, updateTrainingSession, sendTrainingSessionSelectTasksAction } from '@/actions/hr'
import type { TrainingSessionExtended as TrainingSession, TrainingSessionCreateInput, TrainingSessionUpdateInput } from '@/types/hr'

const TRAINING_METHODS = [
  { value: '面授', label: '面授' },
  { value: '函授', label: '函授' },
  { value: '远程教育', label: '远程教育' },
  { value: '自学', label: '自学' },
  { value: '其他', label: '其他' },
]

const STATUS_MAP: Record<string, { label: string; color: string }> = {
  draft: { label: '草稿', color: 'default' },
  notified: { label: '已通知', color: 'blue' },
  selecting: { label: '选择中', color: 'orange' },
  confirmed: { label: '已确认', color: 'cyan' },
  evaluated: { label: '已评估', color: 'purple' },
  archived: { label: '已归档', color: 'green' },
}

interface TrainingSessionDetailModalProps {
  open: boolean
  record: TrainingSession | null
  onClose: () => void
  onUpdated: () => void
  startEditing?: boolean
}

export default function TrainingSessionDetailModal({
  open,
  record,
  onClose,
  onUpdated,
  startEditing = false,
}: TrainingSessionDetailModalProps) {
  const { message } = useAppError()
  const [form] = Form.useForm()
  const isCreate = !record
  // Create mode or explicit startEditing: begin in edit mode; View mode: start read-only
  const [editing, setEditing] = useState(isCreate || startEditing)
  const [saving, setSaving] = useState(false)
  const nameToNumberMap = useMemo(() => {
    const map: Record<string, string> = {}
    const names = record?.employee_names ?? []
    const numbers = record?.employee_numbers ?? []
    names.forEach((name, index) => {
      const number = numbers[index]
      if (number) map[name] = number
    })
    return map
  }, [record?.employee_names, record?.employee_numbers])

  const missingNames = useMemo(
    () => (record?.employee_names ?? []).filter((name) => !nameToNumberMap[name]),
    [record?.employee_names, nameToNumberMap]
  )

  const { data: fetchedNumberMap = {}, isLoading: numbersLoading } = useQuery<Record<string, string>>({
    queryKey: ['hr-employee-numbers', missingNames],
    enabled: missingNames.length > 0,
    queryFn: async () => {
      const map: Record<string, string> = {}
      for (const name of missingNames) {
        const res = await searchEmployees({ keyword: name, page_size: 20 })
        const hit = res.find((item) => item.name === name && item.employee_number)
        if (hit?.employee_number) map[name] = hit.employee_number
      }
      return map
    },
  })

  const resolvedNumberMap = useMemo(
    () => ({ ...nameToNumberMap, ...fetchedNumberMap }),
    [nameToNumberMap, fetchedNumberMap]
  )
  const factory = (record?.factory as 'old' | 'new') || 'old'

  const { data: departments = [] } = useQuery<{ value: string; label: string }[]>({
    queryKey: ['hr-departments-options'],
    queryFn: async () => {
      const res = await fetchDepartments({ page_size: 100 })
      return (res.data || []).map((d: { name: string }) => ({ value: d.name, label: d.name }))
    },
  })

  // Compute initial form values
  const initialFormValues = useMemo(() => {
    if (record) {
      return {
        factory: record.factory || 'old',
        department: record.department,
        training_date: record.training_date ? dayjs(record.training_date) : undefined,
        subject: record.subject,
        training_time:
          record.training_time_start && record.training_time_end
            ? [dayjs(record.training_time_start, 'HH:mm'), dayjs(record.training_time_end, 'HH:mm')]
            : undefined,
        location: record.location,
        trainer: record.trainer,
        training_method: record.training_method,
        content: record.content,
        trainee_departments: record.trainee_departments || [],
        employee_names: record.employee_names || [],
        issuer_department: record.issuer_department,
        issue_date: record.issue_date ? dayjs(record.issue_date) : undefined,
        remarks: record.remarks,
      }
    } else {
      return {
        factory: 'old',
        training_time: [dayjs('08:00', 'HH:mm'), dayjs('12:00', 'HH:mm')],
      }
    }
  }, [record])

  const handleSave = async () => {
    try {
      const values = await form.validateFields()
      setSaving(true)
      const employeeNames: string[] = values.employee_names || []
      const employeeNumbers = employeeNames.map((name: string) => resolvedNumberMap[name] || '')
      const missingNumbers = employeeNames.filter((_, index) => !employeeNumbers[index])
      if (missingNumbers.length > 0) {
        message.error(`无法匹配工号：${missingNumbers.join('、')}`)
        return
      }
      const payload: TrainingSessionCreateInput | TrainingSessionUpdateInput = {
        factory,
        department: values.department,
        training_date: values.training_date.format('YYYY-MM-DD'),
        subject: values.subject,
        training_time_start: values.training_time ? values.training_time[0].format('HH:mm') : undefined,
        training_time_end: values.training_time ? values.training_time[1].format('HH:mm') : undefined,
        location: values.location || undefined,
        trainer: values.trainer || undefined,
        training_method: values.training_method || undefined,
        content: values.content || undefined,
        trainee_departments: values.trainee_departments || [],
        employee_names: values.employee_names || [],
        employee_numbers: employeeNumbers,
        issuer_department: values.issuer_department || values.department,
        issue_date: values.issue_date ? values.issue_date.format('YYYY-MM-DD') : values.training_date.format('YYYY-MM-DD'),
        remarks: values.remarks || undefined,
      }

      if (isCreate) {
        await createTrainingSession(payload as TrainingSessionCreateInput)
        message.success('创建成功')
      } else {
        await updateTrainingSession(record!.id, payload as TrainingSessionUpdateInput)
        message.success('更新成功')
      }
      onUpdated()
      onClose()
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'errorFields' in err) return
      message.error((formatError(err, '操作失败')))
    } finally {
      setSaving(false)
    }
  }

  const handleSendSelectTasks = async () => {
    if (!record) return
    try {
      const json = await sendTrainingSessionSelectTasksAction(record.id)
      if (json.code === 200) {
        message.success(json.message || '已发送选择任务')
        onUpdated()
      } else {
        message.error(formatError({ message: json.message }, '发送失败'))
      }
    } catch (err: unknown) {
      message.error(formatError(err, '发送失败'))
    }
  }

  return (
    <Modal
      title={isCreate ? '新建培训记录' : record?.subject || '培训记录详情'}
      open={open}
      onCancel={onClose}
      width={800}
      footer={
        editing ? (
          <Space>
            <Button onClick={onClose}>取消</Button>
            <Button type="primary" onClick={handleSave} loading={saving || numbersLoading}>
              保存
            </Button>
          </Space>
        ) : (
          <Space>
            <Button onClick={onClose}>关闭</Button>
            {!isCreate && record?.status === 'draft' && (
              <>
                <Button type="primary" onClick={() => setEditing(true)}>
                  编辑
                </Button>
                <Button onClick={handleSendSelectTasks}>
                  发送选择任务
                </Button>
              </>
            )}
          </Space>
        )
      }
    >
      {/* View mode */}
      {!editing && record && (
        <Descriptions bordered size="small" column={2}>
          <Descriptions.Item label="状态">
            <Tag color={STATUS_MAP[record.status || 'draft']?.color || 'default'}>
              {STATUS_MAP[record.status || 'draft']?.label || record.status}
            </Tag>
          </Descriptions.Item>
          <Descriptions.Item label="主办部门">{record.department}</Descriptions.Item>
          <Descriptions.Item label="培训日期">{record.training_date || '-'}</Descriptions.Item>
          <Descriptions.Item label="培训主题" span={2}>{record.subject}</Descriptions.Item>
          <Descriptions.Item label="培训时间">
            {record.training_time_start && record.training_time_end
              ? `${record.training_time_start} ~ ${record.training_time_end}`
              : '-'}
          </Descriptions.Item>
          <Descriptions.Item label="培训地点">{record.location || '-'}</Descriptions.Item>
          <Descriptions.Item label="培训师">{record.trainer || '-'}</Descriptions.Item>
          <Descriptions.Item label="培训方式">{record.training_method || '-'}</Descriptions.Item>
          <Descriptions.Item label="落款部门">{record.issuer_department || '-'}</Descriptions.Item>
          <Descriptions.Item label="落款日期">{record.issue_date || '-'}</Descriptions.Item>
          <Descriptions.Item label="培训内容" span={2}>
            {record.content || '-'}
          </Descriptions.Item>
          <Descriptions.Item label="受训部门" span={2}>
            {(record.trainee_departments || []).length > 0
              ? record.trainee_departments!.join('、')
              : '-'}
          </Descriptions.Item>
          <Descriptions.Item label="应出席受训人员" span={2}>
            <div className="flex flex-wrap gap-1">
              {(record.employee_names || []).length > 0
                ? (record.employee_names || []).map((name, idx) => (
                    <Tag key={idx}>{name}</Tag>
                  ))
                : '-'}
            </div>
          </Descriptions.Item>
          <Descriptions.Item label="备注" span={2}>{record.remarks || '-'}</Descriptions.Item>
        </Descriptions>
      )}

      {/* Editable form */}
      {editing && (
        <Form key={open ? (record?.id || "new") : "closed"} form={form} layout="vertical" className="mt-4" initialValues={initialFormValues}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6">
            <Form.Item
              name="department"
              label="主办部门"
              rules={[{ required: true, message: '请选择主办部门' }]}
            >
              <Select showSearch placeholder="选择部门" options={departments} className="w-full" />
            </Form.Item>

            <Form.Item
              name="training_date"
              label="培训日期"
              rules={[{ required: true, message: '请选择培训日期' }]}
            >
              <DatePicker className="w-full" placeholder="选择日期" />
            </Form.Item>

            <Form.Item
              name="subject"
              label="培训主题"
              rules={[{ required: true, message: '请填写培训主题' }]}
              className="md:col-span-2"
            >
              <Input placeholder="请输入培训主题，如：安全生产规范培训" />
            </Form.Item>

            <Form.Item name="training_time" label="培训时间">
              <TimePicker.RangePicker className="w-full" format="HH:mm" />
            </Form.Item>

            <Form.Item name="location" label="培训地点">
              <Input placeholder="请输入培训地点" />
            </Form.Item>

            <Form.Item
              name="trainer"
              label="培训师"
              getValueFromEvent={(person: { name?: string } | null) => person?.name ?? ''}
            >
              <PersonSelect placeholder="搜索姓名选择培训师" />
            </Form.Item>

            <Form.Item name="training_method" label="培训方式">
              <Select showSearch placeholder="选择培训方式" options={TRAINING_METHODS} className="w-full" />
            </Form.Item>

            <Form.Item name="issuer_department" label="落款部门">
              <DepartmentTreeSelect valueField="name" placeholder="默认为主办部门" />
            </Form.Item>

            <Form.Item name="issue_date" label="落款日期">
              <DatePicker className="w-full" placeholder="默认为培训日期" />
            </Form.Item>

            <Form.Item name="content" label="培训内容" className="md:col-span-2">
              <Input.TextArea rows={3} placeholder="请输入培训内容" />
            </Form.Item>
          </div>

          <Form.Item name="trainee_departments" label="培训人员（受训部门）">
            <Select
              mode="multiple"
              placeholder="选择受训部门（可多选）"
              options={departments}
              className="w-full"
            />
          </Form.Item>

          <Form.Item name="remarks" label="备注">
            <Input.TextArea rows={2} placeholder="备注" />
          </Form.Item>
        </Form>
      )}
    </Modal>
  )
}
