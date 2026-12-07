'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useQuery } from '@tanstack/react-query'
import { Alert, Button, Card, Col, Empty, Input, Row, Select, Spin, Statistic, Tag } from 'antd'
import {
  AlertOutlined,
  ClockCircleOutlined,
  ExperimentOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons'
import { fetchSafetyOverview } from '@/lib/api/client/research/safety-assessment'
import { queryKeys } from '@/lib/query/keys'
import {
  SA_GRADE_COLORS,
  SA_GRADE_LABELS,
  SA_GRADE_TAG_COLORS,
  normalizeGrade,
  type SaOverviewResponse,
  type SaProjectOverviewItem,
} from '@/types/research/safety-assessment'

const GRADE_OPTIONS = [
  { value: 'all', label: '全部等级' },
  { value: 'unknown', label: '未评估' },
  { value: 'low', label: '低风险' },
  { value: 'medium', label: '中风险' },
  { value: 'high', label: '高风险' },
]

function pad(value: number): string {
  return value < 10 ? `0${value}` : String(value)
}

/** 只展示到分钟，避免卡片里出现毫秒与时区噪音 */
function formatDateTime(value: string | null): string {
  if (!value) return '暂无'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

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
                color: '#1F2329',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
              title={item.project_name}
            >
              {item.project_name}
            </div>
            <div style={{ fontSize: 12, color: '#86909C', marginTop: 2 }}>
              {item.cas_number ? `CAS ${item.cas_number}` : '未登记 CAS'}
            </div>
          </div>
          <Tag color={SA_GRADE_TAG_COLORS[grade]} style={{ marginInlineEnd: 0 }}>
            {SA_GRADE_LABELS[grade]}
          </Tag>
        </div>

        <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
          <span style={{ fontSize: 24, fontWeight: 600, lineHeight: 1, color: '#1F2329' }}>
            {item.reaction_count}
          </span>
          <span style={{ fontSize: 12, color: '#4E5969' }}>个反应步骤</span>
          <span style={{ marginLeft: 'auto', fontSize: 12, color: '#86909C' }}>
            已评估 {item.assessed_count} / {item.reaction_count}
          </span>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, minHeight: 24 }}>
          {item.reactions.slice(0, 4).map((reaction) => {
            const reactionGrade = normalizeGrade(reaction.latest_grade)
            return (
              <Tag key={reaction.id} color={SA_GRADE_TAG_COLORS[reactionGrade]}>
                {`${reaction.step_no}. ${reaction.step_name}`}
              </Tag>
            )
          })}
          {item.reactions.length > 4 && <Tag>+{item.reactions.length - 4}</Tag>}
          {item.reactions.length === 0 && <span style={{ fontSize: 12, color: '#86909C' }}>尚未建立反应步骤</span>}
        </div>

        <div
          style={{
            marginTop: 'auto',
            paddingTop: 10,
            borderTop: '1px solid #F0F1F3',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: 12,
            color: '#86909C',
          }}
        >
          <span>
            <ClockCircleOutlined style={{ marginRight: 4 }} />
            {formatDateTime(item.last_assessed_at)}
          </span>
          <span style={{ color: '#1677FF' }}>查看项目 →</span>
        </div>
      </Card>
    </Link>
  )
}

export function SafetyAssessmentOverview({ initialData }: { initialData: SaOverviewResponse }) {
  const [searchText, setSearchText] = useState('')
  const [keyword, setKeyword] = useState('')
  const [grade, setGrade] = useState('all')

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
    { key: 'projects', title: '研发项目', value: stats.project_total, color: '#1677FF', icon: <ExperimentOutlined /> },
    { key: 'reactions', title: '反应步骤', value: stats.reaction_total, color: '#13C2C2', icon: <SafetyCertificateOutlined /> },
    { key: 'high', title: '高风险反应', value: stats.high_risk_total, color: '#F5222D', icon: <AlertOutlined /> },
    { key: 'pending', title: '待评估反应', value: stats.pending_total, color: '#FAAD14', icon: <ClockCircleOutlined /> },
  ]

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
          <p style={{ color: '#666', margin: '4px 0 0' }}>
            按研发项目查看合成步骤的热风险评级，红色卡片表示存在高风险反应，优先处理。
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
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
          message="总览数据加载失败"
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
    </div>
  )
}