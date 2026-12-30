'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import { useState } from 'react'
import dayjs, { type Dayjs } from 'dayjs'
import {
  Card,
  Table,
  Tag,
  Button,
  Input,
  Select,
  Space,
  Modal,
  Form,
  DatePicker,
} from 'antd'
import { PlusOutlined, SearchOutlined, DownloadOutlined } from '@ant-design/icons'
import Link from 'next/link'
import {
  RdProject,
  RdProjectStage,
  RdProjectStatus,
  STAGE_LABELS, STAGE_ORDER, STAGE_OPTIONS, STATUS_LABELS, STATUS_OPTIONS,
} from '@/types/research/rd-project'
import { fetchRdProjects } from '@/lib/api/client/research/rd-project'
import { createRdProject, updateRdProject, deleteRdProject } from '@/actions/research/rd-project'
import { PermissionGate } from '@/components/auth/PermissionGate'
import { PERM } from '@/lib/permissions/codes'
import { useUrlFilterState } from '@/hooks/useUrlFilterState'

interface Props {
  initialProjects: RdProject[]
  initialTotal: number
}

/** 表单状态（UI 类型，非 API 契约）：分子量由数字输入框给出字符串，日期为 Dayjs 对象 */
interface ProjectFormValues {
  name: string
  api_name: string
  cas_number?: string | null
  molecular_formula?: string | null
  molecular_weight?: string | number | null
  indication?: string | null
  project_type?: string | null
  status?: RdProjectStatus
  priority?: string
  start_date?: Dayjs | null
  target_filing_date?: Dayjs | null
  current_stage?: RdProjectStage | null
  notes?: string | null
}

/**
 * 生成表单初始值。
 * 弹窗使用 destroyOnHidden（关闭时卸载内容）以避免 SSR 时 Modal 预渲染导致
 * hydration mismatch；因此回填必须通过 initialValues 在表单挂载时一次性完成，
 * 不能依赖 setFieldsValue（弹窗关闭时表单实例已卸载，调用不生效）。
 *
 * 注意：默认值也统一放在这里。Form.Item 上的 initialValue 会覆盖 Form 级
 * initialValues（AntD 会告警 "Form already set 'initialValues' with path ..."），
 * 两者不可混用。
 */
/**
 * 把后端返回的阶段字符串收窄为 RdProjectStage。
 * 后端 current_stage 契约是 str | None（可写入任意字符串），
 * 而前端下拉只接受已知的 6 个阶段，未知值一律回退到 undefined（表单不预选）。
 */
function toRdProjectStage(value: string | null | undefined): RdProjectStage | undefined {
  return value && (STAGE_ORDER as string[]).includes(value) ? (value as RdProjectStage) : undefined
}

/**
 * 生成表单初始值。
 * 弹窗使用 destroyOnHidden（关闭时卸载内容）以避免 SSR 时 Modal 预渲染导致
 * hydration mismatch；因此回填必须通过 initialValues 在表单挂载时一次性完成，
 * 不能依赖 setFieldsValue（弹窗关闭时表单实例已卸载，调用不生效）。
 *
 */
function buildFormInitialValues(project: RdProject | null): Partial<ProjectFormValues> {
  if (!project) {
    return {
      status: 'initiation',
      priority: 'normal',
      current_stage: 'initiation',
    }
  }
  return {
    name: project.name,
    api_name: project.api_name,
    cas_number: project.cas_number ?? undefined,
    molecular_formula: project.molecular_formula ?? undefined,
    molecular_weight: project.molecular_weight ?? undefined,
    indication: project.indication ?? undefined,
    project_type: project.project_type ?? undefined,
    status: project.status,
    priority: project.priority,
    current_stage: toRdProjectStage(project.current_stage),
    start_date: project.start_date ? dayjs(project.start_date) : undefined,
    target_filing_date: project.target_filing_date ? dayjs(project.target_filing_date) : undefined,
    notes: project.notes ?? undefined,
  }
}

const stageColorMap: Record<string, { color: string; bg: string }> = {
  initiation: { color: '#1677ff', bg: '#e6f4ff' },
  route_dev: { color: '#7b3ff2', bg: '#e6e0f5' },
  optimization: { color: '#fa8c16', bg: '#fff7e6' },
  pilot: { color: '#13c2c2', bg: '#e6fffb' },
  validation: { color: '#52c41a', bg: '#e6f7e6' },
  filing: { color: '#eb2f96', bg: '#fff0f6' },
}

const statusColorMap: Record<string, { color: string; bg: string }> = {
  initiation: { color: '#1677ff', bg: '#e6f4ff' },
  active: { color: '#52c41a', bg: '#e6f7e6' },
  completed: { color: '#787671', bg: '#f0eeec' },
  on_hold: { color: '#fa8c16', bg: '#fff7e6' },
  terminated: { color: '#e03131', bg: '#fff1f0' },
}

export function ProjectListPage({ initialProjects, initialTotal }: Props) {
  const { modal, message } = useAppError()
  const [projects, setProjects] = useState<RdProject[]>(initialProjects)
  const [total, setTotal] = useState(initialTotal)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [loading, setLoading] = useState(false)
  // 筛选条件回链 URL（规范：frontend/DESIGN.md §8.1）：概览页「进行中」「已完成」卡片
  // 以 ?status= 直达本列表，URL 是筛选状态的唯一来源，地址栏与筛选条不会漂移。
  const [filters, setFilters] = useUrlFilterState({
    defaults: { stage: '', status: '', keyword: '' },
  })
  const [formModalOpen, setFormModalOpen] = useState(false)
  const [editingProject, setEditingProject] = useState<RdProject | null>(null)
  const [projectForm] = Form.useForm<ProjectFormValues>()

  const loadData = async (p = page, ps = pageSize, f = filters) => {
    setLoading(true)
    try {
      const result = await fetchRdProjects({ page: p, page_size: ps, ...f })
      setProjects(result.items)
      setTotal(result.total)
    } catch (e: unknown) {
      message.error(formatError(e, '加载失败'))
    } finally {
      setLoading(false)
    }
  }

  const openCreateModal = () => {
    setEditingProject(null)
    setFormModalOpen(true)
  }

  const openEditModal = (project: RdProject) => {
    setEditingProject(project)
    setFormModalOpen(true)
  }

  const closeFormModal = () => {
    setFormModalOpen(false)
    setEditingProject(null)
  }

  const handleSubmit = async () => {
    const values = await projectForm.validateFields()
    const weight = values.molecular_weight
    const payload = {
      name: values.name,
      api_name: values.api_name,
      cas_number: values.cas_number ?? null,
      molecular_formula: values.molecular_formula ?? null,
      molecular_weight: weight === undefined || weight === null || weight === '' ? null : Number(weight),
      indication: values.indication ?? null,
      project_type: values.project_type ?? null,
      status: values.status ?? 'initiation',
      priority: values.priority ?? 'normal',
      current_stage: values.current_stage ?? null,
      start_date: values.start_date ? values.start_date.format('YYYY-MM-DD') : null,
      target_filing_date: values.target_filing_date ? values.target_filing_date.format('YYYY-MM-DD') : null,
      notes: values.notes ?? null,
    }
    try {
      if (editingProject) {
        await updateRdProject(editingProject.id, payload)
        message.success('更新成功')
      } else {
        await createRdProject(payload)
        message.success('创建成功')
      }
      closeFormModal()
      loadData()
    } catch (e: unknown) {
      message.error(formatError(e, editingProject ? '更新失败' : '创建失败'))
    }
  }

  const handleDelete = (project: RdProject) => {
    modal.confirm({
      title: '警告',
      content: `您即将删除项目 "${project.name}"，这是一个高危操作，删除后数据将无法恢复。是否继续？`,
      okText: '继续',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: () => {
        modal.confirm({
          title: '最终确认',
          content: (
            <div>
              <p>请输入项目名称 <strong>&quot;{project.name}&quot;</strong> 以确认删除：</p>
              <input
                id="delete-confirm-input"
                type="text"
                placeholder="请输入项目名称"
                style={{
                  width: '100%',
                  padding: '8px',
                  marginTop: '8px',
                  border: '1px solid #d9d9d9',
                  borderRadius: '4px',
                }}
              />
            </div>
          ),
          okText: '确认删除',
          cancelText: '取消',
          okButtonProps: { danger: true },
          onOk: async () => {
            const input = document.getElementById('delete-confirm-input') as HTMLInputElement
            if (input?.value !== project.name) {
              message.error('项目名称不匹配，删除已取消')
              return Promise.reject()
            }
            try {
              await deleteRdProject(project.id)
              message.success('删除成功')
              loadData()
            } catch (e: unknown) {
              message.error(formatError(e, '删除失败'))
            }
          },
        })
      },
    })
  }
















  const handleExport = () => {
    window.open('/api/v1/research/export/projects', '_blank')
  }


  const columns = [
    {
      title: '品种名称',
      dataIndex: 'name',
      key: 'name',
      render: (v: string, record: RdProject) => (
        <Link href={`/research/projects/${record.id}`} style={{ fontWeight: 500 }}>{v}</Link>
      ),
    },
    { title: 'API全称', dataIndex: 'api_name', key: 'api_name', render: (v: string) => v || '-' },
    { title: 'CAS号', dataIndex: 'cas_number', key: 'cas_number', render: (v: string) => v || '-' },
    {
      title: '当前阶段',
      dataIndex: 'current_stage',
      key: 'current_stage',
      render: (v: string) => {
        const cfg = stageColorMap[v] || { color: '#787671', bg: '#f0eeec' }
        return <Tag style={{ color: cfg.color, background: cfg.bg, border: 'none', fontWeight: 500 }}>{STAGE_LABELS[v as keyof typeof STAGE_LABELS] || v}</Tag>
      },
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      render: (v: string) => {
        const cfg = statusColorMap[v] || { color: '#787671', bg: '#f0eeec' }
        return <Tag style={{ color: cfg.color, background: cfg.bg, border: 'none' }}>{STATUS_LABELS[v as keyof typeof STATUS_LABELS] || v}</Tag>
      },
    },
    {
      title: '优先级',
      dataIndex: 'priority',
      key: 'priority',
      render: (v: string) => <Tag color={v === 'high' ? 'red' : v === 'urgent' ? 'magenta' : v === 'low' ? 'default' : 'blue'}>{v}</Tag>,
    },
    { title: '总体进度', dataIndex: 'overall_progress', key: 'overall_progress', render: (v: number) => v != null ? `${v}%` : '-' },
    { title: '开始日期', dataIndex: 'start_date', key: 'start_date', render: (v: string) => v || '-' },
    { title: '目标申报日期', dataIndex: 'target_filing_date', key: 'target_filing_date', render: (v: string) => v || '-' },
    {
      title: '操作',
      key: 'action',
      render: (_: unknown, record: RdProject) => (
        <Space>
          <Link href={`/research/projects/${record.id}`}>详情</Link>
          <PermissionGate code={PERM.researchProjectUpdate}>
            <a onClick={() => openEditModal(record)}>编辑</a>
          </PermissionGate>
          <PermissionGate code={PERM.researchProjectDelete}>
            <a onClick={() => handleDelete(record)} style={{ color: '#e03131' }}>删除</a>
          </PermissionGate>
        </Space>
      ),
    },
  ]

  return (
    <div>
      <div style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h1 style={{ fontSize: 22, fontWeight: 600, margin: 0 }}>研发项目</h1>
        <Space>
          <PermissionGate code={PERM.researchProjectExport}>
            <Button icon={<DownloadOutlined />} onClick={handleExport}>导出</Button>
          </PermissionGate>
          <PermissionGate code={PERM.researchProjectCreate}>
            <Button type="primary" icon={<PlusOutlined />} onClick={openCreateModal}>新建项目</Button>
          </PermissionGate>
        </Space>
      </div>

      <Card>
        <div style={{ marginBottom: 16, display: 'flex', gap: 12 }}>
          <Select placeholder="阶段" allowClear style={{ width: 140 }} value={filters.stage || undefined}
            onChange={(v) => { setFilters({ ...filters, stage: v || '' }); setPage(1); loadData(1, pageSize, { ...filters, stage: v || '' }) }}
            options={STAGE_OPTIONS}
          />
          <Select placeholder="状态" allowClear style={{ width: 120 }} value={filters.status || undefined}
            onChange={(v) => { setFilters({ ...filters, status: v || '' }); setPage(1); loadData(1, pageSize, { ...filters, status: v || '' }) }}
            options={STATUS_OPTIONS}
          />
          <Input placeholder="搜索名称/CAS号" allowClear style={{ width: 200 }} value={filters.keyword}
            onChange={(e) => setFilters({ ...filters, keyword: e.target.value })}
            onPressEnter={() => { setPage(1); loadData(1, pageSize, { ...filters }) }}
            suffix={<SearchOutlined />}
          />
        </div>

        <Table
          dataSource={projects}
          columns={columns}
          rowKey="id"
          loading={loading}
          size="small"
          pagination={{
            current: page,
            pageSize: pageSize,
            total: total,
            showSizeChanger: true,
            showQuickJumper: true,
            showTotal: (t) => `共 ${t} 条`,
            onChange: (p, ps) => { setPage(p); setPageSize(ps); loadData(p, ps) },
          }}
        />
      </Card>

      <Modal
        title={editingProject ? '编辑研发项目' : '新建研发项目'}
        open={formModalOpen}
        onOk={handleSubmit}
        onCancel={closeFormModal}
        destroyOnHidden
        width={600}
      >
        <Form
          key={editingProject?.id ?? 'create'}
          form={projectForm}
          layout="vertical"
          initialValues={buildFormInitialValues(editingProject)}
        >
          <Form.Item name="name" label="品种名称" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="api_name" label="API全称" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="cas_number" label="CAS号">
            <Input />
          </Form.Item>
          <Form.Item name="molecular_formula" label="分子式">
            <Input />
          </Form.Item>
          <Form.Item name="molecular_weight" label="分子量">
            <Input type="number" />
          </Form.Item>
          <Form.Item name="indication" label="适应症">
            <Input.TextArea rows={2} />
          </Form.Item>
          <Form.Item name="project_type" label="项目类型">
            <Select options={[{ value: 'generic', label: '仿制药' }, { value: 'improved', label: '改良型' }]} />
          </Form.Item>
          <Form.Item name="status" label="项目状态">
            <Select options={STATUS_OPTIONS} />
          </Form.Item>
          <Form.Item name="priority" label="优先级">
            <Select options={[{ value: 'low', label: '低' }, { value: 'normal', label: '普通' }, { value: 'high', label: '高' }, { value: 'urgent', label: '紧急' }]} />
          </Form.Item>
          <Form.Item name="start_date" label="开始日期">
            <DatePicker style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="target_filing_date" label="目标申报日期">
            <DatePicker style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="current_stage" label="当前阶段">
            <Select options={STAGE_OPTIONS} />
          </Form.Item>
          <Form.Item name="notes" label="备注">
            <Input.TextArea rows={2} />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}
