'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  Button,
  Card,
  Descriptions,
  Dropdown,
  Empty,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Space,
  Table,
  Tag,
  Tooltip,
  Typography,
} from 'antd'
import { useAppError } from '@/components/common/AppErrorProvider'
import type { ColumnsType } from 'antd/es/table'
import {
  DeleteOutlined,
  DownOutlined,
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
} from '@/actions/research/safety-assessment'
import { fetchSaBackgroundJob } from '@/lib/api/client/research/safety-assessment'
import { usePollingJob } from '@/hooks/usePollingJob'
import { queryKeys } from '@/lib/query/keys'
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
  const { message } = useAppError()
  const router = useRouter()
  const [historyOpen, setHistoryOpen] = useState(false)
  const [batchOpen, setBatchOpen] = useState(false)
  const [exportJobId, setExportJobId] = useState<string | null>(null)
  const [exportStartedAt, setExportStartedAt] = useState<number | null>(null)
  const [exportSubmitting, setExportSubmitting] = useState(false)
  const handledExportRef = useRef<string | null>(null)

  const exportJob = usePollingJob<{ object_key: string; file_name: string }>({
    jobId: exportJobId,
    startedAt: exportStartedAt,
    queryKey: queryKeys.researchSafetyBackgroundJob('project-report-export', exportJobId),
    fetchJob: (id) => fetchSaBackgroundJob<{ object_key: string; file_name: string }>(id),
  })

  useEffect(() => {
    if (!exportJobId || handledExportRef.current === exportJobId) return
    if (exportJob.phase === 'done') {
      handledExportRef.current = exportJobId
      const result = exportJob.result
      if (!result) {
        message.error('导出任务完成但没有返回文件信息')
        return
      }
      const query = new URLSearchParams({ object_key: result.object_key, file_name: result.file_name })
      window.open(`/files/safety-assessment?${query.toString()}`, '_blank', 'noopener,noreferrer')
    } else if (exportJob.phase === 'failed') {
      handledExportRef.current = exportJobId
      message.error(`导出项目报告失败：${exportJob.errorMessage ?? '请稍后重试'}`)
    } else if (exportJob.phase === 'unavailable') {
      handledExportRef.current = exportJobId
      message.error('导出任务状态已丢失，请重新导出')
    } else if (exportJob.phase === 'timeout') {
      handledExportRef.current = exportJobId
      message.warning('导出耗时较长，请稍后在历史报告中查看结果')
    }
  }, [exportJobId, exportJob.phase, exportJob.result, exportJob.errorMessage, message])

  const exporting = exportSubmitting || exportJob.phase === 'running'

  /** 导出项目报告：提交异步任务，完成后经附件代理下载 */
  async function handleExportProject(layout: 'template' | 'summary' | 'merged' = 'template') {
    setExportSubmitting(true)
    try {
      const result = await exportProjectReportAction(project.id, layout)
      if (!result.ok || !result.jobId) {
        message.error(result.ok ? '未返回任务编号' : result.message ?? '操作失败')
        return
      }
      handledExportRef.current = null
      setExportJobId(result.jobId)
      setExportStartedAt(Date.now())
    } finally {
      setExportSubmitting(false)
    }
  }

  const [rows, setRows] = useState<SaReactionRead[]>(reactions)
  const [open, setOpen] = useState(false)
  const [pending, startTransition] = useTransition()
  const [form] = Form.useForm<ReactionFormValues>()
  // 待填值放 ref：effect 只负责弹窗挂载后填表，不回写 state（避免 react-hooks/set-state-in-effect）
  const pendingValuesRef = useRef<Partial<ReactionFormValues> | null>(null)

  const nextStepNo = rows.length === 0 ? 1 : Math.max(...rows.map((row) => row.step_no)) + 1

  useEffect(() => {
    const values = pendingValuesRef.current
    if (!open || !values) return
    pendingValuesRef.current = null
    form.setFieldsValue(values)
  }, [open, form])

  function openCreateDialog() {
    // 先暂存，等弹窗挂载后再填值（否则 antd 报 useForm 未连接；用 forceRender 又会造成 SSR portal 不匹配）
    pendingValuesRef.current = { step_no: nextStepNo, step_name: '', process_description: '' }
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
        message.error(result.message ?? '操作失败')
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
        message.error(result.message ?? '操作失败')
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
      render: (value: string | null) => <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>{formatDateTime(value)}</span>,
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
          <Typography.Title level={1} style={{ margin: 0, fontSize: 22 }}>
            {project.name}
          </Typography.Title>
          <div style={{ color: 'var(--text-tertiary)', fontSize: 12, marginTop: 4 }}>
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
                  { key: 'merged', label: '合并版（同类项合并，推荐）' },
                  { key: 'template', label: '按公司母本合并（逐步骤）' },
                  { key: 'summary', label: '汇总表（旧版式）' },
                ],
                onClick: ({ key }) => void handleExportProject(key as 'template' | 'summary' | 'merged'),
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

      <Card style={{ marginTop: 16 }} styles={{ body: { padding: 16 } }}>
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