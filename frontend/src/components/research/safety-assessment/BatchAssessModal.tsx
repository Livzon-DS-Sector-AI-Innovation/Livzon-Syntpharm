'use client'

/**
 * 项目级批量评估弹窗。
 *
 * 一次提交全部步骤（每步仍是独立 run + job），每行通过 usePollingJob 轮询进度，
 * 全部结束后刷新项目页。
 */

import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Alert, Button, Modal, Space, Table, Tag, Typography } from 'antd'
import { runProjectBatchAssessAction } from '@/actions/research/safety-assessment'
import { fetchSaAssessmentJobForPolling } from '@/lib/api/client/research/safety-assessment'
import { usePollingJob } from '@/hooks/usePollingJob'
import { queryKeys } from '@/lib/query/keys'
import type { SaBatchAssessItem } from '@/types/research/safety-assessment'

interface BatchAssessModalProps {
  open: boolean
  onClose: () => void
  projectId: string
  /** 全部步骤跑完后回调（父组件刷新页面） */
  onFinished: () => void
}

type RowStatus = 'waiting' | 'running' | 'succeeded' | 'failed'

const STATUS_TAG: Record<RowStatus, { color: string; text: string }> = {
  waiting: { color: 'default', text: '排队中' },
  running: { color: 'processing', text: '运行中' },
  succeeded: { color: 'success', text: '已完成' },
  failed: { color: 'error', text: '失败' },
}

function BatchRowProgress({ row, onFinished }: { row: SaBatchAssessItem; onFinished: () => void }) {
  const runId = row.run_id ?? null
  const [startedAt] = useState(() => Date.now())
  const handledRef = useRef(false)
  const job = usePollingJob<{ stage: string | null; grade: string | null }>({
    jobId: runId,
    startedAt: runId ? startedAt : null,
    queryKey: queryKeys.researchSafetyAssessmentJob(runId),
    fetchJob: fetchSaAssessmentJobForPolling,
    pollIntervalMs: 3000,
    timeoutMs: 180_000,
  })

  useEffect(() => {
    if (!runId || handledRef.current) return
    if (job.phase === 'done' || job.phase === 'failed' || job.phase === 'timeout' || job.phase === 'unavailable') {
      handledRef.current = true
      onFinished()
    }
  }, [runId, job.phase, onFinished])

  let status: RowStatus
  let detail: string | null = null
  if (!runId) {
    status = row.error ? 'failed' : 'waiting'
    detail = row.error ?? null
  } else if (job.phase === 'done') {
    status = 'succeeded'
    detail = job.result?.stage ?? null
  } else if (job.phase === 'failed') {
    status = 'failed'
    detail = job.errorMessage ?? '评估失败'
  } else if (job.phase === 'unavailable') {
    status = 'failed'
    detail = '任务状态已丢失'
  } else if (job.phase === 'timeout') {
    status = 'running'
    detail = '仍在后台运行'
  } else {
    status = 'running'
    detail = job.result?.stage ?? null
  }

  return (
    <Space size={6}>
      <Tag color={STATUS_TAG[status].color}>{STATUS_TAG[status].text}</Tag>
      <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>{detail ?? '—'}</span>
    </Space>
  )
}

export function BatchAssessModal({ open, onClose, projectId, onFinished }: BatchAssessModalProps) {
  const batchQuery = useQuery({
    queryKey: queryKeys.researchSafetyBatchAssess(projectId),
    queryFn: async () => {
      const result = await runProjectBatchAssessAction(projectId)
      if (!result.ok) throw new Error(result.message)
      return result.items
    },
    enabled: open,
    staleTime: 0,
    retry: false,
  })
  const rows = batchQuery.data ?? []

  return (
    <Modal
      open={open}
      title="批量评估"
      onCancel={onClose}
      footer={
        <Space>
          <Button onClick={onClose}>关闭</Button>
          <Button type="primary" onClick={() => void batchQuery.refetch()} loading={batchQuery.isFetching}>
            重新提交
          </Button>
        </Space>
      }
      destroyOnHidden
      width={720}
    >
      <Typography.Paragraph type="secondary" style={{ marginBottom: 12 }}>
        逐步提交全部反应步骤（每步独立运行，已有运行中的会复用）；失败会自动重试一次。
      </Typography.Paragraph>
      {batchQuery.isError && (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 12 }}
          message="批量评估提交失败"
          description={batchQuery.error instanceof Error ? batchQuery.error.message : '请稍后重试'}
        />
      )}
      <Table<SaBatchAssessItem>
        size="small"
        rowKey="reaction_id"
        dataSource={rows}
        loading={batchQuery.isFetching}
        pagination={false}
        columns={[
          { title: '步骤', dataIndex: 'step_name', width: 180 },
          {
            title: '状态 / 当前阶段',
            render: (_: unknown, row: SaBatchAssessItem) => (
              <BatchRowProgress key={row.run_id ?? row.reaction_id} row={row} onFinished={onFinished} />
            ),
          },
        ]}
      />
    </Modal>
  )
}
