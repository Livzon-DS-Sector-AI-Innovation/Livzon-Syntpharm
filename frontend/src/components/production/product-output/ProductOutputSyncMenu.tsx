'use client'

import { useCallback, useEffect, useState } from 'react'
import { Button, Dropdown, Modal, Space } from 'antd'
import { CloudSyncOutlined } from '@ant-design/icons'
import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import { fetchPreviewPush, fetchPreviewPull, fetchUndoLastSync } from '@/actions/product-sync'
import { pushToFeishu, pullFromFeishu } from '@/actions/product-output'
import {
  fetchPreviewPullJobState,
  fetchPreviewPushJobState,
  fetchPullJobState,
  fetchPushJobState,
} from '@/lib/api/client/product-output'
import { usePollingJob, type PollingJobState } from '@/hooks/usePollingJob'
import { queryKeys } from '@/lib/query/keys'
import { ProductSyncConfig } from '@/components/production/product'
import type { components } from '@/types/generated/schema'

interface Props {
  productId: string
  /** 任一同步动作成功后由调用方刷新列表 */
  onSynced: () => void
}

type SyncJobKind = 'push' | 'pull' | 'preview-push' | 'preview-pull'
type S = components['schemas']
type SyncJobResult = S['SyncResult'] | S['PreviewPushResponse'] | S['PreviewPullResponse']

interface ActiveJob {
  kind: SyncJobKind
  id: string
  startedAt: number
}

/**
 * 飞书同步入口（保留 Dropdown 与 ProductSyncConfig 双入口，决策 6）。
 *
 * 同步动作耗时可能超过 HTTP 请求预算，后端已改为异步任务：提交拿 job_id 后
 * 用 usePollingJob 轮询结果，文案与迁移前保持一致。
 */
export function ProductOutputSyncMenu({ productId, onSynced }: Props) {
  const { message } = useAppError()
  const [activeJob, setActiveJob] = useState<ActiveJob | null>(null)

  const job = usePollingJob<SyncJobResult>({
    jobId: activeJob?.id ?? null,
    startedAt: activeJob?.startedAt ?? null,
    queryKey: queryKeys.productOutputSyncJob(activeJob?.kind ?? 'idle', activeJob?.id ?? null),
    fetchJob: async (jobId): Promise<PollingJobState<SyncJobResult>> => {
      const kind = activeJob?.kind ?? 'push'
      if (kind === 'preview-push') return fetchPreviewPushJobState(productId, jobId)
      if (kind === 'preview-pull') return fetchPreviewPullJobState(productId, jobId)
      if (kind === 'pull') return fetchPullJobState(productId, jobId)
      return fetchPushJobState(productId, jobId)
    },
  })

  const handlePushToFeishu = useCallback(async () => {
    try {
      const jobId = await pushToFeishu(productId)
      setActiveJob({ kind: 'push', id: jobId, startedAt: Date.now() })
    } catch (err) {
      message.error(formatError(err, '推送失败'))
    }
  }, [productId, message])

  const handlePullFromFeishu = useCallback(async () => {
    try {
      const jobId = await pullFromFeishu(productId)
      setActiveJob({ kind: 'pull', id: jobId, startedAt: Date.now() })
    } catch (err) {
      message.error(formatError(err, '拉取失败'))
    }
  }, [productId, message])

  const handlePreviewPush = async () => {
    try {
      const jobId = await fetchPreviewPush(productId)
      setActiveJob({ kind: 'preview-push', id: jobId, startedAt: Date.now() })
    } catch (err) {
      message.error(formatError(err, '预览失败'))
    }
  }

  const handlePreviewPull = async () => {
    try {
      const jobId = await fetchPreviewPull(productId)
      setActiveJob({ kind: 'preview-pull', id: jobId, startedAt: Date.now() })
    } catch (err) {
      message.error(formatError(err, '预览失败'))
    }
  }

  const handleUndoLastSync = async () => {
    Modal.confirm({
      title: '确认撤销',
      content: '确定要撤销上次同步操作吗？此操作不可恢复。',
      onOk: async () => {
        try {
          const data = await fetchUndoLastSync(productId)
          message.success(data.message || '撤销成功')
          onSynced()
        } catch (err) {
          message.error(formatError(err, '撤销失败'))
        }
      },
    })
  }

  useEffect(() => {
    if (!activeJob) return
    const { kind } = activeJob
    const finish = () => {
      setActiveJob(null)
    }

    if (job.phase === 'done') {
      const result = job.result
      finish()
      if (kind === 'preview-push' && result && 'to_create' in result) {
        const preview = result as S['PreviewPushResponse']
        Modal.info({
          title: '推送预览',
          content: (
            <div>
              <p>新增：{(preview.to_create ?? []).length} 条</p>
              <p>更新：{(preview.to_update ?? []).length} 条</p>
              <p>跳过：{(preview.to_skip ?? []).length} 条</p>
            </div>
          ),
          onOk: () => handlePushToFeishu(),
        })
      } else if (kind === 'preview-pull' && result && 'to_create' in result) {
        const preview = result as S['PreviewPullResponse']
        Modal.info({
          title: '拉取预览',
          content: (
            <div>
              <p>新增：{(preview.to_create ?? []).length} 条</p>
              <p>更新：{(preview.to_update ?? []).length} 条</p>
            </div>
          ),
          onOk: () => handlePullFromFeishu(),
        })
      } else {
        const syncResult = result as S['SyncResult'] | null
        message.success(syncResult?.message || (kind === 'push' ? '推送成功' : '拉取成功'))
        onSynced()
      }
    } else if (job.phase === 'failed') {
      finish()
      message.error(job.errorMessage || (kind === 'push' ? '推送失败' : '拉取失败'))
    } else if (job.phase === 'timeout') {
      finish()
      message.warning('同步任务执行超时，请稍后刷新列表确认结果')
    } else if (job.phase === 'unavailable') {
      finish()
      message.warning('查不到同步任务状态（服务可能已重启），请刷新列表确认结果')
    }
  }, [activeJob, job.phase, job.result, job.errorMessage, message, onSynced, handlePullFromFeishu, handlePushToFeishu])

  return (
    <Space>
      <Dropdown
        menu={{
          items: [
            { key: 'preview_push', label: '预览推送', onClick: handlePreviewPush },
            { key: 'push', label: '仅推送（平台 → 飞书）', onClick: handlePushToFeishu },
            { type: 'divider' },
            { key: 'preview_pull', label: '预览拉取', onClick: handlePreviewPull },
            { key: 'pull', label: '仅拉取（飞书 → 平台）', onClick: handlePullFromFeishu },
            { type: 'divider' },
            { key: 'undo', label: '撤销上次同步', onClick: handleUndoLastSync, danger: true },
          ],
        }}
      >
        <Button icon={<CloudSyncOutlined />} loading={activeJob !== null}>
          飞书同步
        </Button>
      </Dropdown>
      <ProductSyncConfig productId={productId} onSynced={onSynced} />
    </Space>
  )
}
