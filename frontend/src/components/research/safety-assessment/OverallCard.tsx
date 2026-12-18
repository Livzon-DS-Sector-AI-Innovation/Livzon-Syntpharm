'use client'

import { Alert, Card, Descriptions, Space, Tag, Tooltip, Typography } from 'antd'

import {
  SA_GRADE_LABELS,
  SA_GRADE_TAG_COLORS,
  normalizeGrade,
  type SaOverallRating,
} from '@/types/research/safety-assessment'

interface OverallCardProps {
  /** 综合评价结果；取不到时为 null（不影响其它页签） */
  overall: SaOverallRating | null
}

/**
 * 概览页签顶部的综合评价卡。
 *
 * 口径（需求 #255）：综合等级 = 热释放（风险矩阵）评级；HAZOP 已剔除；
 * 工艺危险度（1~5 级）单独展示，不参与综合等级，避免不同量纲混算。
 */
export function OverallCard({ overall }: OverallCardProps) {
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

  return (
    <Card
      size="small"
      title="综合评价"
      extra={
        <Tooltip title={overall.note}>
          <span style={{ fontSize: 12, color: '#86909C' }}>口径说明</span>
        </Tooltip>
      }
      styles={{ body: { padding: 12 } }}
    >
      <Space size={24} wrap align="start">
        <div>
          <div style={{ fontSize: 12, color: '#86909C', marginBottom: 4 }}>综合风险等级</div>
          <Tag
            color={SA_GRADE_TAG_COLORS[grade]}
            style={{ fontSize: 18, padding: '4px 14px', lineHeight: '26px', marginInlineEnd: 0 }}
          >
            {SA_GRADE_LABELS[grade]}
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
                <span style={{ color: '#86909C' }}>未录入放热参数</span>
              ),
            },
            {
              key: 'hazard',
              label: '工艺危险度',
              children: overall.hazard_level ? (
                <Space size={6}>
                  <Tag color="purple">{overall.hazard_level}</Tag>
                  <span style={{ fontSize: 12, color: '#86909C' }}>单独展示，不并入综合等级</span>
                </Space>
              ) : (
                <span style={{ color: '#86909C' }}>—</span>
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