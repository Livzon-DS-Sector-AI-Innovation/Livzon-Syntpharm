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
 * 口径与安全评估一致：综合等级 = 热释放(风险矩阵) 与 HAZOP 评级中更差的一个；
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
  const counts = overall.hazop_counts ?? {}
  const countText = ['很高', '高', '中', '低']
    .map((band) => `${band} ${counts[band] ?? 0}`)
    .join(' · ')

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
              key: 'hazop',
              label: 'HAZOP 评级',
              children: overall.has_hazop ? (
                <Space size={6} wrap>
                  {(overall.hazop_unconfirmed ?? 0) > 0 && !overall.hazop_grade ? (
                    <Tag color="warning">待确认 {overall.hazop_unconfirmed} 条</Tag>
                  ) : (
                    <Tag color={SA_GRADE_TAG_COLORS[normalizeGrade(overall.hazop_grade)]}>
                      {SA_GRADE_LABELS[normalizeGrade(overall.hazop_grade)]}
                    </Tag>
                  )}
                  <span style={{ fontSize: 12, color: '#86909C' }}>
                    {overall.hazop_grade
                      ? `最高档位 ${overall.hazop_top_band ?? '—'}`
                      : `模型建议 ${SA_GRADE_LABELS[normalizeGrade(overall.hazop_suggested_grade ?? null)]}`}
                  </span>
                </Space>
              ) : (
                <span style={{ color: '#86909C' }}>尚未生成 HAZOP 网格</span>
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

      {overall.has_hazop && (
        <Typography.Paragraph type="secondary" style={{ fontSize: 12, margin: '10px 0 0' }}>
          HAZOP 当前档位分布：{countText}（共 {overall.hazop_deviations} 条适用偏差；
          已人工确认 {overall.hazop_confirmed ?? 0} 条
          {(overall.hazop_unconfirmed ?? 0) > 0
            ? `，待确认 ${overall.hazop_unconfirmed} 条——未确认的偏差不计入评级，请在 HAZOP 页签逐条确认`
            : ''}
          ）
        </Typography.Paragraph>
      )}

      {(!overall.has_thermal || !overall.has_hazop) && (
        <Typography.Paragraph type="secondary" style={{ fontSize: 12, margin: '6px 0 0' }}>
          提示：综合等级只反映已有数据的维度。
          {!overall.has_thermal &&
            (overall.thermal_waived
              ? '本步骤已标记「免于量热测试」（低热风险），热释放维度不参与比较；'
              : '补录放热参数后，热释放维度才会参与比较；')}
          {!overall.has_hazop && '生成 HAZOP 网格并完成评定后，HAZOP 维度才会参与比较。'}
        </Typography.Paragraph>
      )}
    </Card>
  )
}