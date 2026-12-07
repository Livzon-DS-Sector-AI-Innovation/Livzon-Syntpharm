'use client'

import { useState, useTransition } from 'react'
import { Alert, App, Button, Card, Col, Descriptions, Form, Input, InputNumber, Row, Space } from 'antd'
import { SaveOutlined } from '@ant-design/icons'

import { saveThermalAction } from '@/actions/research/safety-assessment'
import type { SaThermalParams, SaThermalStudyRead } from '@/types/research/safety-assessment'

import { formatDateTime } from './format'

interface ThermalPanelProps {
  reactionId: string
  thermal: SaThermalStudyRead | null
  canUpdate: boolean
}

interface ThermalFormValues extends SaThermalParams {
  study_ref?: string
  notes?: string
}

/** 八个参数的录入项：key、中文名、单位、说明（按 GB/T 42300-2022 的意义） */
const FIELDS: Array<{ key: keyof SaThermalParams; label: string; unit: string; hint: string; step?: number }> = [
  { key: 'tp', label: 'Tp 工艺温度', unit: '℃', hint: '实际操作温度' },
  { key: 'mtt', label: 'MTT 技术最高温度', unit: '℃', hint: '开放体系取溶剂沸点' },
  { key: 'mtsr', label: 'MTSR 合成反应最高温度', unit: '℃', hint: '冷却失效下可达温度' },
  { key: 'tmrad', label: 'TMRad', unit: 'h', hint: '绝热最大反应速率到达时间', step: 0.1 },
  { key: 'td24', label: 'TD24', unit: '℃', hint: 'TMRad = 24h 对应温度' },
  { key: 'delta_tad', label: 'ΔTad 绝热温升', unit: 'K', hint: '严重度轴' },
  { key: 'delta_h', label: 'ΔH 反应放热量', unit: 'J/g', hint: '单位质量反应热', step: 1 },
  { key: 'decomposition_heat', label: '物质分解热', unit: 'J/g', hint: '单位质量分解放热', step: 1 },
]

/**
 * 热释放参数（对应原系统 `ReactionHeat.vue`）。
 *
 * 本期只支持手工录入与保存；放热报告 PDF 自动解析、Tp/MTT/MTSR/TD24
 * 排序评级与「一键评估」在第 3 期接入。
 */
export function ThermalPanel({ reactionId, thermal, canUpdate }: ThermalPanelProps) {
  const { message } = App.useApp()
  const [saved, setSaved] = useState<SaThermalStudyRead | null>(thermal)
  const [pending, startTransition] = useTransition()
  const [form] = Form.useForm<ThermalFormValues>()

  const params = saved?.params ?? {}

  function handleSubmit(values: ThermalFormValues) {
    const nextParams: SaThermalParams = {
      tp: values.tp ?? null,
      mtt: values.mtt ?? null,
      mtsr: values.mtsr ?? null,
      tmrad: values.tmrad ?? null,
      td24: values.td24 ?? null,
      delta_tad: values.delta_tad ?? null,
      delta_h: values.delta_h ?? null,
      decomposition_heat: values.decomposition_heat ?? null,
    }
    startTransition(async () => {
      const result = await saveThermalAction(reactionId, nextParams, values.study_ref?.trim() || null, values.notes?.trim() || null)
      if (!result.ok) {
        message.error(result.message)
        return
      }
      setSaved(result.data)
      message.success('放热参数已保存')
    })
  }

  return (
    <div>
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
        message="本期支持手工录入八个参数"
        description="放热报告 PDF 自动解析、失控严重度/可能性评级与「一键评估」将在第 3 期接入。"
      />

      {saved && (
        <Card size="small" style={{ marginBottom: 16 }} styles={{ body: { padding: 12 } }}>
          <Descriptions
            size="small"
            column={{ xs: 1, sm: 2, md: 3 }}
            items={[
              { key: 'source', label: '来源', children: saved.source === 'manual' ? '手工录入' : saved.source },
              { key: 'ref', label: '报告编号', children: saved.study_ref || '未填写' },
              { key: 'time', label: '保存时间', children: formatDateTime(saved.created_at) },
            ]}
          />
        </Card>
      )}

      <Form
        form={form}
        layout="vertical"
        onFinish={handleSubmit}
        initialValues={{
          tp: params.tp ?? null,
          mtt: params.mtt ?? null,
          mtsr: params.mtsr ?? null,
          tmrad: params.tmrad ?? null,
          td24: params.td24 ?? null,
          delta_tad: params.delta_tad ?? null,
          delta_h: params.delta_h ?? null,
          decomposition_heat: params.decomposition_heat ?? null,
          study_ref: saved?.study_ref ?? '',
          notes: saved?.notes ?? '',
        }}
      >
        <Row gutter={[16, 0]}>
          {FIELDS.map((field) => (
            <Col xs={24} sm={12} md={8} lg={6} key={field.key}>
              <Form.Item name={field.key} label={`${field.label}（${field.unit}）`} extra={field.hint}>
                <InputNumber style={{ width: '100%' }} step={field.step ?? 1} />
              </Form.Item>
            </Col>
          ))}
        </Row>

        <Row gutter={[16, 0]}>
          <Col xs={24} sm={12}>
            <Form.Item name="study_ref" label="报告编号 / 实验编号">
              <Input placeholder="例如：R-2026-018" />
            </Form.Item>
          </Col>
          <Col xs={24} sm={12}>
            <Form.Item name="notes" label="备注">
              <Input placeholder="量热仪型号、实验条件等" />
            </Form.Item>
          </Col>
        </Row>

        {canUpdate && (
          <Space>
            <Button type="primary" icon={<SaveOutlined />} htmlType="submit" loading={pending}>
              保存参数
            </Button>
          </Space>
        )}
      </Form>
    </div>
  )
}