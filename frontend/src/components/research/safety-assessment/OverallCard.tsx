'use client'

import { Alert, Card, Descriptions, Space, Tag, Tooltip, Typography } from 'antd'

import {
  SA_GRADE_LABELS,
  SA_GRADE_TAG_COLORS,
  normalizeGrade,
  type SaFeedingRisk,
  type SaOverallRating,
} from '@/types/research/safety-assessment'

interface OverallCardProps {
  /** 综合评价结果；取不到时为 null（不影响其它页签） */
  overall: SaOverallRating | null
  /** 投料关注项；只统计条数展示，不参与综合评级 */
  feedingRisks?: SaFeedingRisk[]
}

/**
 * 概览页签顶部的综合评价卡。
 *
 * 口径（需求 #255）：综合等级 = 热释放（风险矩阵）评级；HAZOP 已剔除；
 * 工艺危险度（1~5 级）单独展示，不参与综合等级，避免不同量纲混算。
 */
export function OverallCard({ overall, feedingRisks = [] }: OverallCardProps) {
  if (!overall) {
    return (
      <Alert
        type="warning"
        showIcon
        title="综合评价暂不可用"
        description="未能取到综合评价结果，请刷新页面重试；不影响其它页签的查看。"
      />
    )
  }

  const grade = normalizeGrade(overall.overall_grade)
  // 免于量热测试的步骤：等级为空是有意不评，不能显示成「未评估」
  const waived = Boolean(overall.thermal_waived) && grade === 'unknown'
  // 投料风险只统计条数：低风险但存在"高"关注项时，用户需要一眼看到这个反差
  const feedingHigh = feedingRisks.filter((item) => item.risk_level === 'high').length
  const feedingText =
    feedingRisks.length === 0
      ? '无关注项'
      : `${feedingRisks.length} 条${feedingHigh > 0 ? `（高 ${feedingHigh} 条）` : ''}`

  return (
    <Card
      size="small"
      title="综合评价"
      extra={
        <Tooltip title={overall.note}>
          <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>口径说明</span>
        </Tooltip>
      }
      styles={{ body: { padding: 12 } }}
    >
      <Space size={24} wrap align="start">
        <div>
          <div style={{ fontSize: 12, color: 'var(--text-tertiary)', marginBottom: 4 }}>综合风险等级</div>
          <Tag
            color={waived ? 'cyan' : SA_GRADE_TAG_COLORS[grade]}
            style={{ fontSize: 18, padding: '4px 14px', lineHeight: '26px', marginInlineEnd: 0 }}
          >
            {waived ? '免评估' : SA_GRADE_LABELS[grade]}
          </Tag>
        </div>

        <Descriptions
          size="small"
          column={1}
          style={{ minWidth: 320 }}
          items={[
            {
              key: 'heat',
              label: '热释放（风险矩阵）',
              children: overall.has_thermal ? (
                <Tag color={SA_GRADE_TAG_COLORS[normalizeGrade(overall.heat_grade)]}>
                  {SA_GRADE_LABELS[normalizeGrade(overall.heat_grade)]}
                </Tag>
              ) : (
                <span style={{ color: 'var(--text-tertiary)' }}>未录入放热参数</span>
              ),
            },
            {
              key: 'hazard',
              label: '工艺危险度',
              children: overall.hazard_level ? (
                <Space size={6}>
                  <Tag color="purple">{overall.hazard_level}</Tag>
                  <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>单独展示，不并入综合等级</span>
                </Space>
              ) : (
                <span style={{ color: 'var(--text-tertiary)' }}>—</span>
              ),
            },
            {
              key: 'feeding',
              label: '投料风险关注',
              children: (
                <Space size={6}>
                  <span style={{ fontSize: 13 }}>{feedingText}</span>
                  {feedingHigh > 0 && <Tag color="red">含高风险关注</Tag>}
                  <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>单独跟踪，不并入综合等级</span>
                </Space>
              ),
            },
          ]}
        />
      </Space>

      {!overall.has_thermal && (
        <Typography.Paragraph type="secondary" style={{ fontSize: 12, margin: '6px 0 0' }}>
          提示：综合等级 = 热释放评级，需先录入放热参数。
          {overall.thermal_waived
            ? '本步骤已标记「免于量热测试」（低热风险），热释放维度不出等级。'
            : '补录放热参数后才会得出综合等级。'}
        </Typography.Paragraph>
      )}
    </Card>
  )
}