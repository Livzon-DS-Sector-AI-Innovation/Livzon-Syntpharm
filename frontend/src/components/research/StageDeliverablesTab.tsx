'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import { useMemo, useState } from 'react'
import { useQuery,
  useQueryClient } from '@tanstack/react-query'
import {
  Card,
  Table,
  Tag,
  Button,
  Modal,
  Form,
  Input,
  Select,
  Collapse,
  Space,
  Popconfirm,
  Progress,
  Empty,
  Upload,
} from 'antd'
import {EditOutlined, DeleteOutlined, FileTextOutlined, CheckCircleOutlined, UploadOutlined, DownloadOutlined, HistoryOutlined, RobotOutlined} from '@ant-design/icons'
import {
  RdStageDeliverable, RdProjectStage, RdDeliverableStatus,
  DELIVERABLE_TYPES, DELIVERABLE_STATUS_LABELS, STAGE_LABELS, STAGE_ORDER,
} from '@/types/research/rd-project'
import { fetchDeliverables } from '@/lib/api/client/research/rd-project'
import { createDeliverable, updateDeliverable, deleteDeliverable, uploadDeliverableFile, createDeliverableWithUpload } from '@/actions/research/deliverables'
import { VersionHistoryDrawer } from './VersionHistoryDrawer'
import { fetchDeliverableTemplates } from '@/lib/api/client/research/rd-project'
import { fetchResearchReportJob, submitReportJob } from '@/actions/research/rd-project'
import { PermissionGate } from '@/components/auth/PermissionGate'
import { PERM } from '@/lib/permissions/codes'

interface Props {

  projectId: string
  currentStage?: RdProjectStage | null
}

// Row type for deliverable table
interface DeliverableRow {
  type: string
  label: string
  record?: RdStageDeliverable
}

const statusColorMap: Record<RdDeliverableStatus, string> = {
  draft: 'default',
  in_progress: 'processing',
  completed: 'success',
  approved: 'green',
}

const stageColorMap: Record<string, string> = {
  initiation: 'blue',
  route_dev: 'purple',
  optimization: 'orange',
  pilot: 'cyan',
  validation: 'green',
  filing: 'pink',
}

const formatFileSize = (bytes: number | null | undefined) => {
  if (!bytes) return '-'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** 阶段交付物附件允许的文件类型：PDF 与 Word 文档（与后端 DELIVERABLE_ALLOWED_EXTENSIONS 一致） */
const DELIVERABLE_ACCEPT = '.pdf,.doc,.docx'
const DELIVERABLE_ALLOWED_EXTENSIONS = ['.pdf', '.doc', '.docx']

/** 单个附件大小上限，与后端 DELIVERABLE_MAX_UPLOAD_BYTES 一致（50MB） */
const DELIVERABLE_MAX_SIZE = 50 * 1024 * 1024

/** 前端预校验文件类型与大小；后端仍会再校验一次（前端可绕过） */
function validateDeliverableFile(file: File): string | null {
  const dot = file.name.lastIndexOf('.')
  const ext = dot >= 0 ? file.name.slice(dot).toLowerCase() : ''
  if (!DELIVERABLE_ALLOWED_EXTENSIONS.includes(ext)) {
    return `不支持的文件类型：${ext || file.name}，仅支持 PDF 或 Word 文档（.pdf/.doc/.docx）`
  }
  if (file.size > DELIVERABLE_MAX_SIZE) {
    return '文件大小超过 50MB 上限'
  }
  return null
}

export function StageDeliverablesTab({ projectId, currentStage }: Props) {
  const { message: msgApi } = useAppError()
  const queryClient = useQueryClient()

  const { data: deliverables = [], isLoading: loading } = useQuery({
    queryKey: ['deliverables', projectId],
    queryFn: async () => {
      const data = await fetchDeliverables(projectId)
      return data || []
    },
    enabled: !!projectId,
  })
  const [editModalOpen, setEditModalOpen] = useState(false)
  const [editingItem, setEditingItem] = useState<RdStageDeliverable | null>(null)
  /** 弹窗内待上传的附件（PDF / Word），保存时一并写入 */
  const [pendingFile, setPendingFile] = useState<File | null>(null)
  const [versionDrawerOpen, setVersionDrawerOpen] = useState(false)
  const [versionDrawerData, setVersionDrawerData] = useState<{stage: string; type: string; title: string; versions: RdStageDeliverable[]} | null>(null)
  const [aiGenerateModalOpen, setAiGenerateModalOpen] = useState(false)
  const [aiGenerating, setAiGenerating] = useState(false)
  const [aiGenerateTarget, setAiGenerateTarget] = useState<{stage: string; type: string; title: string} | null>(null)
  const [aiResult, setAiResult] = useState<string>('')
  const [templateFilter, setTemplateFilter] = useState<{stage: string; type: string} | null>(null)

  const { data: templates = [] } = useQuery({
    queryKey: ['deliverable-templates', templateFilter?.stage, templateFilter?.type],
    queryFn: async () => {
      if (!templateFilter) return []
      const allTemplates = await fetchDeliverableTemplates({ 
        stage: templateFilter.stage, 
        deliverable_type: templateFilter.type, 
        is_active: true 
      })
      return allTemplates || []
    },
    enabled: !!templateFilter,
  })
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null)
  const [additionalContext, setAdditionalContext] = useState('')
  const [form] = Form.useForm()

  /** 弹窗当前所处阶段：决定「交付物类型」下拉的候选项 */
  const formStage = Form.useWatch('stage', form) as RdProjectStage | undefined

  /** 「交付物类型」候选项随阶段联动（与后端 DELIVERABLE_TYPES 配置一致）。
      注意 DELIVERABLE_TYPES 用的是 `type` 字段，需转成 AntD Select 的 `value`。 */
  const deliverableTypeOptions = useMemo(
    () => (formStage
      ? (DELIVERABLE_TYPES[formStage] ?? []).map((t) => ({ value: t.type, label: t.label }))
      : []),
    [formStage],
  )


  const handleExport = (record: RdStageDeliverable) => {
    const md = record.content || `# ${record.title}\n\n暂无内容`
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${record.title || record.deliverable_type}.md`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
    msgApi.success('导出成功')
  }

  const invalidateDeliverables = () => queryClient.invalidateQueries({ queryKey: ['deliverables', projectId] })

  const handleCreate = (stage: RdProjectStage, deliverableType: string, title: string) => {
    setEditingItem(null)
    setPendingFile(null)
    form.setFieldsValue({
      stage,
      deliverable_type: deliverableType,
      title,
      status: 'draft',
      version: 'v1.0',
      content: '',
    })
    setEditModalOpen(true)
  }

  const handleEdit = (record: RdStageDeliverable) => {
    setEditingItem(record)
    setPendingFile(null)
    form.setFieldsValue({
      stage: record.stage,
      deliverable_type: record.deliverable_type,
      title: record.title,
      status: record.status,
      version: record.version,
      content: record.content || '',
    })
    setEditModalOpen(true)
  }

  const handleContentFileUpload = (file: File) => {
    // PDF / Word 是二进制，不能像纯文本那样 readAsText 塞进 content；
    // 这里只把文件名记下来，实际附件在保存时通过上传接口写入。
    const invalid = validateDeliverableFile(file)
    if (invalid) {
      msgApi.error(invalid)
      return false
    }
    setPendingFile(file)
    msgApi.success(`已选择文件: ${file.name}，保存后上传`)
    return false
  }

  const handleSave = async () => {
    const values = await form.validateFields()
    try {
      if (editingItem) {
        await updateDeliverable(editingItem.id, {
          title: values.title,
          status: values.status,
          version: values.version,
          content: values.content,
        })
        if (pendingFile) {
          const fd = new FormData()
          fd.append('file', pendingFile)
          await uploadDeliverableFile(editingItem.id, fd)
        }
        msgApi.success('更新成功')
      } else if (pendingFile) {
        // 新建 + 附件：一步创建并上传
        const fd = new FormData()
        fd.append('project_id', projectId)
        fd.append('stage', values.stage)
        fd.append('deliverable_type', values.deliverable_type)
        fd.append('title', values.title)
        fd.append('status', values.status)
        fd.append('version', values.version)
        fd.append('file', pendingFile)
        await createDeliverableWithUpload(fd)
        msgApi.success('创建成功')
      } else {
        await createDeliverable({
          project_id: projectId,
          stage: values.stage,
          deliverable_type: values.deliverable_type,
          title: values.title,
          status: values.status,
          version: values.version,
          content: values.content,
        })
        msgApi.success('创建成功')
      }
      setEditModalOpen(false)
      form.resetFields()
      setPendingFile(null)
      invalidateDeliverables()
    } catch (e: unknown) {
      msgApi.error(formatError(e, '保存失败'))
    }
  }

  const handleDelete = async (id: string) => {
    try {
      await deleteDeliverable(id)
      msgApi.success('已删除')
      invalidateDeliverables()
    } catch (e: unknown) {
      msgApi.error(formatError(e, '删除失败'))
    }
  }

  const handleAiGenerate = async (stage: string, type: string, title: string) => {
    setAiGenerateTarget({ stage, type, title })
    setAiResult('')
    setSelectedTemplateId(null)
    setAdditionalContext('')
    setAiGenerateModalOpen(true)
    
    // 加载可用模板
    setTemplateFilter({ stage, type })
  }


  const handleExportAiResult = () => {
    if (!aiResult || !aiGenerateTarget) return
    const blob = new Blob([aiResult], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${aiGenerateTarget.title || aiGenerateTarget.type}.md`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
    msgApi.success('导出成功')
  }

  const handleSaveAsDeliverable = async () => {
    if (!aiGenerateTarget || !aiResult) return
    try {
      await createDeliverable({
        project_id: projectId,
        stage: aiGenerateTarget.stage,
        deliverable_type: aiGenerateTarget.type,
        title: aiGenerateTarget.title,
        status: 'draft',
        version: 'v1.0',
        content: aiResult,
      })
      msgApi.success('已保存为交付物')
      setAiGenerateModalOpen(false)
      invalidateDeliverables()
    } catch (e: unknown) {
      msgApi.error(formatError(e, '保存失败'))
    }
  }

  const doAiGenerate = async () => {
    if (!aiGenerateTarget) return
    setAiGenerating(true)
    try {
      // 生成是后台任务：提交拿 job_id 后轮询（多轮 LLM 调用 >5s）
      const jobId = await submitReportJob({
        project_id: projectId,
        deliverable_type: aiGenerateTarget.type,
        template_id: selectedTemplateId || undefined,
        additional_context: additionalContext || undefined,
      })
      const POLL_MS = 3000
      const TIMEOUT_MS = 10 * 60_000
      const startedAt = Date.now()
      for (;;) {
        if (Date.now() - startedAt > TIMEOUT_MS) {
          msgApi.error('报告生成超时，请重试')
          return
        }
        await new Promise((resolve) => setTimeout(resolve, POLL_MS))
        let state
        try {
          state = await fetchResearchReportJob(jobId)
        } catch {
          msgApi.error('查询生成任务失败（服务可能已重启），请重试')
          return
        }
        if (state.status === 'failed') {
          msgApi.error(state.error || 'AI 生成失败')
          return
        }
        if (state.status === 'done') {
          if (state.result?.content) {
            setAiResult(state.result.content)
            msgApi.success('报告生成成功')
          } else {
            msgApi.error('AI 服务返回为空，请稍后重试')
          }
          return
        }
      }
    } catch (e: unknown) {
      msgApi.error(formatError(e, 'AI 生成失败'))
    } finally {
      setAiGenerating(false)
    }
  }

  const handleShowVersions = (stage: string, deliverableType: string, title: string) => {
    const versions = deliverables.filter(d => d.stage === stage && d.deliverable_type === deliverableType)
    setVersionDrawerData({ stage, type: deliverableType, title, versions })
    setVersionDrawerOpen(true)
  }

  const getStageData = (stage: RdProjectStage) => {
    const types = DELIVERABLE_TYPES[stage] || []
    const stageItems = deliverables.filter(d => d.stage === stage)
    const completed = stageItems.filter(d => d.status === 'completed' || d.status === 'approved').length
    const total = types.length
    const progress = total > 0 ? Math.round((completed / total) * 100) : 0
    return { types, stageItems, completed, total, progress }
  }

  const findItem = (stageItems: RdStageDeliverable[], deliverableType: string) => {
    return stageItems.find(d => d.deliverable_type === deliverableType)
  }

  const collapseItems = STAGE_ORDER.map(stage => {
    const { types, stageItems, completed, total, progress } = getStageData(stage as RdProjectStage)

    return {
      key: stage,
      label: (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%' }}>
          <Tag color={stageColorMap[stage]}>{STAGE_LABELS[stage as keyof typeof STAGE_LABELS] || stage}</Tag>
          <span style={{ fontSize: 13, color: '#666' }}>{completed}/{total} 项完成</span>
          <Progress percent={progress} size="small" style={{ width: 120, margin: 0 }} />
          {progress === 100 && <CheckCircleOutlined style={{ color: '#52c41a' }} />}
        </div>
      ),
      children: (
        <Table
          dataSource={types.map(t => {
            const item = findItem(stageItems, t.type)
            return { ...t, record: item }
          })}
          rowKey="type"
          size="small"
          pagination={false}
          columns={[
            {
              title: '交付物',
              dataIndex: 'label',
              key: 'label',
              render: (label: string, row: DeliverableRow) => (
                <Space>
                  <FileTextOutlined style={{ color: row.record ? '#1677ff' : '#bbb' }} />
                  <span style={{ color: row.record ? '#333' : '#999' }}>{label}</span>
                </Space>
              ),
            },
            {
              title: '状态',
              key: 'status',
              width: 100,
              render: (_: unknown, row: DeliverableRow) => {
                if (!row.record) return <Tag>未创建</Tag>
                return (
                  <Tag color={statusColorMap[row.record.status as RdDeliverableStatus] || 'default'}>
                    {DELIVERABLE_STATUS_LABELS[row.record.status as RdDeliverableStatus] || row.record.status}
                  </Tag>
                )
              },
            },
            {
              title: '版本',
              key: 'version',
              width: 80,
              render: (_: unknown, row: DeliverableRow) => row.record?.version || '-',
            },
            {
              title: '附件',
              key: 'file',
              width: 200,
              render: (_: unknown, row: DeliverableRow) => {
                if (!row.record) return '-'
                if (row.record.file_name) {
                  return (
                    <Space>
                      <a href={row.record.file_url || undefined} target="_blank" rel="noopener noreferrer" style={{ fontSize: 12 }}>
                        <DownloadOutlined /> {row.record.file_name}
                      </a>
                      <span style={{ fontSize: 11, color: '#999' }}>
                        {formatFileSize(row.record.file_size)}
                      </span>
                    </Space>
                  )
                }
                return <span style={{ color: '#999', fontSize: 12 }}>未上传</span>
              },
            },
            {
              title: '操作',
              key: 'actions',
              width: 180,
              render: (_: unknown, row: DeliverableRow) => (
                <Space size="small">
                  {(() => {
                    const allVersions = deliverables.filter(d => d.stage === stage && d.deliverable_type === row.type)
                    const hasMultiple = allVersions.length > 1
                    return (
                      <>
                        <PermissionGate
                          code={row.record ? PERM.researchStageDeliverableUpdate : PERM.researchStageDeliverableCreate}
                        >
                          <Button
                            type="link"
                            size="small"
                            icon={<EditOutlined />}
                            onClick={() => row.record ? handleEdit(row.record) : handleCreate(stage as RdProjectStage, row.type, row.label)}
                          >
                            {row.record ? '编辑' : '创建'}
                          </Button>
                        </PermissionGate>
                        {hasMultiple && (
                          <Button
                            type="link"
                            size="small"
                            icon={<HistoryOutlined />}
                            onClick={() => handleShowVersions(stage as string, row.type, row.label)}
                          >
                            历史({allVersions.length})
                          </Button>
                        )}
                        <Button
                          type="link"
                          size="small"
                          icon={<RobotOutlined />}
                          onClick={() => handleAiGenerate(stage as string, row.type, row.label)}
                        >
                          AI生成
                        </Button>
                      </>
                    )
                  })()}
                  {row.record && (
                    <Button
                        type="link"
                        size="small"
                        icon={<DownloadOutlined />}
                        onClick={() => row.record && handleExport(row.record)}
                        disabled={!row.record.content}
                    >
                      导出
                    </Button>
                  )}
                  {row.record && (
                    <PermissionGate code={PERM.researchStageDeliverableDelete}>
                      <Popconfirm title="确认删除？" onConfirm={() => row.record && handleDelete(row.record.id)} okText="删除" cancelText="取消">
                        <Button type="link" size="small" danger icon={<DeleteOutlined />} />
                      </Popconfirm>
                    </PermissionGate>
                  )}
                </Space>
              ),
            },
          ]}
        />
      ),
    }
  })

  return (
    <div>
      <Card title="阶段交付物管理" extra={
        <span style={{ fontSize: 13, color: '#666' }}>
          共 {deliverables.length}/18 项 · 已完成 {deliverables.filter(d => d.status === 'completed' || d.status === 'approved').length} 项
        </span>
      }>
        {deliverables.length === 0 && !loading ? (
          <Empty description="暂无交付物记录，请在各阶段中创建" />
        ) : null}
        <Collapse
          items={collapseItems}
          defaultActiveKey={currentStage ? [currentStage] : ['initiation']}
          style={{ background: '#fff' }}
        />
      </Card>

      <Modal
        title={editingItem ? '编辑交付物' : '创建交付物'}
        open={editModalOpen}
        onOk={handleSave}
        onCancel={() => { setEditModalOpen(false); form.resetFields(); setPendingFile(null) }}
        width={640}
      >
        <Form form={form} layout="vertical" style={{ marginTop: 16 }}>
          {/* 阶段与交付物类型由表格行决定（点击「创建」时已写入表单）。
              必须显式渲染这两个表单项：否则提交时拿到 undefined，落库后交付物
              不会出现在任何阶段的表格里（前端按阶段分组渲染）。 */}
          <Form.Item name="stage" label="阶段" rules={[{ required: true, message: '请选择阶段' }]}>
            <Select
              disabled
              options={STAGE_ORDER.map((s) => ({ value: s, label: STAGE_LABELS[s] }))}
            />
          </Form.Item>
          <Form.Item name="deliverable_type" label="交付物类型" rules={[{ required: true, message: '请选择交付物类型' }]}>
            <Select options={deliverableTypeOptions} />
          </Form.Item>
          <Form.Item name="title" label="标题" rules={[{ required: true, message: '请输入标题' }]}>
            <Input />
          </Form.Item>
          <Form.Item name="status" label="状态" rules={[{ required: true }]}>
            <Select options={[
              { value: 'draft', label: '草稿' },
              { value: 'in_progress', label: '编写中' },
              { value: 'completed', label: '已完成' },
              { value: 'approved', label: '已批准' },
            ]} />
          </Form.Item>
          <Form.Item name="version" label="版本号">
            <Input placeholder="如 v1.0" />
          </Form.Item>
          <Form.Item label="附件（PDF / Word）">
            <Space direction="vertical" size={4} style={{ width: '100%' }}>
              <Upload
                beforeUpload={handleContentFileUpload}
                showUploadList={false}
                accept={DELIVERABLE_ACCEPT}
                maxCount={1}
              >
                <Button icon={<UploadOutlined />} size="small">选择文件 (.pdf/.doc/.docx)</Button>
              </Upload>
              {pendingFile && (
                <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  已选择：{pendingFile.name}（{formatFileSize(pendingFile.size)}），保存后上传
                </span>
              )}
              {editingItem?.file_name && !pendingFile && (
                <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  已有附件：{editingItem.file_name}（{formatFileSize(editingItem.file_size)}）
                </span>
              )}
            </Space>
          </Form.Item>

          <Form.Item name="content" label="内容摘要">
            <Input.TextArea rows={4} placeholder="交付物内容摘要或备注..." />
          </Form.Item>
        </Form>
      </Modal>

      {versionDrawerData && (
        <VersionHistoryDrawer
          open={versionDrawerOpen}
          onClose={() => { setVersionDrawerOpen(false); setVersionDrawerData(null) }}
          projectId={projectId}
          stage={versionDrawerData.stage}
          deliverableType={versionDrawerData.type}
          title={versionDrawerData.title}
          versions={versionDrawerData.versions}
          onRefresh={invalidateDeliverables}
        />
      )}

      {/* AI 报告生成模态框 */}
      <Modal
        title={`AI 生成报告 - ${aiGenerateTarget?.title || ''}`}
        open={aiGenerateModalOpen}
        onCancel={() => setAiGenerateModalOpen(false)}
        width={800}
        footer={[
          <Button key="cancel" onClick={() => setAiGenerateModalOpen(false)}>取消</Button>,
          <Button key="export" disabled={!aiResult} onClick={handleExportAiResult} icon={<DownloadOutlined />}>导出文件</Button>,
          <PermissionGate key="save" code={PERM.researchStageDeliverableCreate}>
            <Button disabled={!aiResult} onClick={handleSaveAsDeliverable} icon={<FileTextOutlined />}>保存为交付物</Button>
          </PermissionGate>,
          <PermissionGate key="generate" code={PERM.researchReportCreate}>
            <Button type="primary" loading={aiGenerating} onClick={doAiGenerate} icon={<RobotOutlined />}>
              {aiResult ? '重新生成' : '生成报告'}
            </Button>
          </PermissionGate>,
        ]}
      >
        <div style={{ marginBottom: 16 }}>
          <div style={{ marginBottom: 8 }}>
            <strong>选择模板（可选）：</strong>
            <Select
              style={{ width: '100%', marginTop: 8 }}
              placeholder="选择报告模板（可选）"
              value={selectedTemplateId}
              onChange={setSelectedTemplateId}
              allowClear
              options={[
                ...templates.map(t => ({ value: t.id, label: t.name })),
              ]}
            />
          </div>
          <div style={{ marginBottom: 8 }}>
            <strong>额外要求（可选）：</strong>
            <Input.TextArea
              rows={3}
              placeholder="输入额外的生成要求..."
              value={additionalContext}
              onChange={(e) => setAdditionalContext(e.target.value)}
            />
          </div>
        </div>
        {aiResult && (
          <div>
            <strong>生成结果：</strong>
            <div style={{ marginTop: 8, padding: 16, background: '#f5f5f5', borderRadius: 4, maxHeight: 400, overflow: 'auto' }}>
              <pre style={{ whiteSpace: 'pre-wrap', fontFamily: 'inherit', margin: 0 }}>{aiResult}</pre>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
