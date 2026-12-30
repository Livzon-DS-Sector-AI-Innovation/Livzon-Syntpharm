'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useQuery } from '@tanstack/react-query'
import { Alert, Button, Card, Col, Empty, Form, Input, Modal, Row, Select, Spin, Statistic, Tag } from 'antd'
import {
  AlertOutlined,
  ClockCircleOutlined,
  ExperimentOutlined,
  PlusOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons'

import { createSaProjectAction } from '@/actions/research/safety-assessment'
import { useAppError } from '@/components/common/AppErrorProvider'
import { fetchSafetyOverview } from '@/lib/api/client/research/safety-assessment'
import { useListRefresh } from '@/hooks/useListRefresh'
import { queryKeys } from '@/lib/query/keys'
import {
  SA_GRADE_COLORS,
  SA_GRADE_LABELS,
  SA_GRADE_TAG_COLORS,
  normalizeGrade,
  type SaOverviewResponse,
  type SaProjectCreateInput,
  type SaProjectOverviewItem,
} from '@/types/research/safety-assessment'

import { formatDateTime } from './safety-assessment/format'

const GRADE_OPTIONS = [
  { value: 'all', label: '全部等级' },
  { value: 'unknown', label: '未评估' },
  { value: 'low', label: '低风险' },
  { value: 'medium', label: '中风险' },
  { value: 'high', label: '高风险' },
]

function ProjectCard({ item }: { item: SaProjectOverviewItem }) {
  const grade = normalizeGrade(item.max_grade)
  return (
    <Link href={`/research/safety-assessment/projects/${item.project_id}`} style={{ display: 'block', height: '100%' }}>
      <Card
        hoverable
        style={{ height: '100%', borderTop: `3px solid ${SA_GRADE_COLORS[grade]}`, borderRadius: 10 }}
        styles={{
          body: { padding: 16, height: '100%', display: 'flex', flexDirection: 'column', gap: 10 },
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontSize: 16,
                fontWeight: 600,
                color: 'var(--text-primary)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
              title={item.project_name}
            >
              {item.project_name}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-tertiary)', marginTop: 2 }}>
              {item.cas_number ? `CAS ${item.cas_number}` : '未登记 CAS'}
            </div>
          </div>
          <Tag color={SA_GRADE_TAG_COLORS[grade]} style={{ marginInlineEnd: 0 }}>
            {SA_GRADE_LABELS[grade]}
          </Tag>
        </div>

        <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
          <span style={{ fontSize: 24, fontWeight: 600, lineHeight: 1, color: 'var(--text-primary)' }}>
            {item.reaction_count}
          </span>
          <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>个反应步骤</span>
          <span style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--text-tertiary)' }}>
            已评估 {item.assessed_count} / {item.reaction_count}
          </span>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, minHeight: 24 }}>
          {(item.reactions ?? []).slice(0, 4).map((reaction) => {
            const reactionGrade = normalizeGrade(reaction.latest_grade)
            // 免于量热测试的步骤没有等级，但要和「未评估」区分开
            const waived = reaction.thermal_waived && reactionGrade === 'unknown'
            return (
              <Tag key={reaction.id} color={waived ? 'cyan' : SA_GRADE_TAG_COLORS[reactionGrade]}>
                {`${reaction.step_no}. ${reaction.step_name}`}
                {waived ? '（免评估）' : ''}
              </Tag>
            )
          })}
          {(item.reactions?.length ?? 0) > 4 && <Tag>+{(item.reactions?.length ?? 0) - 4}</Tag>}
          {(item.reactions?.length ?? 0) === 0 && <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>尚未建立反应步骤</span>}
        </div>

        <div
          style={{
            marginTop: 'auto',
            paddingTop: 10,
            borderTop: '1px solid var(--border-subtle)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: 12,
            color: 'var(--text-tertiary)',
          }}
        >
          <span>
            <ClockCircleOutlined style={{ marginRight: 4 }} />
            {formatDateTime(item.last_assessed_at)}
          </span>
          <span style={{ color: 'var(--brand-primary)' }}>查看项目 →</span>
        </div>
      </Card>
    </Link>
  )
}

interface SafetyAssessmentOverviewProps {
  initialData: SaOverviewResponse
  /** 是否显示「新建项目」入口（需要 research:project:create 权限） */
  canCreateProject?: boolean
  /** 是否显示「报告母本在交付物模板管理」的指引（需要 research:deliverable-template:read 权限） */
  canViewDeliveryTemplates?: boolean
}

interface CreateProjectFormValues {
  name: string
  api_name: string
  cas_number?: string
}

export function SafetyAssessmentOverview({
  initialData,
  canCreateProject = false,
  canViewDeliveryTemplates = false,
}: SafetyAssessmentOverviewProps) {
  const { message } = useAppError()
  const refreshList = useListRefresh()
  const [searchText, setSearchText] = useState('')
  const [keyword, setKeyword] = useState('')
  const [grade, setGrade] = useState('all')
  const [createOpen, setCreateOpen] = useState(false)
  const [creating, startCreating] = useTransition()
  const [createForm] = Form.useForm<CreateProjectFormValues>()

  const { data, isFetching, isError, error, refetch } = useQuery({
    queryKey: queryKeys.researchSafetyOverview(keyword, grade),
    queryFn: () => fetchSafetyOverview({ keyword: keyword || undefined, grade: grade === 'all' ? undefined : grade }),
    initialData: !keyword && grade === 'all' ? initialData : undefined,
    placeholderData: (previous) => previous,
    staleTime: 30_000,
  })

  const overview = data ?? initialData
  const { stats, items } = overview
  const errorMessage = error instanceof Error ? error.message : '请稍后重试'

  const statCards = [
    { key: 'projects', title: '研发项目', value: stats.project_total, color: 'var(--brand-primary)', icon: <ExperimentOutlined /> },
    { key: 'reactions', title: '反应步骤', value: stats.reaction_total, color: 'var(--chart-6)', icon: <SafetyCertificateOutlined /> },
    { key: 'high', title: '高风险反应', value: stats.high_risk_total, color: 'var(--sem-error)', icon: <AlertOutlined /> },
    { key: 'pending', title: '待评估反应', value: stats.pending_total, color: 'var(--sem-warning)', icon: <ClockCircleOutlined /> },
  ]

  function handleCreateProject(values: CreateProjectFormValues) {
    const input: SaProjectCreateInput = {
      name: values.name.trim(),
      api_name: values.api_name.trim(),
      cas_number: values.cas_number?.trim() || null,
    }
    startCreating(async () => {
      const result = await createSaProjectAction(input)
      if (!result.ok) {
        message.error(result.message ?? '项目创建失败')
        return
      }
      message.success('项目已创建')
      setCreateOpen(false)
      createForm.resetFields()
      // 总览数据由 useQuery 持有，创建后失效缓存，新卡片立即出现
      await refreshList([queryKeys.researchSafetyOverviewAll])
    })
  }

  return (
    <div>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-end',
          gap: 16,
          flexWrap: 'wrap',
          marginBottom: 16,
        }}
      >
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 600, margin: 0 }}>反应安全评估</h1>
          <p style={{ color: 'var(--text-secondary)', margin: '4px 0 0' }}>
            按研发项目查看合成步骤的热风险评级，红色卡片表示存在高风险反应，优先处理。
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {canCreateProject && (
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>
              新建项目
            </Button>
          )}
          <Link href="/research/safety-assessment/regulatory">
            <Button icon={<SafetyCertificateOutlined />}>法规清单</Button>
          </Link>
          <Input.Search
            allowClear
            placeholder="按品种名搜索"
            value={searchText}
            onChange={(event) => {
              setSearchText(event.target.value)
              if (!event.target.value) setKeyword('')
            }}
            onSearch={(value) => setKeyword(value.trim())}
            style={{ width: 240 }}
          />
          <Select value={grade} onChange={setGrade} options={GRADE_OPTIONS} style={{ width: 140 }} />
          {isFetching && <Spin size="small" />}
        </div>
      </div>

      <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
        {statCards.map((card) => (
          <Col xs={12} sm={12} md={6} key={card.key}>
            <Card>
              <Statistic
                title={card.title}
                value={card.value}
                prefix={card.icon}
                styles={{ content: { color: card.color } }}
              />
            </Card>
          </Col>
        ))}
      </Row>

      {isError && (
        <Alert
          type="error"
          showIcon
          title="总览数据加载失败"
          description={errorMessage}
          action={
            <Button size="small" onClick={() => refetch()}>
              重试
            </Button>
          }
          style={{ marginBottom: 16 }}
        />
      )}

      {items.length === 0 ? (
        <Card>
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={
              keyword || grade !== 'all'
                ? '当前筛选条件下没有匹配的项目，试试清空搜索词或切换等级'
                : '还没有反应安全评估记录。先在研发项目中建立合成步骤，再回到这里查看评级结果'
            }
          />
        </Card>
      ) : (
        <Row gutter={[16, 16]}>
          {items.map((item) => (
            <Col xs={24} sm={12} lg={8} xxl={6} key={item.project_id}>
              <ProjectCard item={item} />
            </Col>
          ))}
        </Row>
      )}

      {canViewDeliveryTemplates && (
        <div style={{ marginTop: 16 }}>
          <Alert
            type="info"
            showIcon
            title="报告母本（Word 模板）在「交付物模板」统一管理"
            description={
              <span>
                反应安全评估导出的 Word 报告以「工艺安全评估报告」母本为准；上传、替换、下载母本请到
                <Link href="/research/deliverable-templates" style={{ margin: '0 4px' }}>
                  交付物模板
                </Link>
                页面操作。
              </span>
            }
          />
        </div>
      )}

      <Modal
        title="新建项目"
        open={createOpen}
        onCancel={() => setCreateOpen(false)}
        onOk={() => createForm.submit()}
        okText="创建"
        cancelText="取消"
        confirmLoading={creating}
        destroyOnHidden
      >
        <div style={{ fontSize: 12, color: 'var(--text-tertiary)', marginBottom: 12 }}>
          项目写入研发主数据，会同时出现在「研发管理 → 研发项目」列表里。
        </div>
        <Form form={createForm} layout="vertical" onFinish={handleCreateProject}>
          <Form.Item
            name="name"
            label="品种名称"
            rules={[{ required: true, message: '请输入品种名称' }, { max: 200, message: '最多 200 个字符' }]}
          >
            <Input placeholder="例如：头孢克肟" />
          </Form.Item>
          <Form.Item
            name="api_name"
            label="API 全称"
            rules={[{ required: true, message: '请输入 API 全称' }, { max: 200, message: '最多 200 个字符' }]}
          >
            <Input placeholder="例如：头孢克肟" />
          </Form.Item>
          <Form.Item name="cas_number" label="CAS 号" extra="可留空，后续在研发项目里补填">
            <Input placeholder="例如：79350-37-1" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}