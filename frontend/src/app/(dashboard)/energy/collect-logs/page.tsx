'use client'

import { formatError } from '@/lib/errors'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button } from 'antd'
import { ThunderboltOutlined } from '@ant-design/icons'
import { useEnergyStore } from '@/stores/energy'
import { useAppError } from '@/components/common/AppErrorProvider'
import { CollectLogTable, CollectLogDetailDrawer } from '@/components/energy'
import { getCollectLogs, triggerCollect } from '@/actions/energy'
import type { PlatformCollectResult } from '@/types/energy'
import { PageContainer, PageHeader } from '@/components/ui'

type AppMessage = ReturnType<typeof useAppError>['message']

function reportCollectResult(
  message: AppMessage,
  results: Record<string, PlatformCollectResult> | undefined
) {
  const entries = Object.entries(results || {})
  if (entries.length === 0) {
    message.warning('没有可用的采集平台')
    return
  }
  const failed = entries.filter(([, r]) => r.status === 'failed')
  const partiallyFailed = entries.filter(([, r]) => r.status === 'partial')
  const noDevices = entries.every(([, r]) => r.device_count === 0)

  if (noDevices) {
    message.warning('没有启用的采集设备，请先在数据源配置中启用')
    return
  }
  if (failed.length === entries.length) {
    message.error(`全部 ${failed.length} 个平台采集失败，请查看采集日志排查原因。`)
    return
  }
  if (failed.length > 0 || partiallyFailed.length > 0) {
    message.warning('部分平台采集未完全成功，请查看采集日志')
    return
  }
  message.success('采集完成')
}

export default function CollectLogsPage() {
  const { message } = useAppError()
  const {
    logFilters,
    collectLogDrawerOpen,
    collectLogDrawerId,
    closeCollectLogDrawer,
  } = useEnergyStore()

  const [triggerLoading, setTriggerLoading] = useState(false)

  const { data: queryData, isLoading, refetch } = useQuery({
    queryKey: ['collect-logs', logFilters],
    queryFn: () => getCollectLogs(logFilters),
  })

  const data = queryData || {
    items: [],
    total: 0,
    page: 1,
    page_size: 10,
  }

  const handleTriggerCollect = async () => {
    setTriggerLoading(true)
    try {
      const result = await triggerCollect()
      reportCollectResult(message, result)
      void refetch()
    } catch (error) {
      message.error(formatError(error, '触发采集失败'))
    } finally {
      setTriggerLoading(false)
    }
  }

  const handleRetry = async (platformCode: string) => {
    try {
      const result = await triggerCollect(platformCode)
      reportCollectResult(message, result)
      void refetch()
    } catch (error) {
      message.error(formatError(error, '触发重试失败'))
    }
  }

  return (
    <PageContainer variant="list">
      <PageHeader
        title="采集日志"
        actions={
          <Button
            type="primary"
            icon={<ThunderboltOutlined />}
            loading={triggerLoading}
            onClick={handleTriggerCollect}
          >
            立即采集
          </Button>
        }
      />

      <CollectLogTable
        data={data.items}
        loading={isLoading}
        total={data.total}
        onRefresh={() => void refetch()}
        onRetry={handleRetry}
      />

      {collectLogDrawerId && (
        <CollectLogDetailDrawer
          open={collectLogDrawerOpen}
          logId={collectLogDrawerId}
          onClose={closeCollectLogDrawer}
        />
      )}
    </PageContainer>
  )
}
