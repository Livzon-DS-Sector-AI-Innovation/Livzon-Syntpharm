'use client'

import { useState, useTransition } from 'react'
import { Alert, Button, Space, Tag, Typography } from 'antd'

import { triggerExcelToFeishuSync, triggerFeishuToInboundSync } from '@/actions/warehouse'
import { ErrorAlert } from '@/components/common/ErrorAlert'
import { usePermission } from '@/hooks/usePermission'
import { PERM } from '@/lib/permissions/codes'
import type { InboundSyncLog } from '@/types/warehouse'

const { Text } = Typography

const STATUS_META: Record<string, { color: string; label: string }> = {
  running: { color: 'processing', label: '同步中' },
  success: { color: 'success', label: '成功' },
  failed: { color: 'error', label: '失败' },
}

interface InboundSyncBarProps {
  lastLog: InboundSyncLog | null
  direction: 'excel_to_feishu' | 'feishu_to_inbound'
  description: string
}

export function InboundSyncBar({ lastLog, direction, description }: InboundSyncBarProps) {
  const { can, loading } = usePermission()
  const [pending, startTransition] = useTransition()
  const [message, setMessage] = useState<
    { type: 'success'; text: string } | { type: 'error'; error: unknown } | null
  >(null)

  const status = lastLog ? (STATUS_META[lastLog.status] ?? { color: 'default', label: lastLog.status }) : null
  const canSubmit = can(PERM.warehouseInboundSubmit)

  const onSync = () => {
    setMessage(null)
    startTransition(async () => {
      try {
        const response =
          direction === 'excel_to_feishu'
            ? await triggerExcelToFeishuSync()
            : await triggerFeishuToInboundSync()
        if (response.code >= 400) {
          setMessage({ type: 'error', error: response })
          return
        }
        setMessage({ type: 'success', text: '同步任务已提交，页面稍后自动显示最新结果' })
      } catch (err) {
        setMessage({ type: 'error', error: err })
      }
    })
  }

  return (
    <div className="rounded-xl border border-[var(--color-hairline)] bg-white px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Space size={10} wrap>
          <Text className="text-[14px] text-[var(--color-charcoal)]">{description}</Text>
          {status ? <Tag color={status.color}>{status.label}</Tag> : <Tag>暂无同步记录</Tag>}
          {lastLog?.started_at ? (
            <Text className="text-[12px] text-[var(--color-steel)]">
              最近同步 {new Date(lastLog.started_at).toLocaleString('zh-CN')}
              ，新增 {lastLog.inserted_count} / 更新 {lastLog.updated_count} / 跳过 {lastLog.skipped_count}
            </Text>
          ) : null}
        </Space>
        {!loading && canSubmit ? (
          <Button type="primary" loading={pending} onClick={onSync}>
            {direction === 'excel_to_feishu' ? '立即同步到飞书' : '立即同步入库'}
          </Button>
        ) : null}
      </div>
      {lastLog?.status === 'failed' && lastLog.error_message ? (
        <Alert
          className="mt-3"
          type="error"
          showIcon
          message="最近一次同步失败"
          description={lastLog.error_message}
        />
      ) : null}
      {message?.type === 'success' ? (
        <Alert className="mt-3" type="success" showIcon message={message.text} />
      ) : null}
      {message?.type === 'error' ? (
        <ErrorAlert className="mt-3" error={message.error} title="同步提交失败" />
      ) : null}
    </div>
  )
}