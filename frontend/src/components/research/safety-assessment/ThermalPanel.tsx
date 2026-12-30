'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import {
  Alert,
  Button,
  Card,
  Col,
  Descriptions,
  Form,
  Input,
  InputNumber,
  Modal,
  Row,
  Space,
  Switch,
  Tag,
  Typography,
  Upload,
} from 'antd'
import { useAppError } from '@/components/common/AppErrorProvider'
import { ReloadOutlined, SaveOutlined, UploadOutlined } from '@ant-design/icons'

import {
  fetchThermalGradingAction,
  parseHeatReportAction,
  saveThermalAction,
  setThermalWaiverAction,
} from '@/actions/research/safety-assessment'
import { useRouter } from 'next/navigation'
import { fetchSaBackgroundJob } from '@/lib/api/client/research/safety-assessment'
import { usePollingJob } from '@/hooks/usePollingJob'
import { queryKeys } from '@/lib/query/keys'
import {
  SA_GRADE_LABELS,
  gbtLevelColor,
  gbtLevelTagColor,
  normalizeGrade,
  type SaGbtRatingItem,
  type SaGbtThermalResult,
  type SaThermalParams,
  type SaThermalStudyRead,
} from '@/types/research/safety-assessment'

import { formatDateTime } from './format'

interface ThermalPanelProps {
  reactionId: string
  thermal: SaThermalStudyRead | null
  grading: SaGbtThermalResult | null
  canUpdate: boolean
  /** 免于量热测试（低热风险步骤不做 RC1/DSC，报告里说明理由） */
  waived?: boolean
  waiveReason?: string | null
}

interface ThermalFormValues extends SaThermalParams {
  study_ref?: string
  report_page?: string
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

/** 缺失参数的中文短名，用于「缺少 X 无法评级」提示 */
const PARAM_SHORT_LABELS: Record<string, string> = {
  tp: 'Tp',
  mtt: 'MTT',
  mtsr: 'MTSR',
  tmrad: 'TMRad',
  td24: 'TD24',
  delta_tad: 'ΔTad',
  delta_h: 'ΔH',
  decomposition_heat: '分解热',
}

function RatingCard({ item }: { item: SaGbtRatingItem }) {
  const missingParams = item.missing_params ?? []
  const lacking = missingParams.length > 0
  return (
    <Card
      size="small"
      style={{ height: '100%', borderTop: `3px solid ${gbtLevelColor(item.level_index ?? null)}`, borderRadius: 8 }}
      styles={{ body: { padding: 12 } }}
    >
      <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 8 }}>{item.label}</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        {lacking ? (
          <Tag>缺参数</Tag>
        ) : (
          <Tag color={gbtLevelTagColor(item.level_index ?? null)} style={{ fontSize: 14, paddingInline: 10 }}>
            {item.level ?? '无法评级'}
          </Tag>
        )}
        {item.unit && item.value != null && (
          <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>
            {item.value}
            {item.unit}
          </span>
        )}
      </div>
      <div style={{ fontSize: 12, color: 'var(--text-tertiary)', marginTop: 8, minHeight: 18 }}>{item.basis}</div>
      {lacking && (
        <div style={{ fontSize: 12, color: 'var(--sem-warning)', marginTop: 4 }}>
          缺少：{missingParams.map((key) => PARAM_SHORT_LABELS[key] ?? key).join('、')}
        </div>
      )}
      <div style={{ fontSize: 11, color: 'var(--text-quaternary)', marginTop: 6, lineHeight: 1.5 }}>{item.hint}</div>
    </Card>
  )
}

/**
 * 热释放参数与 GB/T 42300 五项评级（对应原系统 `ReactionHeat.vue`）。
 *
 * 本期：手工录入 + 保存参数 + 五项评级即时展示（纯计算，不改写反应的评估等级）。
 * 后续：放热报告 PDF 自动解析、综合评估（含投料与 HAZOP 的合成结论）。
 */
export function ThermalPanel({ reactionId, thermal, grading, canUpdate, waived, waiveReason }: ThermalPanelProps) {
  const { message } = useAppError()
  const router = useRouter()
  const [savedOverride, setSavedOverride] = useState<SaThermalStudyRead | null>(null)
  const saved = savedOverride ?? thermal
  const [result, setResult] = useState<SaGbtThermalResult | null>(grading)
  const [pending, startTransition] = useTransition()
  const [heatJobId, setHeatJobId] = useState<string | null>(null)
  const [heatStartedAt, setHeatStartedAt] = useState<number | null>(null)
  const [parsingSubmitting, setParsingSubmitting] = useState(false)
  const handledParseRef = useRef<string | null>(null)
  const [form] = Form.useForm<ThermalFormValues>()
  // 免量热：没有量热数据时也要能在报告里说清「为什么不做」
  const [waiverOpen, setWaiverOpen] = useState(false)
  const [waiverForm] = Form.useForm<{ waived: boolean; reason?: string }>()
  const [savingWaiver, setSavingWaiver] = useState(false)

  const parseJob = usePollingJob<{ parsed?: Record<string, unknown> }>({
    jobId: heatJobId,
    startedAt: heatStartedAt,
    queryKey: queryKeys.researchSafetyBackgroundJob('heat-report-parse', heatJobId),
    fetchJob: (id) => fetchSaBackgroundJob<{ parsed?: Record<string, unknown> }>(id),
    pollIntervalMs: 4000,
    timeoutMs: 180_000,
  })

  useEffect(() => {
    if (!heatJobId || handledParseRef.current === heatJobId) return
    if (parseJob.phase === 'done') {
      handledParseRef.current = heatJobId
      const parsed = parseJob.result?.parsed ?? {}
      const count = Object.keys(parsed).length
      if (count > 0) {
        form.setFieldsValue(parsed as ThermalFormValues)
        message.success(`已识别 ${count} 个参数，请核对后保存`)
      } else {
        message.warning('未从报告中识别到参数，请手工填写')
      }
      router.refresh()
    } else if (parseJob.phase === 'failed') {
      handledParseRef.current = heatJobId
      message.error(`识别失败：${parseJob.errorMessage ?? '请稍后重试'}`)
    } else if (parseJob.phase === 'unavailable') {
      handledParseRef.current = heatJobId
      message.error('识别任务状态已丢失，请重新上传')
    } else if (parseJob.phase === 'timeout') {
      handledParseRef.current = heatJobId
      message.warning('识别耗时较长，请稍后刷新页面查看；失败原因会写在放热记录备注里')
    }
  }, [heatJobId, parseJob.phase, parseJob.result, parseJob.errorMessage, form, message, router])

  const parsing = parsingSubmitting || parseJob.phase === 'running'

  function openWaiver() {
    waiverForm.setFieldsValue({ waived: waived ?? false, reason: waiveReason ?? '' })
    setWaiverOpen(true)
  }

  async function submitWaiver() {
    const values = await waiverForm.validateFields()
    setSavingWaiver(true)
    try {
      const result = await setThermalWaiverAction(reactionId, {
        waived: values.waived,
        reason: values.reason ?? null,
      })
      if (!result.ok) {
        message.error(result.message ?? '操作失败')
        return
      }
      message.success(result.message ?? '已保存')
      setWaiverOpen(false)
      router.refresh()
    } finally {
      setSavingWaiver(false)
    }
  }

  const params = (saved?.params ?? {}) as Partial<SaThermalParams>
  const matrixGrade = normalizeGrade(result?.risk_grade ?? null)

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
      const saveResult = await saveThermalAction(
        reactionId,
        nextParams,
        values.study_ref?.trim() || null,
        values.notes?.trim() || null,
        values.report_page?.trim() || null,
      )
      if (!saveResult.ok) {
        message.error(saveResult.message ?? '操作失败')
        return
      }
      setSavedOverride(saveResult.data.study)
      if (saveResult.data.grading) {
        setResult(saveResult.data.grading)
        message.success('放热参数已保存，评级已更新')
      } else {
        message.success('放热参数已保存')
      }
    })
  }

  /** 上传放热报告：后端异步识别，任务完成后回填表单 */
  async function handleParseReport(file: File) {
    setParsingSubmitting(true)
    try {
      const formData = new FormData()
      formData.append('file', file)
      const submitted = await parseHeatReportAction(reactionId, formData)
      if (!submitted.ok) {
        message.error(submitted.message ?? '操作失败')
        return
      }
      message.info(submitted.message ?? '已提交识别')
      if (!submitted.jobId) {
        router.refresh()
        return
      }
      // 让视图跟随服务端最新放热记录刷新，避免旧的手工保存值盖住识别结果
      setSavedOverride(null)
      handledParseRef.current = null
      setHeatJobId(submitted.jobId)
      setHeatStartedAt(Date.now())
    } finally {
      setParsingSubmitting(false)
    }
  }

  function handleRecompute() {
    startTransition(async () => {
      const next = await fetchThermalGradingAction(reactionId)
      if (!next.ok) {
        message.error(next.message ?? '操作失败')
        return
      }
      setResult(next.data)
      message.success('评级已重新计算')
    })
  }

  return (
    <div>
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
        title="热释放评级（GB/T 42300-2022 五项），不含投料风险与 HAZOP"
        description="评级按表 2.3~2.5 与图 2.2、2.3 即时计算，只做展示，不改写反应的评估等级；正式综合结论需在 HAZOP 与投料分析完成后给出。"
      />

      {canUpdate && (
        <Card size="small" style={{ marginBottom: 16 }} styles={{ body: { padding: 12 } }}>
          <Space size={12} wrap align="center">
            <Upload
              accept=".pdf"
              showUploadList={false}
              maxCount={1}
              disabled={parsing}
              beforeUpload={(file) => {
                void handleParseReport(file)
                return false
              }}
            >
              <Button icon={<UploadOutlined />} loading={parsing}>
                上传放热报告 PDF 自动识别
              </Button>
            </Upload>
            <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>
              {parsing ? '正在识别报告（约 30~60 秒）…' : '识别后自动填充下面 8 个参数，仍可手工修正'}
            </span>
          </Space>
        </Card>
      )}

      {result?.mtsr_over_mtt && (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 16 }}
          title="MTSR 超过 MTT，存在冲料（二次反应）风险"
          description="按 GB/T 42300-2022 图 2.3：MTSR > MTT 说明体系可能因溶剂汽化或二次分解发生物料喷出。此时若 MTSR < TD24 为 2~3 级；若 MTT ≤ TD24 ≤ MTSR 则为 4 级；若 TD24 < MTT 则为 5 级。请按下方评级核对冷却与加料条件。"
        />
      )}

      <Card
        size="small"
        style={{ marginBottom: 12 }}
        title="免于量热测试"
        extra={
          canUpdate ? (
            <Button type="link" size="small" onClick={openWaiver} disabled={savingWaiver}>
              设置
            </Button>
          ) : null
        }
      >
        <Typography.Text type={waived ? undefined : 'secondary'}>
          {waived
            ? `已标记免于量热测试：${waiveReason || '（未填理由）'}`
            : '低热风险步骤可不做量热测试；勾选后报告会写明理由，而不是留空。'}
        </Typography.Text>
      </Card>

      {result && result.has_params ? (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <span style={{ fontSize: 13, color: 'var(--text-tertiary)' }}>
              风险矩阵结论：
              <Tag color={matrixGrade === 'unknown' ? 'default' : undefined} style={{ marginLeft: 6 }}>
                {matrixGrade === 'unknown' && (result.ratings ?? []).find((r) => r.key === 'matrix')?.level == null
                  ? '参数不足，未形成结论'
                  : SA_GRADE_LABELS[matrixGrade]}
              </Tag>
            </span>
            <Button size="small" icon={<ReloadOutlined />} onClick={handleRecompute} loading={pending}>
              重新计算
            </Button>
          </div>

          <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
            {(result.ratings ?? []).map((item) => (
              <Col xs={24} sm={12} lg={8} xxl={4} key={item.key} style={{ minWidth: 0 }}>
                <RatingCard item={item} />
              </Col>
            ))}
          </Row>

          {(result.missing ?? []).length > 0 && (
            <div style={{ fontSize: 12, color: 'var(--text-tertiary)', marginBottom: 16 }}>
              尚未录入：{(result.missing ?? []).join('、')}
            </div>
          )}
        </>
      ) : (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          title="尚未录入放热参数，无法评级"
          description="在下方填入八个参数并保存后，这里会显示物质分解热、失控严重度、失控可能性、风险矩阵与工艺危险度五项评级。"
        />
      )}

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
          report_page: saved?.report_page ?? '',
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
            <Form.Item
              name="report_page"
              label="报告页码"
              extra="填了会写进报告表4「评估报告页码」列，方便评审回查原始数据"
            >
              <Input placeholder="例如：第23、25页" />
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
              保存参数并重算评级
            </Button>
          </Space>
        )}
      </Form>
      <Modal
        title="免于量热测试"
        open={waiverOpen}
        onCancel={() => setWaiverOpen(false)}
        onOk={() => void submitWaiver()}
        okText="保存"
        cancelText="取消"
        confirmLoading={savingWaiver}
        destroyOnHidden
      >
        <Form form={waiverForm} layout="vertical">
          <Form.Item name="waived" label="是否免于量热测试" valuePropName="checked">
            <Switch />
          </Form.Item>
          <Form.Item
            name="reason"
            label="理由（报告里会引用）"
            extra="例如：常压回流、无强放热基团参与、无累积效应，经工艺风险评估为低热风险"
          >
            <Input.TextArea rows={3} maxLength={300} />
          </Form.Item>
        </Form>
      </Modal>

    </div>
  )
}