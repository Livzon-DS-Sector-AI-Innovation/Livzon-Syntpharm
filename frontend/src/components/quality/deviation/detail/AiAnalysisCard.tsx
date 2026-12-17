'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import { useCallback, useEffect,
  useMemo,
  useRef,
  useState } from 'react'
import {
  Button,
  Empty,
  Input,
  Select,
  Space,
} from 'antd'
import { FormOutlined, HistoryOutlined } from '@ant-design/icons'
import { StatusBadge } from '@/components/ui'
import {
  completeDeviationAiAnalysis,
  getDeviationJobStatus,
  startDeviationAiAnalysis,
} from '@/actions/quality'
import type {
  DeviationAiAnalysisData,
  DeviationInvestigationPrefill,
  DeviationJobState,
  DeviationLedgerDetail,
} from '@/types/quality'
import { usePollingJob } from '@/hooks/usePollingJob'
import { unwrapResponse } from '@/lib/api/envelope'
import { queryKeys } from '@/lib/query/keys'
import { AiAnalysisHistoryDrawer } from './AiAnalysisHistoryDrawer'
import { AiAnalysisProgress } from './AiAnalysisProgress'
import { ANALYSIS_FINISH_HOLD_MS, ANALYSIS_TICK_INTERVAL_MS, progressFromElapsed } from './aiAnalysisProgress'
import { buildInvestigationPrefill } from './aiPrefill'
import { SectionCard } from './SectionCard'

interface AiAnalysisCardProps {
  ledger: DeviationLedgerDetail
  onUpdated: (ledger: DeviationLedgerDetail) => void
  /** 把当前 AI 结果带入调查表单（只填不提交）；调查节点之外不传 */
  onFillInvestigation?: (prefill: DeviationInvestigationPrefill) => void
}

type Draft = Pick<DeviationAiAnalysisData, 'description' | 'reason' | 'risk_assessment' | 'capa_suggestion'>

/**
 * 一次分析过程的状态机：
 * - `running`：过程区 + 心跳计时，进度封顶 90%
 * - `finishing`：进度定格 100%，短暂展示后切换结果
 * - `failed`：进度冻结、显示失败原因，可重试或收起（草稿保持分析前的值）
 */
interface AnalysisRun {
  startedAt: number
  phase: 'running' | 'finishing' | 'failed'
  error?: string
}

const EMPTY_DRAFT: Draft = { description: '', reason: '', risk_assessment: '', capa_suggestion: '' }

const FIELDS: { key: keyof Draft; label: string; rows: number; placeholder: string }[] = [
  { key: 'description', label: '偏差描述（AI 结构化）', rows: 3, placeholder: 'AI 生成，可人工修改' },
  { key: 'reason', label: '可能原因', rows: 3, placeholder: 'AI 生成，可人工修改' },
  { key: 'risk_assessment', label: '风险评估', rows: 3, placeholder: 'AI 生成，可人工修改' },
  { key: 'capa_suggestion', label: '提出 CAPA', rows: 3, placeholder: 'AI 生成，可人工修改' },
]

/**
 * AI 智能分析：除「已关闭 / 已取消」外任意节点都可生成 / 重新分析 → 人工校对 → 保存结果
 * （只保存，不流转；流程由提交调查报告驱动）。
 * 调查表单可打开时额外提供「一键填写调查报告」：只把结果带入表单空白项，不提交。
 *
 * 分析期间（后端异步任务最长约 180 秒）卡片内容区整体替换为过程区：阶段文案闪烁 + 进度条 + 已耗时。
 */
export function AiAnalysisCard({ ledger, onUpdated, onFillInvestigation }: AiAnalysisCardProps) {
  const { message } = useAppError()
  // 已保存结果的指纹：外部刷新（保存成功 / 重新拉取详情）后草稿自动回落到最新保存值
  const savedDraft = useMemo(() => toDraft(ledger.ai_analysis), [ledger.ai_analysis])
  const savedKey = useMemo(() => JSON.stringify(savedDraft), [savedDraft])
  const [edit, setEdit] = useState<{ key: string; draft: Draft }>(() => ({ key: savedKey, draft: savedDraft }))
  const [busy, setBusy] = useState<'save' | null>(null)
  const [run, setRun] = useState<AnalysisRun | null>(null)
  // 已提交的后台任务：交给 usePollingJob 统一轮询（不在组件内手写定时器）
  const [activeJob, setActiveJob] = useState<{ id: string; startedAt: number } | null>(null)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [analysisType, setAnalysisType] = useState<string>(
    ledger.ai_analysis?.analysis_type || ledger.default_analysis_type || 'logic',
  )
  // 「100% 定格」定时器：卸载时清理，避免卸载后写状态
  const finishTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const draft = edit.key === savedKey ? edit.draft : savedDraft
  const updateDraft = useCallback((next: Draft) => setEdit({ key: savedKey, draft: next }), [savedKey])

  // 只有分析进行中才需要心跳；其余状态停表，进度与秒数随之冻结
  const now = useTick(run?.phase === 'running' ? ANALYSIS_TICK_INTERVAL_MS : null)
  const elapsedMs = run ? Math.max(0, now - run.startedAt) : 0
  // 完成前永远不到 100%：90% 封顶，任务返回后由 finishing 态显式置满
  const percent = !run ? 0 : run.phase === 'finishing' ? 100 : progressFromElapsed(elapsedMs)

  useEffect(() => {
    return () => {
      if (finishTimer.current) {
        clearTimeout(finishTimer.current)
        finishTimer.current = null
      }
    }
  }, [])

  const job = usePollingJob<DeviationJobState['result']>({
    jobId: activeJob?.id ?? null,
    startedAt: activeJob?.startedAt ?? null,
    queryKey: queryKeys.deviationAiAnalysisJob(activeJob?.id ?? ''),
    pollIntervalMs: JOB_POLL_INTERVAL_MS,
    timeoutMs: JOB_POLL_TIMEOUT_MS,
    fetchJob: async (jobId) => {
      const state = unwrapResponse<DeviationJobState>(await getDeviationJobStatus(jobId))
      return {
        job_id: state.job_id,
        status: state.status,
        result: state.result ?? null,
        error: state.error ?? null,
      }
    },
  })

  // 轮询终态只处理一次：phase 停留在终态时不能反复覆盖用户已编辑的草稿。
  // 终态由异步任务返回驱动，按 React Compiler 规则不在 effect 体内直接 setState，
  // 统一投递到下一个宏任务处理。
  const handledJobId = useRef<string | null>(null)
  useEffect(() => {
    if (!activeJob || handledJobId.current === activeJob.id) return
    if (job.phase === 'running') return

    const jobId = activeJob.id
    const timer = setTimeout(() => {
      if (job.phase === 'done') {
        handledJobId.current = jobId
        const aiAnalysis = pickAiAnalysis(job.result)
        // 先定格 100% 再切结果：避免进度条刚满、区域就整块消失
        setRun((prev) => (prev ? { ...prev, phase: 'finishing' } : prev))
        finishTimer.current = setTimeout(() => {
          finishTimer.current = null
          // 只更新本地草稿：AI 结果需人工校对后保存，刷新页面仍显示上一次保存的结果
          updateDraft(toDraft(aiAnalysis))
          message.success('AI 分析已生成，请校对后保存')
          setRun(null)
          setActiveJob(null)
        }, ANALYSIS_FINISH_HOLD_MS)
        return
      }

      handledJobId.current = jobId
      setActiveJob(null)
      const errorText =
        job.phase === 'failed'
          ? job.errorMessage ?? job.error?.message ?? 'AI 分析失败'
          : // timeout / unavailable：任务可能仍在后台，保留原文案语义
            '等待分析结果超时，任务可能仍在后台运行，可重试或稍后重新进入详情页查看'
      setRun((prev) => (prev ? { ...prev, phase: 'failed', error: errorText } : prev))
    }, 0)

    return () => clearTimeout(timer)
  }, [activeJob, job.phase, job.result, job.errorMessage, job.error, message, updateDraft])

  // 后端 allowed_actions 已放开到除「已关闭 / 已取消」外全部节点；人员限上报人 / 调查人 / 超管
  const canAnalyze = (ledger.allowed_actions ?? []).includes('analyze')
  // 可分析即意味着可编辑与保存：状态与人员门禁统一由后端单一真源决定
  const editable = canAnalyze
  // 调查表单可打开时（待 AI 分析 / 待调查 / 退回调查）才提供「一键填写调查报告」
  const canInvestigate = (ledger.allowed_actions ?? []).includes('investigate')
  const hasContent = Object.values(draft).some((value) => value.trim().length > 0)
  const dirty = JSON.stringify(draft) !== savedKey
  // 过程区在失败态仍占位（显示原因与出口），但按钮只在真正跑着时上锁
  const analyzing = run !== null
  const running = run?.phase === 'running' || run?.phase === 'finishing'

  const handleGenerate = async () => {
    // 进行中（含定格）不重复提交；失败态允许「重试」
    if (run?.phase === 'running' || run?.phase === 'finishing') return

    const startedAt = Date.now()
    setRun({ startedAt, phase: 'running' })
    const fail = (error: string) => setRun((prev) => (prev ? { ...prev, phase: 'failed', error } : prev))

    try {
      const submitted = await startDeviationAiAnalysis(ledger.id, analysisType)
      if (submitted.code !== 200 || !submitted.data) {
        fail(submitted.message || '提交 AI 分析任务失败')
        return
      }
      // 提交成功后交给 usePollingJob 轮询，终态在 effect 里统一处理
      handledJobId.current = null
      setActiveJob({ id: submitted.data.job_id, startedAt })
    } catch (error) {
      // 网络/Server Action 异常只给中文兜底文案，原始错误留在控制台便于排查
      console.error('deviation ai analysis failed', error)
      fail('AI 分析请求失败，请稍后重试')
    }
  }

  const handleSave = async () => {
    setBusy('save')
    const result = await completeDeviationAiAnalysis(ledger.id, {
      ai_analysis: { ...draft },
      analysis_type: analysisType,
    })
    setBusy(null)
    if (result.code === 200 && result.data) {
      onUpdated(result.data)
      message.success('分析结果已保存')
    } else {
      message.error(formatError(result))
    }
  }

  /** 一键填写：把当前 AI 结果（含未保存的本次生成）带给调查表单，只填不提交 */
  const handleFill = () => {
    if (!onFillInvestigation) return
    const prefill = buildInvestigationPrefill(draft)
    if (!prefill) {
      message.warning('当前没有可带入的 AI 分析内容')
      return
    }
    onFillInvestigation(prefill)
  }

  return (
    <SectionCard
      section="ai-analysis"
      ledger={ledger}
      badge={
        run?.phase === 'failed' ? (
          <StatusBadge tone="error">AI 分析失败</StatusBadge>
        ) : running ? (
          <StatusBadge tone="info">AI 分析中</StatusBadge>
        ) : dirty ? (
          <StatusBadge tone="warning">有未保存的修改</StatusBadge>
        ) : null
      }
      extra={
        <Space wrap size={4}>
          <Select
            size="small"
            style={{ width: 124 }}
            value={analysisType}
            onChange={setAnalysisType}
            disabled={!editable}
            options={[
              { value: 'logic', label: '逻辑完整性' },
              { value: 'regulation', label: '法规符合性' },
              { value: 'proofread', label: '错别字校对' },
            ]}
          />
          <Button size="small" icon={<HistoryOutlined />} onClick={() => setHistoryOpen(true)}>
            分析记录
          </Button>
          {canAnalyze && (
            <Button size="small" loading={running} disabled={running} onClick={handleGenerate}>
              {running ? '分析中…' : run?.phase === 'failed' ? '重试分析' : hasContent ? '重新分析' : '开始分析'}
            </Button>
          )}
          {editable && hasContent && (
            <Button
              type="primary"
              size="small"
              loading={busy === 'save'}
              disabled={analyzing}
              onClick={handleSave}
            >
              保存分析结果
            </Button>
          )}
          {canInvestigate && hasContent && onFillInvestigation && (
            <Button size="small" icon={<FormOutlined />} disabled={analyzing} onClick={handleFill}>
              一键填写调查报告
            </Button>
          )}
        </Space>
      }
    >
      {run ? (
        <AiAnalysisProgress
          percent={percent}
          elapsedMs={elapsedMs}
          failed={run.phase === 'failed' ? (run.error ?? 'AI 分析失败') : null}
          onRetry={handleGenerate}
          onDismiss={() => setRun(null)}
        />
      ) : !hasContent ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无分析结果" />
      ) : (
        <div className="flex flex-col gap-3">
          {ledger.ai_analysis?.model && (
            <p className="m-0 text-[length:var(--fs-caption)] text-[var(--color-stone)]">
              模型：{ledger.ai_analysis.model} · 生成时间：
              {ledger.ai_analysis.generated_at
                ? new Date(ledger.ai_analysis.generated_at).toLocaleString('zh-CN', { hour12: false })
                : '-'}
            </p>
          )}
          {FIELDS.map((field) => (
            <div key={field.key}>
              <label className="mb-1 block text-[length:var(--fs-body)] font-medium text-[var(--color-ink)]">
                {field.label}
              </label>
              {editable ? (
                <Input.TextArea
                  autoSize={{ minRows: field.rows }}
                  value={draft[field.key]}
                  placeholder={field.placeholder}
                  maxLength={4000}
                  onChange={(event) => updateDraft({ ...draft, [field.key]: event.target.value })}
                />
              ) : (
                // 只读时用正文呈现：disabled 的 textarea 按 minRows 收口，长文会被内部滚动截断
                <p className="whitespace-pre-wrap break-words text-[length:var(--fs-body)] leading-5 text-[var(--color-ink)]">
                  {draft[field.key] || '-'}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
      <AiAnalysisHistoryDrawer open={historyOpen} ledgerId={ledger.id} onClose={() => setHistoryOpen(false)} />
    </SectionCard>
  )
}

// 1.5s 轮询、约 180s 超时：模型偏慢时不误报失败，过程区可承载更长的等待
const JOB_POLL_INTERVAL_MS = 1500
const JOB_POLL_TIMEOUT_MS = 180_000

/**
 * 心跳：仅在 `intervalMs` 非空时每 `intervalMs` 刷新当前时间戳，用于驱动秒数与进度重渲染。
 * 定时器在 useEffect 的 cleanup 中清理，卸载后不会再写状态。
 */
function useTick(intervalMs: number | null): number {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (intervalMs === null) return
    const timer = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(timer)
  }, [intervalMs])

  return now
}

/** 任务返回值是通用字典（生成类型 `result?: {[key: string]: unknown} | null`），此处收窄为 AI 分析 DTO */
function pickAiAnalysis(result: DeviationJobState['result']): DeviationAiAnalysisData | null {
  if (!result || typeof result !== 'object') return null
  const analysis = (result as Record<string, unknown>).ai_analysis
  if (!analysis || typeof analysis !== 'object') return null
  return analysis as DeviationAiAnalysisData
}

function toDraft(analysis: DeviationAiAnalysisData | null | undefined): Draft {
  if (!analysis) return { ...EMPTY_DRAFT }
  return {
    description: analysis.description ?? '',
    reason: analysis.reason ?? '',
    risk_assessment: analysis.risk_assessment ?? '',
    capa_suggestion: analysis.capa_suggestion ?? '',
  }
}