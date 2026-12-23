'use client'

import { useEffect, useState } from 'react'
import { Button, Card, Form, Input, Modal, Select, Space, Switch, Tag } from 'antd'
import { SettingOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import { unwrapResponse } from '@/lib/api/envelope'
import { useListRefresh } from '@/hooks/useListRefresh'
import { usePollingJob } from '@/hooks/usePollingJob'
import { queryKeys } from '@/lib/query/keys'
import {
  getSyncConfig,
  createSyncConfig,
  updateSyncConfig,
  deleteSyncConfig,
  pullFromFeishu,
} from '@/actions/product-output'
import { fetchPullJobState } from '@/lib/api/client/product-output'
import type { components } from '@/types/generated/schema'

type S = components['schemas']
type SyncConfig = S['ProductSyncConfigResponse']

/** 同步配置表单值（UI 表单字段） */
interface SyncConfigFormValues {
  app_token: string
  table_id: string
  auto_sync: boolean
  sync_direction: string
}

interface ProductSyncConfigProps {
  productId: string
  onSynced?: () => void
}

export default function ProductSyncConfig({ productId, onSynced }: ProductSyncConfigProps) {
  const { message } = useAppError()
  const refresh = useListRefresh()
  const [configModalVisible, setConfigModalVisible] = useState(false)
  const [loading, setLoading] = useState(false)
  const [syncJobId, setSyncJobId] = useState<string | null>(null)
  const [syncStartedAt, setSyncStartedAt] = useState<number | null>(null)
  const [form] = Form.useForm()

  const { data: config = null } = useQuery<SyncConfig | null>({
    queryKey: queryKeys.productSyncConfig(productId),
    queryFn: async () => {
      try {
        const res = await getSyncConfig(productId)
        return unwrapResponse<SyncConfig | null>(res) ?? null
      } catch {
        // 未配置同步时后端返回 404，这里按「无配置」处理
        return null
      }
    },
  })

  const job = usePollingJob<S['SyncResult']>({
    jobId: syncJobId,
    startedAt: syncStartedAt,
    queryKey: queryKeys.productOutputSyncJob('pull', syncJobId),
    fetchJob: (jobId) => fetchPullJobState(productId, jobId),
  })

  useEffect(() => {
    if (!syncJobId) return
    const finish = () => {
      setSyncJobId(null)
      setSyncStartedAt(null)
    }
    if (job.phase === 'done') {
      finish()
      message.success(job.result?.message || '拉取成功')
      onSynced?.()
      void refresh([queryKeys.productSyncConfig()])
    } else if (job.phase === 'failed') {
      finish()
      message.error(job.errorMessage || '拉取失败')
    } else if (job.phase === 'timeout') {
      finish()
      message.warning('拉取任务执行超时，请稍后刷新列表确认结果')
    } else if (job.phase === 'unavailable') {
      finish()
      message.warning('查不到拉取任务状态（服务可能已重启），请刷新列表确认结果')
    }
  }, [syncJobId, job.phase, job.result, job.errorMessage, message, onSynced, refresh])

  const handleOpenConfig = () => {
    if (config) {
      form.setFieldsValue({
        app_token: config.app_token,
        table_id: config.table_id,
        auto_sync: config.auto_sync,
        sync_direction: config.sync_direction,
      })
    } else {
      form.resetFields()
      form.setFieldsValue({
        sync_direction: 'pull',
        auto_sync: false,
      })
    }
    setConfigModalVisible(true)
  }

  const handleSaveConfig = async () => {
    let values: SyncConfigFormValues
    try {
      values = await form.validateFields()
    } catch {
      // 表单校验失败：antd 已在字段下方提示，不重复报错
      return
    }
    setLoading(true)
    try {
      if (config) {
        await updateSyncConfig(config.id, values)
        message.success('配置已更新')
      } else {
        await createSyncConfig({
          product_id: productId,
          ...values,
        })
        message.success('配置已创建')
      }
      await refresh([queryKeys.productSyncConfig()])
      setConfigModalVisible(false)
    } catch (err) {
      message.error(formatError(err, '保存配置失败'))
    } finally {
      setLoading(false)
    }
  }

  const handleDeleteConfig = async () => {
    if (!config) return
    setLoading(true)
    try {
      await deleteSyncConfig(config.id)
      message.success('配置已删除')
      await refresh([queryKeys.productSyncConfig()])
    } catch (err) {
      message.error(formatError(err, '删除配置失败'))
    } finally {
      setLoading(false)
    }
  }

  const handlePull = async () => {
    try {
      const jobId = await pullFromFeishu(productId)
      setSyncStartedAt(Date.now())
      setSyncJobId(jobId)
    } catch (err) {
      message.error(formatError(err, '拉取失败'))
    }
  }

  return (
    <>
      <Space>
        <Button
          icon={<SettingOutlined />}
          onClick={handleOpenConfig}
        >
          同步配置
        </Button>
        {config && (
          <Button onClick={handlePull} loading={syncJobId !== null}>
            手动拉取
          </Button>
        )}
      </Space>

      <Modal
        title="飞书多维表格同步配置"
        open={configModalVisible}
        onOk={handleSaveConfig}
        onCancel={() => setConfigModalVisible(false)}
        confirmLoading={loading}
        width={600}
      >
        <Form form={form} layout="vertical">
          <Form.Item
            name="app_token"
            label="飞书多维表格 App Token"
            rules={[{ required: true, message: '请输入 app_token' }]}
            extra="从飞书多维表格 URL 中获取，格式如：https://xxx.feishu.cn/base/xxxxx"
          >
            <Input placeholder="请输入 app_token" />
          </Form.Item>
          <Form.Item
            name="table_id"
            label="表格 ID"
            rules={[{ required: true, message: '请输入 table_id' }]}
            extra="从飞书多维表格 URL 中获取，?table= 后面的值"
          >
            <Input placeholder="请输入 table_id" />
          </Form.Item>
          <Form.Item
            name="sync_direction"
            label="同步方向"
          >
            <Select>
              <Select.Option value="push">仅推送（平台 → 飞书）</Select.Option>
              <Select.Option value="pull">仅拉取（飞书 → 平台）</Select.Option>
              <Select.Option value="bidirectional">双向同步</Select.Option>
            </Select>
          </Form.Item>
          <Form.Item
            name="auto_sync"
            label="自动同步"
            valuePropName="checked"
          >
            <Switch />
          </Form.Item>
        </Form>

        {config && (
          <Card size="small" style={{ marginTop: 16 }}>
            <Space orientation="vertical" style={{ width: '100%' }}>
              <div>
                <Tag color="blue">当前配置</Tag>
              </div>
              <div>
                App Token: <code>{config.app_token}</code>
              </div>
              <div>
                Table ID: <code>{config.table_id}</code>
              </div>
              <div>
                同步方向: {config.sync_direction}
              </div>
              {config.last_sync_at && (
                <div>
                  最后同步: {new Date(config.last_sync_at).toLocaleString('zh-CN')}
                </div>
              )}
              <Button
                danger
                size="small"
                onClick={handleDeleteConfig}
                loading={loading}
              >
                删除配置
              </Button>
            </Space>
          </Card>
        )}
      </Modal>
    </>
  )
}
