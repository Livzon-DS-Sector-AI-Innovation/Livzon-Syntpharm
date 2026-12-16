'use client'

/**
 * 历史导出报告抽屉。
 *
 * 此前每次导出都生成一份 docx，但页面不留记录——导出完就找不到那份文件了。
 * 这里按反应（或项目）列出历史导出：文件名、大小、导出时间、所用母本，
 * 可再次下载，也可软删记录（文件仍留在对象存储里）。
 */

import { useEffect, useState } from 'react'
import { App, Button, Drawer, Empty, Popconfirm, Space, Spin, Table, Tag, Typography } from 'antd'
import { DeleteOutlined, DownloadOutlined, ReloadOutlined } from '@ant-design/icons'
import { deleteReportExportAction } from '@/actions/research/safety-assessment'
import { fetchReportExports } from '@/lib/api/client/research/safety-assessment'
import type { SaReportExportItem } from '@/types/research/safety-assessment'

interface ReportHistoryDrawerProps {
  open: boolean
  onClose: () => void
  /** 反应级或项目级 */
  scope: 'reaction' | 'project'
  targetId: string
  title?: string
  canDelete: boolean
}

const PAGE_SIZE = 10

export function ReportHistoryDrawer({
  open,
  onClose,
  scope,
  targetId,
  title,
  canDelete,
}: ReportHistoryDrawerProps) {
  const { message } = App.useApp()
  const [items, setItems] = useState<SaReportExportItem[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)

  async function load(nextPage = page) {
    setLoading(true)
    try {
      const data = await fetchReportExports({
        reactionId: scope === 'reaction' ? targetId : undefined,
        projectId: scope === 'project' ? targetId : undefined,
        page: nextPage,
        pageSize: PAGE_SIZE,
      })
      setItems(data.items)
      setTotal(data.total)
      setPage(nextPage)
    } catch (error) {
      console.warn('历史报告加载失败:', error)
      message.error('历史报告加载失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (open) void load(1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, scope, targetId])

  async function remove(id: string) {
    const result = await deleteReportExportAction(id)
    if (!result.ok) {
      message.error(result.message)
      return
    }
    message.success(result.message ?? '已删除')
    void load(page)
  }

  function download(row: SaReportExportItem) {
    const query = new URLSearchParams({ object_key: row.object_key, file_name: row.file_name })
    window.open(`/files/safety-assessment?${query.toString()}`, '_blank', 'noopener,noreferrer')
  }

  const columns = [
    {
      title: '文件名',
      dataIndex: 'file_name',
      render: (value: string, row: SaReportExportItem) => (
        <Space orientation="vertical" size={0}>
          <span>{value}</span>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {row.scope === 'project' ? '项目汇总报告' : `步骤：${row.step_name ?? '—'}`}
            {row.template_name ? ` ｜ 母本：${row.template_name}` : ''}
          </Typography.Text>
        </Space>
      ),
    },
    {
      title: '大小',
      dataIndex: 'file_size',
      width: 100,
      render: (value: number | null) =>
        value ? `${(value / 1024).toFixed(0)} KB` : <Tag>未知</Tag>,
    },
    {
      title: '导出时间',
      dataIndex: 'created_at',
      width: 170,
      render: (value: string) => value.replace('T', ' ').slice(0, 19),
    },
    {
      title: '操作',
      width: 130,
      render: (_: unknown, row: SaReportExportItem) => (
        <Space size={4}>
          <Button size="small" icon={<DownloadOutlined />} onClick={() => download(row)}>
            下载
          </Button>
          {canDelete ? (
            <Popconfirm
              title="删除这条记录？"
              description="记录删除后文件仍保留在服务器，可联系管理员恢复。"
              okText="删除"
              cancelText="取消"
              okButtonProps={{ danger: true }}
              onConfirm={() => void remove(row.id)}
            >
              <Button size="small" danger icon={<DeleteOutlined />} />
            </Popconfirm>
          ) : null}
        </Space>
      ),
    },
  ]

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={title ?? (scope === 'project' ? '历史项目报告' : '历史导出报告')}
      extra={
        <Button size="small" icon={<ReloadOutlined />} loading={loading} onClick={() => void load(page)}>
          刷新
        </Button>
      }
    >
      <Spin spinning={loading}>
        <Table
          size="small"
          rowKey="id"
          dataSource={items}
          columns={columns}
          locale={{
            emptyText: (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="还没有导出记录；点「导出报告」后会在这里留一条"
              />
            ),
          }}
          pagination={{
            current: page,
            pageSize: PAGE_SIZE,
            total,
            onChange: (next) => void load(next),
            showTotal: (count) => `共 ${count} 次导出`,
          }}
        />
      </Spin>
    </Drawer>
  )
}