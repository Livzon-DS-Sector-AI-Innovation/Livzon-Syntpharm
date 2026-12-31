'use client'

/**
 * 历史导出报告抽屉。
 *
 * 此前每次导出都生成一份 docx，但页面不留记录——导出完就找不到那份文件了。
 * 这里按反应（或项目）列出历史导出：文件名、大小、导出时间、所用母本，
 * 可再次下载，也可软删记录（文件仍留在对象存储里）。
 */

import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  Button,
  Checkbox,
  Drawer,
  Empty,
  InputNumber,
  Modal,
  Popconfirm,
  Radio,
  Space,
  Spin,
  Table,
  Tag,
  Typography,
} from 'antd'
import { useAppError } from '@/components/common/AppErrorProvider'
import { ClearOutlined, DeleteOutlined, DownloadOutlined, ReloadOutlined } from '@ant-design/icons'
import { cleanupReportExportsAction, deleteReportExportAction } from '@/actions/research/safety-assessment'
import { fetchReportExports } from '@/lib/api/client/research/safety-assessment'
import { useListRefresh } from '@/hooks/useListRefresh'
import { queryKeys } from '@/lib/query/keys'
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
  const { message } = useAppError()
  const refreshList = useListRefresh()
  const [page, setPage] = useState(1)
  // 批量清理：按「保留最近 N 条」或「删除 N 天前」两种口径
  const [cleanOpen, setCleanOpen] = useState(false)
  const [cleanMode, setCleanMode] = useState<'keep' | 'days'>('keep')
  const [keepLatest, setKeepLatest] = useState(20)
  const [beforeDays, setBeforeDays] = useState(30)
  const [removeFiles, setRemoveFiles] = useState(false)
  const [cleaning, setCleaning] = useState(false)

  const exportsQuery = useQuery({
    queryKey: queryKeys.researchSafetyReportExports(scope, targetId, page),
    queryFn: () =>
      fetchReportExports({
        reaction_id: scope === 'reaction' ? targetId : undefined,
        project_id: scope === 'project' ? targetId : undefined,
        page,
        page_size: PAGE_SIZE,
      }),
    enabled: open,
  })
  const items = exportsQuery.data?.items ?? []
  const total = exportsQuery.data?.total ?? 0
  const currentPage = exportsQuery.data?.page ?? page
  const loading = exportsQuery.isFetching

  useEffect(() => {
    if (exportsQuery.isError) message.error('历史报告加载失败')
  }, [exportsQuery.isError, message])

  async function remove(id: string) {
    const result = await deleteReportExportAction(id)
    if (!result.ok) {
      message.error(result.message ?? '操作失败')
      return
    }
    message.success(result.message ?? '已删除')
    await refreshList([queryKeys.researchSafetyReportExportsPrefix(scope, targetId)])
  }

  async function cleanup() {
    setCleaning(true)
    try {
      const result = await cleanupReportExportsAction({
        project_id: scope === 'project' ? targetId : null,
        reaction_id: scope === 'reaction' ? targetId : null,
        keep_latest: cleanMode === 'keep' ? keepLatest : 20,
        before_days: cleanMode === 'days' ? beforeDays : null,
        remove_files: removeFiles,
      })
      if (!result.ok) {
        message.error(result.message ?? '操作失败')
        return
      }
      message.success(result.message ?? '清理完成')
      setCleanOpen(false)
      setPage(1)
      await refreshList([queryKeys.researchSafetyReportExportsPrefix(scope, targetId)])
    } finally {
      setCleaning(false)
    }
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
        <Space size={8}>
          <Button size="small" icon={<ReloadOutlined />} loading={loading} onClick={() => void exportsQuery.refetch()}>
            刷新
          </Button>
          {canDelete ? (
            <Button size="small" icon={<ClearOutlined />} onClick={() => setCleanOpen(true)}>
              清理
            </Button>
          ) : null}
        </Space>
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
            current: currentPage,
            pageSize: PAGE_SIZE,
            total,
            onChange: (next) => setPage(next),
            showTotal: (count) => `共 ${count} 次导出`,
          }}
        />
      </Spin>

      <Modal
        title="清理历史导出记录"
        open={cleanOpen}
        onCancel={() => setCleanOpen(false)}
        onOk={() => void cleanup()}
        okText="开始清理"
        cancelText="取消"
        okButtonProps={{ danger: true }}
        confirmLoading={cleaning}
        destroyOnHidden
      >
        <Space orientation="vertical" size={12} style={{ width: '100%' }}>
          <Radio.Group
            value={cleanMode}
            onChange={(event) => setCleanMode(event.target.value as 'keep' | 'days')}
            options={[
              { value: 'keep', label: '只保留最近若干条' },
              { value: 'days', label: '删除若干天前的记录' },
            ]}
          />
          {cleanMode === 'keep' ? (
            <Space>
              <span>保留最近</span>
              <InputNumber min={0} max={500} value={keepLatest} onChange={(value) => setKeepLatest(value ?? 0)} />
              <span>条（含本次范围：{scope === 'project' ? '本项目' : '本反应'}）</span>
            </Space>
          ) : (
            <Space>
              <span>删除</span>
              <InputNumber min={1} max={3650} value={beforeDays} onChange={(value) => setBeforeDays(value ?? 30)} />
              <span>天前的记录</span>
            </Space>
          )}
          <Checkbox checked={removeFiles} onChange={(event) => setRemoveFiles(event.target.checked)}>
            同时删除服务器上的文件（勾选后不可从界面恢复，仅建议清理无用测试文件）
          </Checkbox>
          <Typography.Text type="secondary">
            默认只删除记录，文件保留；记录删除后可在数据库里恢复（is_deleted 置回 false）。
          </Typography.Text>
        </Space>
      </Modal>
    </Drawer>
  )
}