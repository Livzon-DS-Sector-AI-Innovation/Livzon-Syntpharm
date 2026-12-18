'use client'

import { useEffect, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  App,
  Button,
  Card,
  Col,
  Descriptions,
  Dropdown,
  Empty,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Row,
  Select,
  Space,
  Table,
  Tag,
  Tooltip,
  Typography,
} from 'antd'
import type { ColumnsType } from 'antd/es/table'
import {
  DeleteOutlined,
  DownOutlined,
  EditOutlined,
  FileWordOutlined,
  HistoryOutlined,
  PlayCircleOutlined,
  PlusOutlined,
  ReloadOutlined,
} from '@ant-design/icons'

import { BatchAssessModal } from './BatchAssessModal'
import { ReportHistoryDrawer } from './ReportHistoryDrawer'
import {
  createReactionAction,
  deleteReactionAction,
  exportProjectReportAction,
  updateProjectInfoAction,
} from '@/actions/research/safety-assessment'
import {
  SA_GRADE_LABELS,
  SA_GRADE_TAG_COLORS,
  SA_PRIORITY_LABELS,
  SA_PROJECT_STATUS_LABELS,
  SA_REACTION_STATUS_LABELS,
  SA_REACTION_STATUS_TAG_COLORS,
  SA_STAGE_LABELS,
  SA_STAGE_LEGACY_LABELS,
  normalizeGrade,
  normalizeReactionStatus,
  type SaProjectInfo,
  type SaReactionInput,
  type SaReactionRead,
} from '@/types/research/safety-assessment'

import { formatDateTime } from './format'

interface ProjectReactionsPanelProps {
  project: SaProjectInfo
  reactions: SaReactionRead[]
  canCreate: boolean
  canDelete: boolean
}

interface ReactionFormValues {
  step_no: number
  step_name: string
  process_description?: string
}

/**
 * 项目详情：项目信息 + 反应步骤列表。
 *
 * 对应原系统 `ProjectDetail.vue`。与原系统的差异：本期不做文件上传
 * （工艺描述先用文本录入），文件解析在「文件」页签完成。
 */
export function ProjectReactionsPanel({ project, reactions, canCreate, canDelete }: ProjectReactionsPanelProps) {
  const [exporting, setExporting] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [batchOpen, setBatchOpen] = useState(false)

  /** 导出项目报告：后端生成 docx，浏览器经附件代理下载 */
  async function handleExportProject(layout: 'template' | 'summary' = 'template') {
    setExporting(true)
    try {
      const result = await exportProjectReportAction(project.id, layout)
      if (!result.ok) {
        message.error(result.message)
        return
      }
      const query = new URLSearchParams({ object_key: result.objectKey, file_name: result.fileName })
      window.open(`/files/safety-assessment?${query.toString()}`, '_blank', 'noopener,noreferrer')
    } finally {
      setExporting(false)
    }
  }

  const { message } = App.useApp()
  const router = useRouter()
  const [rows, setRows] = useState<SaReactionRead[]>(reactions)
  const [open, setOpen] = useState(false)
  const [pending, startTransition] = useTransition()
  const [form] = Form.useForm<ReactionFormValues>()
  const [pendingValues, setPendingValues] = useState<Partial<ReactionFormValues> | null>(null)
  const [projectOpen, setProjectOpen] = useState(false)
  const [projectForm] = Form.useForm()
  const [pendingProject, setPendingProject] = useState<Record<string, unknown> | null>(null)
  const [savingProject, setSavingProject] = useState(false)

  const nextStepNo = rows.length === 0 ? 1 : Math.max(...rows.map((row) => row.step_no)) + 1

  useEffect(() => {
    if (open && pendingValues) {
      form.setFieldsValue(pendingValues)
      setPendingValues(null)
    }
  }, [open, pendingValues, form])

  useEffect(() => {
    if (projectOpen && pendingProject) {
      projectForm.setFieldsValue(pendingProject)
      setPendingProject(null)
    }
  }, [projectOpen, pendingProject, projectForm])

  /** 打开项目信息编辑：品种/CAS/阶段这些平时没处改，直接在评估页补 */
  function openEditProject() {
    setPendingProject({
      api_name: project.api_name ?? '',
      cas_number: project.cas_number ?? '',
      molecular_formula: project.molecular_formula ?? '',
      molecular_weight: project.molecular_weight ?? undefined,
      current_stage:
        project.current_stage === 'process_dev'
          ? 'optimization'
          : project.current_stage === 'closed'
            ? 'filing'
            : (project.current_stage ?? undefined),
      priority: project.priority ?? 'normal',
      start_date: project.start_date ?? '',
      notes: project.notes ?? '',
    })
    setProjectOpen(true)
  }

  async function submitProject() {
    const values = await projectForm.validateFields()
    setSavingProject(true)
    try {
      const result = await updateProjectInfoAction(project.id, {
        ...values,
        molecular_weight: values.molecular_weight ?? null,
        start_date: values.start_date ? values.start_date : null,
      })
      if (!result.ok) {
        message.error(result.message)
        return
      }
      message.success(result.message ?? '已更新')
      setProjectOpen(false)
      router.refresh()
    } finally {
      setSavingProject(false)
    }
  }

  function openCreateDialog() {
    // 先暂存，等弹窗挂载后再填值（否则 antd 报 useForm 未连接；用 forceRender 又会造成 SSR portal 不匹配）
    setPendingValues({ step_no: nextStepNo, step_name: '', process_description: '' })
    setOpen(true)
  }

  function handleCreate(values: ReactionFormValues) {
    const input: SaReactionInput = {
      step_no: values.step_no,
      step_name: values.step_name.trim(),
      process_description: values.process_description?.trim() || null,
    }
    startTransition(async () => {
      const result = await createReactionAction(project.id, input)
      if (!result.ok) {
        message.error(result.message)
        return
      }
      setRows((prev) => [...prev, result.data].sort((a, b) => a.step_no - b.step_no))
      message.success('反应已创建')
      setOpen(false)
      form.resetFields()
    })
  }

  function handleDelete(reactionId: string) {
    startTransition(async () => {
      const result = await deleteReactionAction(reactionId)
      if (!result.ok) {
        message.error(result.message)
        return
      }
      setRows((prev) => prev.filter((row) => row.id !== reactionId))
      message.success(result.message ?? '反应已删除')
    })
  }

  const columns: ColumnsType<SaReactionRead> = [
    {
      title: '步骤',
      dataIndex: 'step_no',
      width: 80,
      render: (value: number) => `第 ${value} 步`,
    },
    {
      title: '步骤名称',
      dataIndex: 'step_name',
      ellipsis: true,
      render: (value: string) => value || '未命名反应',
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 110,
      render: (value: string) => {
        const status = normalizeReactionStatus(value)
        return <Tag color={SA_REACTION_STATUS_TAG_COLORS[status]}>{SA_REACTION_STATUS_LABELS[status]}</Tag>
      },
    },
    {
      title: '当前风险',
      dataIndex: 'latest_grade',
      width: 120,
      render: (value: string | null, row) => {
        // 「免于量热测试」的步骤：等级为空是有意不评，不能显示成「未评估」
        if (row.thermal_waived && normalizeGrade(value) === 'unknown') {
          return (
            <Tooltip
              title={
                row.thermal_waive_reason
                  ? `免于量热测试：${row.thermal_waive_reason}`
                  : '免于量热测试（已说明理由）'
              }
            >
              <Tag color="cyan">免评估</Tag>
            </Tooltip>
          )
        }
        const grade = normalizeGrade(value)
        return <Tag color={SA_GRADE_TAG_COLORS[grade]}>{SA_GRADE_LABELS[grade]}</Tag>
      },
    },
    {
      title: '最近评估',
      dataIndex: 'assessed_at',
      width: 160,
      render: (value: string | null) => <span style={{ fontSize: 12, color: '#86909C' }}>{formatDateTime(value)}</span>,
    },
    {
      title: '操作',
      key: 'actions',
      width: 150,
      render: (_, row) => (
        <Space size={4}>
          <Link href={`/research/safety-assessment/reactions/${row.id}`}>
            <Button size="small" type="primary">
              打开
            </Button>
          </Link>
          {canDelete && (
            <Popconfirm
              title="确定删除该反应？"
              description="删除后该反应的物料与评估记录不再展示。"
              okText="删除"
              cancelText="取消"
              okButtonProps={{ danger: true }}
              onConfirm={() => handleDelete(row.id)}
            >
              <Button size="small" danger icon={<DeleteOutlined />} />
            </Popconfirm>
          )}
        </Space>
      ),
    },
  ]

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap' }}>
        <div>
          <Typography.Title level={4} style={{ margin: 0 }}>
            {project.name}
          </Typography.Title>
          <div style={{ color: '#86909C', fontSize: 12, marginTop: 4 }}>
            {project.api_name || '未登记品种'}
            {project.cas_number ? ` · CAS ${project.cas_number}` : ''}
            {` · ${SA_STAGE_LABELS[project.current_stage ?? ''] ?? project.current_stage ?? '阶段未知'}`}
          </div>
        </div>
        <Space>
          <Link href="/research/safety-assessment">
            <Button icon={<ReloadOutlined />}>返回总览</Button>
          </Link>
          {canCreate ? (
            <Button icon={<PlayCircleOutlined />} onClick={() => setBatchOpen(true)}>
              批量评估
            </Button>
          ) : null}
          <Space.Compact>
            <Button
              icon={<FileWordOutlined />}
              loading={exporting}
              onClick={() => void handleExportProject('template')}
            >
              导出项目报告
            </Button>
            <Dropdown
              trigger={['click']}
              menu={{
                items: [
                  { key: 'template', label: '按公司母本合并（推荐）' },
                  { key: 'summary', label: '汇总表（旧版式）' },
                ],
                onClick: ({ key }) => void handleExportProject(key as 'template' | 'summary'),
              }}
            >
              <Button icon={<DownOutlined />} loading={exporting} aria-label="选择报告版式" />
            </Dropdown>
          </Space.Compact>
          <Button icon={<HistoryOutlined />} onClick={() => setHistoryOpen(true)}>
            历史报告
          </Button>
          {canCreate && (
            <Button type="primary" icon={<PlusOutlined />} onClick={openCreateDialog}>
              添加反应
            </Button>
          )}
        </Space>
      </div>

      <Card
        style={{ marginTop: 16 }}
        styles={{ body: { padding: 16 } }}
        title="项目信息"
        extra={
          canCreate ? (
            <Button size="small" icon={<EditOutlined />} onClick={openEditProject}>
              编辑
            </Button>
          ) : null
        }
      >
        <Descriptions size="small" column={{ xs: 1, sm: 2, md: 3 }} items={[
          { key: 'api', label: '品种名', children: project.api_name || '未登记' },
          { key: 'cas', label: 'CAS 号', children: project.cas_number || '未登记' },
          { key: 'formula', label: '分子式', children: project.molecular_formula || '未登记' },
          {
            key: 'mw',
            label: '分子量',
            children: project.molecular_weight == null ? '未登记' : project.molecular_weight.toFixed(2),
          },
          {
            key: 'stage',
            label: '当前阶段',
            children:
              SA_STAGE_LABELS[project.current_stage ?? ''] ??
              SA_STAGE_LEGACY_LABELS[project.current_stage ?? ''] ??
              project.current_stage ??
              '未知',
          },
          {
            key: 'status',
            label: '状态',
            children: SA_PROJECT_STATUS_LABELS[project.status ?? ''] ?? project.status ?? '未知',
          },
          {
            key: 'priority',
            label: '优先级',
            children: SA_PRIORITY_LABELS[project.priority ?? ''] ?? project.priority ?? '未设置',
          },
          { key: 'start', label: '开始日期', children: project.start_date || '未填写' },
          { key: 'notes', label: '备注', children: project.notes || '暂无' },
        ]} />
      </Card>

      <Card style={{ marginTop: 16 }} styles={{ body: { padding: 0 } }}>
        {rows.length === 0 ? (
          <Empty
            style={{ padding: 48 }}
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="该项目还没有反应步骤，点右上角「添加反应」开始"
          />
        ) : (
          <Table<SaReactionRead>
            rowKey="id"
            size="middle"
            columns={columns}
            dataSource={rows}
            pagination={false}
            loading={pending}
          />
        )}
      </Card>

      <Modal
        title="编辑项目信息"
        open={projectOpen}
        onCancel={() => setProjectOpen(false)}
        onOk={() => void submitProject()}
        okText="保存"
        cancelText="取消"
        confirmLoading={savingProject}
        destroyOnHidden
        width={640}
      >
        <Form form={projectForm} layout="vertical">
          <Row gutter={12}>
            <Col span={14}>
              <Form.Item name="api_name" label="品种名">
                <Input placeholder="例如：米诺地尔" maxLength={200} />
              </Form.Item>
            </Col>
            <Col span={10}>
              <Form.Item name="cas_number" label="CAS 号">
                <Input placeholder="例如：38304-91-5" maxLength={50} />
              </Form.Item>
            </Col>
          </Row>
          {/* 四列用栅格排：Space 不换行，宽度一加总就会把右侧下拉顶出弹窗 */}
          <Row gutter={12}>
            <Col span={6}>
              <Form.Item name="molecular_formula" label="分子式" style={{ marginBottom: 12 }}>
                <Input placeholder="例如：C9H15N5O" maxLength={200} />
              </Form.Item>
            </Col>
            <Col span={4}>
              <Form.Item name="molecular_weight" label="分子量" style={{ marginBottom: 12 }}>
                <InputNumber min={0} step={0.01} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col span={7}>
              <Form.Item name="current_stage" label="当前阶段" style={{ marginBottom: 12 }}>
                <Select
                  allowClear
                  style={{ width: '100%' }}
                  options={Object.entries(SA_STAGE_LABELS).map(([value, label]) => ({ value, label }))}
                />
              </Form.Item>
            </Col>
            <Col span={7}>
              <Form.Item name="priority" label="优先级" style={{ marginBottom: 12 }}>
                <Select
                  style={{ width: '100%' }}
                  options={Object.entries(SA_PRIORITY_LABELS).map(([value, label]) => ({ value, label }))}
                />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item
            name="start_date"
            label="开始日期"
            extra="格式 YYYY-MM-DD，留空表示未填写"
            style={{ width: 220 }}
          >
            <Input placeholder="2026-01-01" maxLength={10} />
          </Form.Item>
          <Form.Item name="notes" label="备注">
            <Input.TextArea rows={2} maxLength={500} placeholder="项目背景、委托方等（可选）" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="添加反应"
        open={open}
        onCancel={() => setOpen(false)}
        onOk={() => form.submit()}
        okText="创建"
        cancelText="取消"
        confirmLoading={pending}
        destroyOnHidden
      >
        <Form form={form} layout="vertical" onFinish={handleCreate} initialValues={{ step_no: nextStepNo }}>
          <Form.Item
            name="step_no"
            label="步骤号"
            rules={[{ required: true, message: '请输入步骤号' }]}
            extra="同一项目内步骤号不能重复"
          >
            <InputNumber min={1} style={{ width: 160 }} />
          </Form.Item>
          <Form.Item
            name="step_name"
            label="步骤名称"
            rules={[{ required: true, message: '请输入步骤名称' }, { max: 200, message: '最多 200 个字符' }]}
          >
            <Input placeholder="例如：缩合反应" />
          </Form.Item>
          <Form.Item name="process_description" label="工艺描述" extra="可先粘贴文字，也可在工作台「文件」页签上传 .docx 自动抽取">
            <Input.TextArea rows={4} placeholder="粘贴该步骤的工艺描述" />
          </Form.Item>
        </Form>
      </Modal>
      <BatchAssessModal
        open={batchOpen}
        onClose={() => setBatchOpen(false)}
        projectId={project.id}
        onFinished={() => router.refresh()}
      />

      <ReportHistoryDrawer
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        scope="project"
        targetId={project.id}
        title="历史项目报告"
        canDelete={canDelete}
      />
    </div>
  )
}