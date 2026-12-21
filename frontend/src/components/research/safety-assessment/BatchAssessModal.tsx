'use client'

/**
 * 项目级批量评估弹窗。
 *
 * 一个项目常有 2~5 个步骤，之前只能进工作台逐步点「运行评估」。
 * 这里一次提交全部步骤（每步仍是独立 run + job），再逐 3 秒轮询一次显示进度，
 * 全部结束后刷新项目页。
 */

import { formatError } from '@/lib/errors'
import { useAppError } from '@/components/common/AppErrorProvider'
import { useEffect, useRef, useState } from 'react'
import { Button, Modal, Progress, Space, Table, Tag, Typography} from 'antd'
import { getAssessmentJobAction, runProjectBatchAssessAction } from '@/actions/research/safety-assessment'
import type { SaBatchAssessItem } from '@/types/research/safety-assessment'

interface BatchAssessModalProps {
  open: boolean
  onClose: () => void
  projectId: string
  /** 全部步骤跑完后回调（父组件刷新页面） */
  onFinished: () => void
}

interface RowState extends SaBatchAssessItem {
  status: 'waiting' | 'running' | 'succeeded' | 'failed'
  stage: string | null
  error: string | null
}

const POLL_INTERVAL = 3000
const POLL_LIMIT = 100

const STATUS_TAG: Record<RowState['status'], { color: string; text: string }> = {
  waiting: { color: 'default', text: '排队中' },
  running: { color: 'processing', text: '运行中' },
  succeeded: { color: 'success', text: '已完成' },
  failed: { color: 'error', text: '失败' },
}

export function BatchAssessModal({ open, onClose, projectId, onFinished }: BatchAssessModalProps) {
  const { message } = useAppError()
  const [rows, setRows] = useState<RowState[]>([])
  const [submitting, setSubmitting] = useState(false)
  const [polling, setPolling] = useState(false)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  useEffect(() => {
    if (!open) return
    void submit()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, projectId])

  async function submit() {
    setSubmitting(true)
    try {
      const result = await runProjectBatchAssessAction(projectId)
      if (!result.ok) {
        message.error(formatError(result, '操作失败'))
        return
      }
      const initial: RowState[] = result.items.map((item) => ({
        ...item,
        status: item.error ? 'failed' : item.run_id ? 'running' : 'waiting',
        stage: null,
        error: item.error,
      }))
      setRows(initial)
      if (initial.every((row) => row.status === 'failed')) {
        message.error('所有步骤都没能提交，请检查步骤数据')
        return
      }
      void poll(initial)
    } finally {
      setSubmitting(false)
    }
  }

  async function poll(current: RowState[]) {
    setPolling(true)
    try {
      let state = current
      for (let round = 0; round < POLL_LIMIT; round += 1) {
        await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL))
        if (!alive.current) return

        const pending = state.filter((row) => row.run_id && row.status !== 'succeeded' && row.status !== 'failed')
        if (pending.length === 0) break

        const next = [...state]
        for (const row of pending) {
          const job = await getAssessmentJobAction(row.run_id as string)
          if (!job) continue
          const index = next.findIndex((item) => item.reaction_id === row.reaction_id)
          if (index < 0) continue
          next[index] = {
            ...next[index],
            stage: job.stage ?? next[index].stage,
            status: job.finished ? (job.error ? 'failed' : 'succeeded') : 'running',
            error: job.error ?? null,
          }
        }
        state = next
        if (alive.current) setRows(next)
      }

      const failed = state.filter((row) => row.status === 'failed')
      if (failed.length === 0) {
        message.success('全部步骤评估完成')
      } else {
        message.warning(`${state.length - failed.length} 步完成、${failed.length} 步失败`)
      }
      onFinished()
    } finally {
      if (alive.current) setPolling(false)
    }
  }

  const finishedCount = rows.filter((row) => row.status === 'succeeded' || row.status === 'failed').length
  const percent = rows.length ? Math.round((finishedCount / rows.length) * 100) : 0

  return (
    <Modal
      open={open}
      title="批量评估"
      onCancel={onClose}
      footer={
        <Space>
          <Button onClick={onClose}>关闭</Button>
          <Button type="primary" onClick={() => void submit()} loading={submitting} disabled={polling}>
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
      <Progress percent={percent} size="small" style={{ marginBottom: 12 }} />
      <Table<RowState>
        size="small"
        rowKey="reaction_id"
        dataSource={rows}
        pagination={false}
        columns={[
          { title: '步骤', dataIndex: 'step_name', width: 180 },
          {
            title: '状态',
            dataIndex: 'status',
            width: 110,
            render: (value: RowState['status']) => (
              <Tag color={STATUS_TAG[value].color}>{STATUS_TAG[value].text}</Tag>
            ),
          },
          {
            title: '当前阶段',
            dataIndex: 'stage',
            render: (value: string | null, row: RowState) => value ?? (row.error ? row.error.slice(0, 40) : '—'),
          },
        ]}
      />
    </Modal>
  )
}