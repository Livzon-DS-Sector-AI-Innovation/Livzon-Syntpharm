'use client'
import { useAppError } from '@/components/common/AppErrorProvider'

import { formatError } from '@/lib/errors'
import { useEffect,
  useState } from 'react'
import { Button,
  Card,
  Form,
  Input,
  Modal,
  Popconfirm,
  Select,
  Space,
  Table,
  Tabs,
} from 'antd'
import { PlusOutlined, DeleteOutlined, EditOutlined, SyncOutlined } from '@ant-design/icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type {
  TrainingTeam,
  TrainingTeamCreateInput,
  TrainingTeamUpdateInput,
  TrainingSpecialist,
  TrainingOpenIdsSyncResult,
} from '@/types/hr'
import { fetchTrainingSpecialists, fetchTrainingTeams, fetchDepartments, fetchHrJob } from '@/lib/api/client/hr'
import { usePollingJob } from '@/hooks/usePollingJob'
import {
  upsertTrainingSpecialistAction,
  deleteTrainingSpecialistAction,
  createTrainingTeamAction,
  updateTrainingTeamAction,
  deleteTrainingTeamAction,
  syncTrainingSpecialistsFeishuOpenIds,
} from '@/actions/hr'
import { RemoteEmployeeSelect, type RemoteEmployeeOption } from '@/components/hr/RemoteEmployeeSelect'



export default function TrainingSpecialistsClient() {
  const { message } = useAppError()
  const queryClient = useQueryClient()
  // ── Specialist state ──
  const [modalOpen, setModalOpen] = useState(false)
  const [editingRecord, setEditingRecord] = useState<TrainingSpecialist | null>(null)
  const [form] = Form.useForm()
  const factory = 'old'
  const [saving, setSaving] = useState(false)
  const specialistDepartment = Form.useWatch('department', form) as string | undefined

  // ── Team state ──
  const [teamModalOpen, setTeamModalOpen] = useState(false)
  const [editingTeam, setEditingTeam] = useState<TrainingTeam | null>(null)
  const [teamForm] = Form.useForm()
  const teamFactory = 'old'
  const [teamSaving, setTeamSaving] = useState(false)
  const teamDepartment = Form.useWatch('department', teamForm) as string | undefined

  // ── Feishu open_id sync (background job) ──
  const [syncJobId, setSyncJobId] = useState<string | null>(null)
  const [syncStartedAt, setSyncStartedAt] = useState<number | null>(null)
  const syncJob = usePollingJob<TrainingOpenIdsSyncResult>({
    jobId: syncJobId,
    startedAt: syncStartedAt,
    queryKey: ['hr-job', syncJobId],
    fetchJob: async (id) => {
      const state = await fetchHrJob(id)
      return { job_id: id, status: state.status, result: state.result as TrainingOpenIdsSyncResult | null, error: state.error }
    },
  })

  useEffect(() => {
    if (syncJob.phase === 'done') {
      const result = syncJob.result
      message.success(`同步完成: ${result?.synced ?? 0} 人已更新, ${result?.failed ?? 0} 人未找到`)
      queryClient.invalidateQueries({ queryKey: ['hr-training-specialists'] })
    } else if (syncJob.phase === 'failed') {
      message.error(formatError({ message: syncJob.errorMessage }, '同步失败'))
    } else if (syncJob.phase === 'timeout') {
      message.error('同步超时，请稍后在列表中确认结果')
    } else if (syncJob.phase === 'unavailable') {
      message.warning('任务状态不可用（服务可能已重启），请刷新列表确认结果')
    }
  }, [syncJob.phase, syncJob.errorMessage, syncJob.result, queryClient, message])

  const { data: specialistsData, isLoading: loading, refetch: loadData } = useQuery<TrainingSpecialist[]>({
    queryKey: ['hr-training-specialists'],
    queryFn: async () => {
      const res = await fetchTrainingSpecialists()
      return (res.data as TrainingSpecialist[]) || []
    },
  })
  const data: TrainingSpecialist[] = specialistsData || []

  const { data: departments = [] } = useQuery<{ value: string; label: string }[]>({
    queryKey: ['hr-departments-options'],
    queryFn: async () => {
      const res = await fetchDepartments({ page_size: 200 })
      return (res.data || []).map((d: { name: string }) => ({ value: d.name, label: d.name }))
    },
  })

  const { data: teamsData, isLoading: teamsLoading, refetch: loadTeams } = useQuery<TrainingTeam[]>({
    queryKey: ['hr-training-teams', { teamFactory }],
    queryFn: async () => {
      const res = await fetchTrainingTeams(teamFactory)
      return (res.data as TrainingTeam[]) || []
    },
  })

  const teams = teamsData || []

  const handleSyncOpenIds = async () => {
    try {
      const json = await syncTrainingSpecialistsFeishuOpenIds()
      setSyncJobId(json.job_id)
      setSyncStartedAt(Date.now())
      message.info('同步任务已提交，正在后台处理…')
    } catch (err: unknown) {
      message.error(formatError(err, '同步失败'))
    }
  }

  const handleAdd = () => {
    setEditingRecord(null)
    form.resetFields()
    form.setFieldsValue({ factory: 'old' })
    setModalOpen(true)
  }

  const handleEdit = (record: TrainingSpecialist) => {
    setEditingRecord(record)
    form.setFieldsValue({
      factory: 'old',
      department: record.department,
      employee_name: record.employee_name,
      employee_number: record.employee_number,
    })
    setModalOpen(true)
  }

  const handleDelete = async (id: string) => {
    try {
      await deleteTrainingSpecialistAction(id)
      message.success('已删除')
      queryClient.invalidateQueries({ queryKey: ['hr-training-specialists'] })
    } catch (err: unknown) {
      message.error(formatError(err, '删除失败'))
    }
  }

  const handleSave = async () => {
    const values = await form.validateFields()
    setSaving(true)
    try {
      await upsertTrainingSpecialistAction({
        factory,
        department: values.department,
        employee_name: values.employee_name,
        employee_number: values.employee_number,
      })
      message.success(editingRecord ? '已更新' : '已添加')
      setModalOpen(false)
      queryClient.invalidateQueries({ queryKey: ['hr-training-specialists'] })
    } catch (err: unknown) {
      message.error(formatError(err, '保存失败'))
    } finally {
      setSaving(false)
    }
  }

  const handleTeamAdd = () => {
    setEditingTeam(null)
    teamForm.resetFields()
    teamForm.setFieldsValue({ factory: 'old', employee_names: [], employee_numbers: [] })
    setTeamModalOpen(true)
  }

  const handleTeamEdit = (record: TrainingTeam) => {
    setEditingTeam(record)
    teamForm.setFieldsValue({
      factory: 'old',
      name: record.name,
      specialist_employee_number: record.specialist_employee_number,
      specialist_name: record.specialist_name,
      department: record.department,
      employee_names: record.employee_names || [],
      employee_numbers: record.employee_numbers || [],
    })
    setTeamModalOpen(true)
  }

  const handleTeamSpecialistSelect = (employee: RemoteEmployeeOption | null) => {
    if (!employee) return
    teamForm.setFieldsValue({
      specialist_name: employee.name,
      department: employee.department || teamForm.getFieldValue('department'),
    })
  }

  const handleTeamEmployeesSelect = (employees: RemoteEmployeeOption[]) => {
    teamForm.setFieldsValue({
      employee_names: employees.map((e) => e.name),
      employee_numbers: employees.map((e) => e.employee_number).filter(Boolean),
    })
  }

  const handleTeamDelete = async (id: string) => {
    try {
      await deleteTrainingTeamAction(id)
      message.success('已删除')
      queryClient.invalidateQueries({ queryKey: ['hr-training-teams'] })
    } catch (err: unknown) {
      message.error(formatError(err, '删除失败'))
    }
  }

  const handleTeamSave = async () => {
    const values = await teamForm.validateFields()
    setTeamSaving(true)
    try {
      const payload: TrainingTeamCreateInput | TrainingTeamUpdateInput = {
        factory: teamFactory,
        name: values.name,
        department: values.department,
        specialist_employee_number: values.specialist_employee_number,
        specialist_name: values.specialist_name,
        employee_names: values.employee_names || [],
        employee_numbers: values.employee_numbers || [],
      }
      if (editingTeam) {
        await updateTrainingTeamAction(editingTeam.id, payload as TrainingTeamUpdateInput)
        message.success('已更新')
      } else {
        await createTrainingTeamAction(payload as TrainingTeamCreateInput)
        message.success('已添加')
      }
      setTeamModalOpen(false)
      queryClient.invalidateQueries({ queryKey: ['hr-training-teams'] })
    } catch (err: unknown) {
      message.error(formatError(err, '保存失败'))
    } finally {
      setTeamSaving(false)
    }
  }

  const specialistColumns = [
    { title: '部门', dataIndex: 'department', key: 'department', width: 150 },
    { title: '姓名', dataIndex: 'employee_name', key: 'employee_name', width: 120 },
    { title: '工号', dataIndex: 'employee_number', key: 'employee_number', width: 120 },
    { title: '飞书 Open ID', dataIndex: 'feishu_open_id', key: 'feishu_open_id', ellipsis: true, render: (v: string) => v || <span className="text-gray-400">未同步</span> },
    {
      title: '操作', key: 'action', width: 150,
      render: (_: unknown, record: TrainingSpecialist) => (
        <Space size="small">
          <Button size="small" icon={<EditOutlined />} onClick={() => handleEdit(record)}>编辑</Button>
          <Popconfirm title="确认删除？" onConfirm={() => handleDelete(record.id!)}>
            <Button size="small" danger icon={<DeleteOutlined />}>删除</Button>
          </Popconfirm>
        </Space>
      ),
    },
  ]

  const teamColumns = [
    { title: '班组名称', dataIndex: 'name', key: 'name', width: 150 },
    { title: '培训专员', dataIndex: 'specialist_name', key: 'specialist_name', width: 120 },
    { title: '所属部门', dataIndex: 'department', key: 'department', width: 150 },
    { title: '受训人员', dataIndex: 'employee_names', key: 'employee_names', ellipsis: true, render: (names: string[]) => (names || []).join('、') },
    {
      title: '操作', key: 'action', width: 150,
      render: (_: unknown, record: TrainingTeam) => (
        <Space size="small">
          <Button size="small" icon={<EditOutlined />} onClick={() => handleTeamEdit(record)}>编辑</Button>
          <Popconfirm title="确认删除？" onConfirm={() => handleTeamDelete(record.id!)}>
            <Button size="small" danger icon={<DeleteOutlined />}>删除</Button>
          </Popconfirm>
        </Space>
      ),
    },
  ]

  const syncRunning = syncJob.phase === 'running'

  const tabItems = [
    {
      key: 'specialists',
      label: '培训专员列表',
      children: (
        <>
          <div className="flex justify-between items-center mb-4">
            <h2 className="text-lg font-semibold">培训专员列表</h2>
            <Space>
              <Button icon={<SyncOutlined />} onClick={handleSyncOpenIds} loading={syncRunning}>同步飞书 Open ID</Button>
              <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>新增培训专员</Button>
            </Space>
          </div>
          <Table rowKey="id" columns={specialistColumns} dataSource={data} loading={loading} pagination={false} />

          <Modal title={editingRecord ? '编辑培训专员' : '新增培训专员'} open={modalOpen} onCancel={() => setModalOpen(false)} onOk={handleSave} confirmLoading={saving} destroyOnHidden>
            <Form form={form} layout="vertical" className="mt-4" initialValues={{ factory: 'old' }}>
              <Form.Item label="部门" name="department" rules={[{ required: true, message: '请选择部门' }]}>
                <Select showSearch placeholder="选择部门" options={departments} />
              </Form.Item>
              <Form.Item label="培训专员" name="employee_name" rules={[{ required: true, message: '请选择人员' }]}>
                <RemoteEmployeeSelect
                  source="employees"
                  valueKey="employee_number"
                  department={specialistDepartment}
                  placeholder="搜索姓名或工号选择人员"
                  onSelect={(employee) => {
                    if (!employee) return
                    form.setFieldsValue({
                      employee_name: employee.name,
                      employee_number: employee.employee_number,
                      department: employee.department || form.getFieldValue('department'),
                    })
                  }}
                />
              </Form.Item>
              <Form.Item name="employee_number" hidden><Input /></Form.Item>
            </Form>
          </Modal>
        </>
      ),
    },
    {
      key: 'teams',
      label: '自定义受训班组',
      children: (
        <>
          <div className="flex justify-between items-center mb-4">
            <h2 className="text-lg font-semibold">受训班组列表</h2>
            <Space>
              <Button type="primary" icon={<PlusOutlined />} onClick={handleTeamAdd}>新增班组</Button>
            </Space>
          </div>
          <Table rowKey="id" columns={teamColumns} dataSource={teams} loading={teamsLoading} pagination={false} />

          <Modal title={editingTeam ? '编辑受训班组' : '新增受训班组'} open={teamModalOpen} onCancel={() => setTeamModalOpen(false)} onOk={handleTeamSave} confirmLoading={teamSaving} destroyOnHidden width={600}>
            <Form form={teamForm} layout="vertical" className="mt-4" initialValues={{ factory: 'old', employee_names: [], employee_numbers: [] }}>
              <Form.Item label="班组名称" name="name" rules={[{ required: true, message: '请输入班组名称' }]}>
                <Input placeholder="如：提取车间班组A" />
              </Form.Item>
              <Form.Item label="培训专员" name="specialist_employee_number" rules={[{ required: true, message: '请选择培训专员' }]}>
                <RemoteEmployeeSelect
                  source="employees"
                  valueKey="employee_number"
                  placeholder="搜索姓名或工号选择培训专员"
                  onSelect={handleTeamSpecialistSelect}
                />
              </Form.Item>
              <Form.Item name="specialist_name" hidden><Input /></Form.Item>
              <Form.Item label="所属部门" name="department" rules={[{ required: true, message: '请先选择培训专员' }]}>
                <Select showSearch placeholder="选择培训专员后自动填入" options={departments} disabled />
              </Form.Item>
              <Form.Item
                label="受训人员"
                name="employee_names"
                rules={[{ required: true, message: '请选择受训人员', type: 'array', min: 1 }]}
              >
                <RemoteEmployeeSelect
                  mode="multiple"
                  source="employees"
                  valueKey="employee_number"
                  department={teamDepartment}
                  placeholder="搜索姓名或工号选择受训人员（可多选）"
                  onSelectionChange={handleTeamEmployeesSelect}
                />
              </Form.Item>
              <Form.Item name="employee_numbers" hidden><Input /></Form.Item>
            </Form>
          </Modal>
        </>
      ),
    },
  ]

  return (
    <Card>
      <Tabs items={tabItems} defaultActiveKey="specialists" onChange={(key) => {
        if (key === 'teams') loadTeams()
        if (key === 'specialists') loadData()
      }} />
    </Card>
  )
}
