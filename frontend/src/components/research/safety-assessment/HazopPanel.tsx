'use client'

import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  Alert,
  Button,
  Card,
  Descriptions,
  Empty,
  Form,
  Input,
  Modal,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  Tooltip,
  Typography,
} from 'antd'
import { useAppError } from '@/components/common/AppErrorProvider'
import type { ColumnsType } from 'antd/es/table'
import { EditOutlined, ReloadOutlined, RobotOutlined, ThunderboltOutlined } from '@ant-design/icons'

import {
  generateHazopGridAction,
  submitHazopContentAction,
  updateHazopDeviationAction,
} from '@/actions/research/safety-assessment'
import { fetchHazopGrid } from '@/lib/api/client/research/safety-assessment'
import {
  HAZOP_SEVERITIES,
  hazopBandColor,
  type SaHazopDeviation,
  type SaHazopDeviationInput,
  type SaHazopGrid,
  type SaHazopStage,
} from '@/types/research/safety-assessment'

/** 内容生成轮询：模型逐批处理，数百条偏差需要几分钟 */
const POLL_INTERVAL_MS = 15000
const POLL_MAX_TIMES = 40

const STAGE_KEYS = [
  { key: 'original', label: '原有' },
  { key: 'reduced', label: '削减后' },
  { key: 'suggested', label: '建议后' },
] as const

interface HazopPanelProps {
  reactionId: string
  /** 首屏已取好的网格（服务端取数），避免打开页签先闪 loading */
  initialGrid: SaHazopGrid | null
  canUpdate: boolean
}

/** 阶段单元格：L·S 得分 + 档位标签 */
function StageCell({ stage }: { stage: SaHazopStage }) {
  if (stage.likelihood == null || stage.severity == null) {
    return <span style={{ color: 'var(--text-quaternary)' }}>—</span>
  }
  return (
    <Tooltip title={`可能性 ${stage.likelihood} × 严重度 ${stage.severity} = ${stage.score}`}>
      <Space size={4}>
        <span style={{ fontFamily: 'monospace', fontSize: 12 }}>
          {stage.likelihood}
          {stage.severity}
        </span>
        <Tag color={hazopBandColor(stage.band)} style={{ marginInlineEnd: 0 }}>
          {stage.band ?? '—'}
        </Tag>
      </Space>
    </Tooltip>
  )
}

export function HazopPanel({ reactionId, initialGrid, canUpdate }: HazopPanelProps) {
  const { message } = useAppError()
  const [pending, startTransition] = useTransition()
  const [submittingContent, setSubmittingContent] = useState(false)
  const [showInapplicable, setShowInapplicable] = useState(false)
  const [editing, setEditing] = useState<SaHazopDeviation | null>(null)
  const pendingValuesRef = useRef<Record<string, unknown> | null>(null)
  const [form] = Form.useForm()
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const gridQuery = useQuery({
    queryKey: ['sa-hazop-grid', reactionId],
    queryFn: () => fetchHazopGrid(reactionId),
    initialData: initialGrid ?? undefined,
  })

  const grid = gridQuery.data
  const stats = grid?.stats

  const statsText = useMemo(() => {
    if (!stats) return ''
    return `很高 ${stats.very_high} · 高 ${stats.high} · 中 ${stats.medium} · 低 ${stats.low}${stats.unknown ? ` · 待判 ${stats.unknown}` : ''}`
  }, [stats])

  function handleGenerate() {
    startTransition(async () => {
      const result = await generateHazopGridAction(reactionId)
      if (!result.ok) {
        message.error(result.message ?? '操作失败')
        return
      }
      message.success(result.message ?? '网格已生成')
      await gridQuery.refetch()
    })
  }

  function handleContent() {
    startTransition(async () => {
      const result = await submitHazopContentAction(reactionId)
      if (!result.ok) {
        message.error(result.message ?? '操作失败')
        return
      }
      message.info(result.message ?? '已提交内容生成')
      setSubmittingContent(true)
      try {
        // 后端逐批写库，这里跟着刷新；只有全部补齐才报"完成"，否则如实说"仍在后台"
        let filled = 0
        let applicable = 0
        for (let attempt = 0; attempt < POLL_MAX_TIMES; attempt += 1) {
          await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS))
          if (!alive.current) return
          const snapshot = await fetchHazopGrid(reactionId)
          applicable = snapshot.applicable_count ?? 0
          filled = snapshot.nodes.reduce(
            (total, node) => total + node.deviations.filter((item) => item.causes).length,
            0,
          )
          await gridQuery.refetch()
          if (filled >= applicable && filled > 0) break
        }
        if (filled >= applicable && filled > 0) {
          message.success(`内容生成完成：共 ${filled} 条`)
        } else {
          message.warning(`后台仍在生成（已完成 ${filled}/${applicable} 条），稍后点「刷新」查看；页面关闭不会中断`)
        }
      } finally {
        setSubmittingContent(false)
      }
    })
  }

  // 弹窗 destroyOnHidden：Form 打开后才挂载，设值必须等挂载完成。
  // 待填值放在 ref 里：effect 只做「挂载后填表」这一件外部同步动作，
  // 不再回写 state（避免 react-hooks/set-state-in-effect 的级联渲染）。
  useEffect(() => {
    const values = pendingValuesRef.current
    if (!editing || !values) return
    pendingValuesRef.current = null
    form.setFieldsValue(values)
  }, [editing, form])

  function openEdit(deviation: SaHazopDeviation) {
    setEditing(deviation)
    // 挂载后再设值：见 MaterialsPanel 同处注释
    pendingValuesRef.current = {
      causes: deviation.causes ?? '',
      consequences: deviation.consequences ?? '',
      existing_safeguards: deviation.existing_safeguards ?? '',
      recommendation: deviation.recommendation ?? '',
      original_likelihood: deviation.original.likelihood ?? undefined,
      original_severity: deviation.original.severity ?? undefined,
      reduced_likelihood: deviation.reduced.likelihood ?? undefined,
      reduced_severity: deviation.reduced.severity ?? undefined,
      suggested_likelihood: deviation.suggested.likelihood ?? undefined,
      suggested_severity: deviation.suggested.severity ?? undefined,
    }
  }

  function handleSave() {
    if (!editing) return
    startTransition(async () => {
      const values = form.getFieldsValue()
      const payload: SaHazopDeviationInput = {
        causes: values.causes || null,
        consequences: values.consequences || null,
        existing_safeguards: values.existing_safeguards || null,
        recommendation: values.recommendation || null,
        original_likelihood: values.original_likelihood ?? null,
        original_severity: values.original_severity ?? null,
        reduced_likelihood: values.reduced_likelihood ?? null,
        reduced_severity: values.reduced_severity ?? null,
        suggested_likelihood: values.suggested_likelihood ?? null,
        suggested_severity: values.suggested_severity ?? null,
      }
      const result = await updateHazopDeviationAction(editing.id, payload)
      if (!result.ok) {
        message.error(result.message ?? '操作失败')
        return
      }
      message.success('已保存')
      setEditing(null)
      await gridQuery.refetch()
    })
  }

  const columns: ColumnsType<SaHazopDeviation> = [
    {
      title: '偏差',
      dataIndex: 'deviation_text',
      width: 200,
      fixed: 'left',
      render: (value: string, row) => (
        <Space size={4}>
          <span style={{ fontSize: 13 }}>{value}</span>
          {!row.applicable && <Tag color="default">不适用</Tag>}
          {row.edited && <Tag color="blue">已修订</Tag>}
        </Space>
      ),
    },
    { title: '原因', dataIndex: 'causes', width: 220, render: (v: string | null) => v || '—' },
    { title: '后果', dataIndex: 'consequences', width: 220, render: (v: string | null) => v || '—' },
    { title: '现有措施', dataIndex: 'existing_safeguards', width: 200, render: (v: string | null) => v || '—' },
    ...STAGE_KEYS.map((stage) => ({
      title: stage.label,
      key: stage.key,
      width: 110,
      render: (_: unknown, row: SaHazopDeviation) => <StageCell stage={row[stage.key]} />,
    })),
    { title: '建议措施', dataIndex: 'recommendation', width: 200, render: (v: string | null) => v || '—' },
    {
      title: '操作',
      key: 'actions',
      width: 70,
      fixed: 'right',
      render: (_: unknown, row: SaHazopDeviation) =>
        canUpdate ? <Button size="small" icon={<EditOutlined />} onClick={() => openEdit(row)} /> : null,
    },
  ]

  if (gridQuery.isLoading) {
    return <Card size="small" loading styles={{ body: { padding: 24 } }} />
  }

  const nodes = grid?.nodes ?? []

  return (
    <Space orientation="vertical" size={12} style={{ width: '100%' }}>
      <Card size="small" styles={{ body: { padding: 12 } }}>
        <Space size={12} wrap style={{ width: '100%', justifyContent: 'space-between' }}>
          <Space size={8} wrap>
            <span style={{ fontSize: 13 }}>
              节点 <b>{grid?.node_count ?? 0}</b>
              {' · '}偏差 <b>{grid?.deviation_count ?? 0}</b>
              {' · '}适用 <b>{grid?.applicable_count ?? 0}</b>
            </span>
            {statsText && <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>风险分布：{statsText}</span>}
          </Space>
          <Space size={8}>
            <Button icon={<ReloadOutlined />} onClick={() => void gridQuery.refetch()} loading={gridQuery.isFetching}>
              刷新
            </Button>
            {canUpdate && (
              <Button icon={<ThunderboltOutlined />} onClick={handleGenerate} loading={pending}>
                生成网格
              </Button>
            )}
            {canUpdate && nodes.length > 0 && (
              <Button
                type="primary"
                icon={<RobotOutlined />}
                onClick={handleContent}
                loading={submittingContent}
                disabled={pending}
              >
                AI 生成内容
              </Button>
            )}
          </Space>
        </Space>
      </Card>

      <Alert
        type="info"
        showIcon
        title="HAZOP 分析（IEC 61882 引导词 + 参数矩阵）"
        description="网格由「引导词 × 参数」按适用性矩阵确定性生成；原因/后果/措施与三阶段判断由 AI 起草，可逐条人工修订。阶段判断只能保持或降低，且需有措施依据。"
      />

      {nodes.length === 0 ? (
        <Card size="small" styles={{ body: { padding: 24 } }}>
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="还没有 HAZOP 网格。点「生成网格」按工艺描述拆分节点（需要先录入工艺描述）"
          />
        </Card>
      ) : (
        <Space orientation="vertical" size={12} style={{ width: '100%' }}>
          <Space size={8}>
            <Switch size="small" checked={showInapplicable} onChange={setShowInapplicable} />
            <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>显示不适用组合（默认隐藏，避免干扰）</span>
          </Space>

          {nodes.map((node) => {
            const rows = showInapplicable ? node.deviations : node.deviations.filter((item) => item.applicable)
            return (
              <Card
                key={node.id}
                size="small"
                title={
                  <Space size={8} wrap>
                    <span>{`节点 ${node.step_index}`}</span>
                    {node.operation && <Tag color="blue">{node.operation}</Tag>}
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      {node.design_intent || '—'}
                    </Typography.Text>
                  </Space>
                }
                extra={<span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>{rows.length} 条</span>}
                styles={{ body: { padding: 0 } }}
              >
                <Table<SaHazopDeviation>
                  size="small"
                  rowKey="id"
                  columns={columns}
                  dataSource={rows}
                  pagination={false}
                  scroll={{ x: 1600 }}
                />
              </Card>
            )
          })}
        </Space>
      )}

      <Modal
        open={editing !== null}
        title={editing ? `修订：${editing.deviation_text}` : '修订'}
        onCancel={() => setEditing(null)}
        onOk={handleSave}
        okText="保存"
        cancelText="取消"
        confirmLoading={pending}
        width={720}
        destroyOnHidden
      >
        {editing && (
          <Space orientation="vertical" size={12} style={{ width: '100%' }}>
            <Descriptions
              size="small"
              column={1}
              items={[
                {
                  key: 'node',
                  label: '所属节点',
                  children: `${editing.parameter} · 引导词「${editing.guide_word}」`,
                },
              ]}
            />
            <Form form={form} layout="vertical" size="small">
              <Form.Item name="causes" label="原因">
                <Input.TextArea rows={2} />
              </Form.Item>
              <Form.Item name="consequences" label="后果">
                <Input.TextArea rows={2} />
              </Form.Item>
              <Form.Item name="existing_safeguards" label="现有安全措施">
                <Input.TextArea rows={2} />
              </Form.Item>
              <Form.Item name="recommendation" label="建议措施">
                <Input.TextArea rows={2} />
              </Form.Item>

              {STAGE_KEYS.map((stage) => (
                <Space key={stage.key} size={8} align="baseline">
                  <span style={{ fontSize: 12, width: 56, display: 'inline-block' }}>{stage.label}</span>
                  <Form.Item name={`${stage.key}_likelihood`} noStyle>
                    <Select
                      style={{ width: 110 }}
                      placeholder="可能性"
                      allowClear
                      options={[1, 2, 3, 4, 5].map((value) => ({ value, label: `可能性 ${value}` }))}
                    />
                  </Form.Item>
                  <Form.Item name={`${stage.key}_severity`} noStyle>
                    <Select
                      style={{ width: 110 }}
                      placeholder="严重度"
                      allowClear
                      options={HAZOP_SEVERITIES.map((value) => ({ value, label: `严重度 ${value}` }))}
                    />
                  </Form.Item>
                </Space>
              ))}
            </Form>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              规则：削减后不得高于原有，建议后不得高于削减后；两个维度都不能变差。
            </Typography.Text>
          </Space>
        )}
      </Modal>
    </Space>
  )
}