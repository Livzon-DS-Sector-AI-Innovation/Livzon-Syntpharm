'use client'

import { useState } from 'react'
import { Button, Dropdown, Modal, Space } from 'antd'
import { CloudSyncOutlined } from '@ant-design/icons'
import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import { fetchPreviewPush, fetchPreviewPull, fetchUndoLastSync } from '@/actions/product-sync'
import { pushToFeishu, pullFromFeishu } from '@/actions/product-output'
import ProductSyncConfig from '@/components/production/product/ProductSyncConfig'

interface Props {
  productId: string
  /** 任一同步动作成功后由调用方刷新列表 */
  onSynced: () => void
}

/**
 * 飞书同步入口（保留 Dropdown 与 ProductSyncConfig 双入口，决策 6）。
 *
 * 所有动作与提示文案与迁移前一致；状态与请求全部收敛在本组件内。
 */
export function ProductOutputSyncMenu({ productId, onSynced }: Props) {
  const { message } = useAppError()
  const [syncing, setSyncing] = useState(false)

  const handlePushToFeishu = async () => {
    setSyncing(true)
    try {
      const res = await pushToFeishu(productId)
      if (res.code === 200) {
        message.success(res.data?.message || '推送成功')
        onSynced()
      } else {
        message.error(formatError({ message: res.message }, '推送失败'))
      }
    } catch {
      message.error('推送失败')
    } finally {
      setSyncing(false)
    }
  }

  const handlePullFromFeishu = async () => {
    setSyncing(true)
    try {
      const res = await pullFromFeishu(productId)
      if (res.code === 200) {
        message.success(res.data?.message || '拉取成功')
        onSynced()
      } else {
        message.error(formatError({ message: res.message }, '拉取失败'))
      }
    } catch {
      message.error('拉取失败')
    } finally {
      setSyncing(false)
    }
  }

  const handlePreviewPush = async () => {
    try {
      const data = await fetchPreviewPush(productId) as {
        code: number
        message: string
        data: { to_create: number; to_update: number; to_skip: number }
      }
      if (data.code === 200) {
        Modal.info({
          title: '推送预览',
          content: (
            <div>
              <p>新增：{data.data.to_create} 条</p>
              <p>更新：{data.data.to_update} 条</p>
              <p>跳过：{data.data.to_skip} 条</p>
            </div>
          ),
          onOk: () => handlePushToFeishu(),
        })
      } else {
        message.error(formatError({ message: data.message }, '预览失败'))
      }
    } catch {
      message.error('预览失败')
    }
  }

  const handlePreviewPull = async () => {
    try {
      const data = await fetchPreviewPull(productId) as {
        code: number
        message: string
        data: { to_create: number; to_update: number }
      }
      if (data.code === 200) {
        Modal.info({
          title: '拉取预览',
          content: (
            <div>
              <p>新增：{data.data.to_create} 条</p>
              <p>更新：{data.data.to_update} 条</p>
            </div>
          ),
          onOk: () => handlePullFromFeishu(),
        })
      } else {
        message.error(formatError({ message: data.message }, '预览失败'))
      }
    } catch {
      message.error('预览失败')
    }
  }

  const handleUndoLastSync = async () => {
    Modal.confirm({
      title: '确认撤销',
      content: '确定要撤销上次同步操作吗？此操作不可恢复。',
      onOk: async () => {
        try {
          const data = await fetchUndoLastSync(productId) as { code: number; message: string }
          if (data.code === 200) {
            message.success(data.message || '撤销成功')
            onSynced()
          } else {
            message.error(formatError({ message: data.message }, '撤销失败'))
          }
        } catch {
          message.error('撤销失败')
        }
      },
    })
  }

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
        <Button icon={<CloudSyncOutlined />} loading={syncing}>
          飞书同步
        </Button>
      </Dropdown>
      <ProductSyncConfig productId={productId} onSynced={onSynced} />
    </Space>
  )
}