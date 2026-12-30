'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Alert, Button, Card, Space, Typography } from 'antd'
import { ThunderboltOutlined } from '@ant-design/icons'

import { extractProcessAction } from '@/actions/research/safety-assessment'
import { useAppError } from '@/components/common/AppErrorProvider'
import { fetchSaBackgroundJob } from '@/lib/api/client/research/safety-assessment'
import { usePollingJob } from '@/hooks/usePollingJob'
import { queryKeys } from '@/lib/query/keys'
import type { SaReactionDetail } from '@/types/research/safety-assessment'

interface ProcessPanelProps {
  reaction: SaReactionDetail
  canUpdate: boolean
}

/**
 * 工艺页签：展示工艺描述，并提供「AI 提取溶剂/催化剂/试剂」。
 *
 * 提取在后端异步执行（LLM 耗时不可控），提交后由 usePollingJob 轮询任务状态，
 * 完成后刷新页面数据。
 */
export function ProcessPanel({ reaction, canUpdate }: ProcessPanelProps) {
  const { message } = useAppError()
  const router = useRouter()
  const [jobId, setJobId] = useState<string | null>(null)
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const handledRef = useRef<string | null>(null)

  const extractJob = usePollingJob<{ added?: number; skipped?: number }>({
    jobId,
    startedAt,
    queryKey: queryKeys.researchSafetyBackgroundJob('process-extract', jobId),
    fetchJob: (id) => fetchSaBackgroundJob<{ added?: number; skipped?: number }>(id),
    pollIntervalMs: 5000,
    timeoutMs: 300_000,
  })

  useEffect(() => {
    if (!jobId || handledRef.current === jobId) return
    if (extractJob.phase === 'done') {
      handledRef.current = jobId
      const added = extractJob.result?.added
      message.success(
        typeof added === 'number' ? `已提取并新增 ${added} 条物料` : '工艺描述提取已完成，请到「物料」页签核对',
      )
      router.refresh()
    } else if (extractJob.phase === 'failed') {
      handledRef.current = jobId
      message.error(`工艺描述提取失败：${extractJob.errorMessage ?? '请稍后重试'}`)
    } else if (extractJob.phase === 'unavailable') {
      handledRef.current = jobId
      message.error('提取任务状态已丢失，请重新发起')
    } else if (extractJob.phase === 'timeout') {
      handledRef.current = jobId
      message.warning('提取耗时较长，请稍后到「物料」页签查看结果')
    }
  }, [jobId, extractJob.phase, extractJob.result, extractJob.errorMessage, message, router])

  const pending = submitting || extractJob.phase === 'running'
  const added = extractJob.phase === 'done' ? (extractJob.result?.added ?? null) : null

  const description = (reaction.process_description ?? '').trim()
  const baseline = reaction.materials?.length ?? 0

  async function handleExtract() {
    setSubmitting(true)
    try {
      const result = await extractProcessAction(reaction.id)
      if (!result.ok) {
        message.error(result.message ?? '工艺描述提取失败')
        return
      }
      message.info(result.message ?? '已提交提取')
      if (!result.jobId) {
        router.refresh()
        return
      }
      handledRef.current = null
      setJobId(result.jobId)
      setStartedAt(Date.now())
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Space orientation="vertical" size={16} style={{ width: '100%' }}>
      <Card size="small" title="工艺描述" styles={{ body: { padding: 16 } }}>
        {description ? (
          <div style={{ whiteSpace: 'pre-wrap', fontSize: 13, lineHeight: 1.8 }}>{description}</div>
        ) : (
          <Alert
            type="warning"
            showIcon
            title="还没有工艺描述"
            description="可在「概览」页签填写，或在「文件」页签上传 .docx 自动抽取正文，然后回到这里提取物质。"
          />
        )}
      </Card>

      <Card size="small" title="AI 提取物质" styles={{ body: { padding: 16 } }}>
        <Space orientation="vertical" size={12} style={{ width: '100%' }}>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            从上面的工艺描述里识别溶剂、催化剂、试剂，按角色追加到「物料」页签。
            只追加、不覆盖人工录入的条目；同一角色同名物质不会重复写入。
          </Typography.Text>

          <Space>
            <Button
              type="primary"
              icon={<ThunderboltOutlined />}
              onClick={handleExtract}
              loading={pending}
              disabled={!canUpdate || !description}
            >
              AI 提取物质
            </Button>
            <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>
              {description ? `当前物料 ${baseline} 条 · 提取通常需要 1~3 分钟` : '需要先有工艺描述'}
            </span>
          </Space>

          {added !== null && (
            <Alert
              type="success"
              showIcon
              title={`已新增 ${added} 条物料`}
              description="请切到「物料」页签核对角色与名称；识别不准的条目可直接删除。"
            />
          )}

          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            说明：工序步骤表与三废推断属于后续阶段，本页暂不包含。
          </Typography.Text>
        </Space>
      </Card>
    </Space>
  )
}