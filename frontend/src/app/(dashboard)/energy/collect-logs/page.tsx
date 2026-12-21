"use client"

import { formatError } from '@/lib/errors'





import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Select, Button } from 'antd'
import { ThunderboltOutlined } from '@ant-design/icons'
import { useEnergyStore } from '@/stores/energy'
import { useAppError } from '@/components/common/AppErrorProvider'
import { CollectLogTable, CollectLogDetailDrawer } from '@/components/energy'
import { getCollectLogs, triggerCollect } from '@/actions/energy'
import type { PlatformCollectResult } from '@/types/energy'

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
    // 平台编码与后端原始报错可能是英文，不上屏；给出可行动的中文说明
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
    setLogFilters,
    resetLogFilters,
    collectLogDrawerOpen,
    collectLogDrawerId,
    closeCollectLogDrawer,
  } = useEnergyStore()

  const [triggerLoading, setTriggerLoading] = useState(false)

  const { data: queryData, isLoading, refetch } = useQuery({
    queryKey: ['collect-logs', logFilters],
    queryFn: async () => {
      const result = await getCollectLogs(logFilters)
      return result
    },
  })

  const data = queryData || {
    items: [],
    total: 0,
    page: 1,
    page_size: 10,
  }

  const fetchData = () => {
    refetch()
  }

  const handleTriggerCollect = async () => {
    setTriggerLoading(true)
    try {
      const result = await triggerCollect()
      reportCollectResult(message, result)
      fetchData()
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
      fetchData()
    } catch (error) {
      message.error(formatError(error, '触发重试失败'))
    }
  }

  const filledInputStyle = {
    background: '#f6f5f4',
    border: 'none',
    borderRadius: 8,
    height: 36,
  }

  return (
    <div
      style={{
        padding: '28px 32px',
        maxWidth: 1280,
        minHeight: '100%',
        background: '#fafaf9',
      }}
    >
      {/* ════ 标题区 ════ */}
      <h1
        style={{
          fontSize: 28,
          fontWeight: 500,
          color: '#1a1a1a',
          margin: 0,
          letterSpacing: '-0.3px',
          lineHeight: 1.3,
        }}
      >
        采集日志
      </h1>
      <p
        style={{
          fontSize: 13,
          color: '#a4a097',
          margin: '4px 0 0',
          lineHeight: 1.5,
        }}
      >
        查看数据采集任务的执行记录与结果详情
      </p>

      {/* 渐变分割线 */}
      <div
        style={{
          height: 1,
          marginTop: 18,
          marginBottom: 20,
          background:
            'linear-gradient(to right, #5645d4 0%, #e6e0f5 40%, transparent 100%)',
        }}
      />

      {/* ════ 筛选栏 ════ */}
      <div
        style={{
          display: 'flex',
          gap: 8,
          alignItems: 'center',
          flexWrap: 'wrap',
          background: '#ffffff',
          borderRadius: 12,
          padding: '12px 18px',
          boxShadow: '0 1px 3px rgba(10, 10, 10, 0.04)',
          border: '1px solid #ede9e4',
          marginBottom: 20,
        }}
      >
        <Select
          placeholder="采集状态"
          allowClear
          variant="filled"
          style={{ width: 120, ...filledInputStyle }}
          value={logFilters.status}
          onChange={(value) => setLogFilters({ status: value, page: 1 })}
          options={[
            { label: '成功', value: 'success' },
            { label: '失败', value: 'failed' },
            { label: '部分成功', value: 'partial' },
          ]}
        />

        <Button
          onClick={resetLogFilters}
          style={{
            color: '#787671',
            borderRadius: 8,
            height: 36,
            fontSize: 13,
            fontWeight: 500,
          }}
        >
          重置
        </Button>

        {/* 右侧弹簧 */}
        <div style={{ flex: 1 }} />

        <Button
          icon={<ThunderboltOutlined />}
          onClick={handleTriggerCollect}
          loading={triggerLoading}
          style={{
            color: '#5645d4',
            borderColor: '#5645d4',
            borderRadius: 8,
            fontWeight: 500,
            fontSize: 14,
            height: 36,
            padding: '0 16px',
          }}
        >
          手动采集
        </Button>
      </div>

      {/* ════ 数据表格 ════ */}
      <CollectLogTable
        data={data.items}
        loading={isLoading}
        total={data.total}
        onRefresh={fetchData}
        onRetry={handleRetry}
      />

      {/* ════ 详情抽屉 ════ */}
      {collectLogDrawerOpen && collectLogDrawerId && (
        <CollectLogDetailDrawer
          logId={collectLogDrawerId}
          open={collectLogDrawerOpen}
          onClose={closeCollectLogDrawer}
        />
      )}
    </div>
  )
}
