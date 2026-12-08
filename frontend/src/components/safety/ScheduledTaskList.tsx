'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { useState } from 'react'
import { Button, Switch } from 'antd'
import {
  PlusOutlined,
  PlayCircleOutlined,
  EditOutlined,
  DeleteOutlined,
  HistoryOutlined,
} from '@ant-design/icons'
import { useRouter } from 'next/navigation'
import type { ScheduledTask } from '@/types/safety'
import {
  deleteScheduledTask,
  toggleScheduledTask,
  runScheduledTaskNow,
  getScheduledTasks,
} from '@/actions/safety'
import { DataTable, StatusBadge, type DataTableColumn } from '@/components/ui'
import ScheduledTaskLogDrawer from './ScheduledTaskLogDrawer'

interface ScheduledTaskListProps {
  initialData: ScheduledTask[]
  initialTotal: number
}

export default function ScheduledTaskList({ initialData, initialTotal }: ScheduledTaskListProps) {
  const { message, modal } = useAppError()
  const router = useRouter()
  const [tasks, setTasks] = useState<ScheduledTask[]>(initialData)
  const [total, setTotal] = useState(initialTotal)
  const [loading, setLoading] = useState(false)
  const [page, setPage] = useState(1)
  const [logDrawer, setLogDrawer] = useState<{ open: boolean; taskId: string; taskName: string }>({
    open: false,
    taskId: '',
    taskName: '',
  })

  const fetchTasks = async (p: number) => {
    setLoading(true)
    try {
      const res = await getScheduledTasks({ page: p, page_size: 20 })
      if (res.code === 200 && res.data) {
        setTasks(res.data)
        setTotal(res.meta?.total || 0)
      }
    } catch {
      message.error('获取任务列表失败')
    } finally {
      setLoading(false)
    }
  }

  const handleToggle = async (id: string, enabled: boolean) => {
    const res = await toggleScheduledTask(id, enabled)
    if (res.code === 200) {
      message.success(enabled ? '已启用' : '已禁用')
      setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, is_enabled: enabled } : t)))
    } else {
      message.error('操作失败')
    }
  }

  const handleRun = async (id: string) => {
    const res = await runScheduledTaskNow(id)
    if (res.code === 200) {
      message.success('已触发执行')
      void fetchTasks(page)
    } else {
      message.error('执行失败: ' + (res.message || '未知错误'))
    }
  }

  const handleDeleteItems = (records: ScheduledTask[], clearSelection: () => void) => {
    if (records.length === 0) return
    modal.confirm({
      title: records.length === 1 ? `确定删除定时任务「${records[0].name}」？` : `确定批量删除 ${records.length} 个定时任务？`,
      okText: '删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        let ok = 0
        let fail = 0
        for (const item of records) {
          const res = await deleteScheduledTask(item.id)
          if (res.code === 200) ok++
          else fail++
        }
        if (fail === 0) message.success(`已删除 ${ok} 个任务`)
        else message.warning(`删除完成：${ok} 成功，${fail} 失败`)
        clearSelection()
        void fetchTasks(page)
      },
    })
  }

  const handleBatchRun = async (records: ScheduledTask[], clearSelection: () => void) => {
    let ok = 0
    for (const item of records) {
      const res = await runScheduledTaskNow(item.id)
      if (res.code === 200) ok++
    }
    if (ok > 0) {
      message.success(`已触发 ${ok} 个任务立即执行`)
      clearSelection()
      void fetchTasks(page)
    }
  }

  const columns: DataTableColumn<ScheduledTask>[] = [
    {
      title: '任务名称',
      dataIndex: 'name',
      key: 'name',
      width: 210,
      ellipsis: true,
      render: (v: string, r: ScheduledTask) => (
        <div className="leading-tight">
          <div className="font-medium text-[var(--text-primary)]">{v}</div>
          {r.cron_desc && <div className="mt-0.5 text-[11.5px] text-[var(--text-tertiary)]">{r.cron_desc}</div>}
        </div>
      ),
    },
    {
      title: 'Cron 表达式',
      dataIndex: 'cron_expression',
      key: 'cron_expression',
      width: 140,
      mono: true,
    },
    {
      title: '目标群聊',
      dataIndex: 'feishu_chat_name',
      key: 'feishu_chat_name',
      width: 140,
      ellipsis: true,
      render: (v: string | undefined) => v || '—',
    },
    {
      title: '启用',
      dataIndex: 'is_enabled',
      key: 'is_enabled',
      width: 72,
      render: (v: boolean, r: ScheduledTask) => (
        <Switch size="small" checked={v} onChange={(checked) => handleToggle(r.id, checked)} />
      ),
    },
    {
      title: '上次执行',
      dataIndex: 'last_run_at',
      key: 'last_run_at',
      width: 185,
      mono: true,
      render: (_: unknown, r: ScheduledTask) => (
        <div className="flex flex-col gap-1">
          <span className="text-[12.5px] text-[var(--text-secondary)]">
            {r.last_run_at ? new Date(r.last_run_at).toLocaleString('zh-CN') : '—'}
          </span>
          {r.last_run_status && (
            <StatusBadge tone={r.last_run_status === 'success' ? 'success' : 'error'}>
              {r.last_run_status === 'success' ? '成功' : r.last_run_status === 'failure' ? '失败' : r.last_run_status}
            </StatusBadge>
          )}
        </div>
      ),
    },
    {
      title: '下次执行',
      dataIndex: 'next_run_at',
      key: 'next_run_at',
      width: 175,
      mono: true,
      render: (v: string | undefined) => (v ? new Date(v).toLocaleString('zh-CN') : '—'),
    },
  ]

  return (
    <>
      <DataTable<ScheduledTask>
        tableId="safety-scheduled-tasks"
        dataSource={tasks}
        columns={columns}
        rowKey="id"
        loading={loading}
        localSearchPlaceholder="搜索任务名称 / 群聊"
        onRefresh={() => void fetchTasks(page)}
        selectable
        renderSingleActions={(r, { clearSelection }) => (
          <>
            <Button size="small" type="primary" icon={<PlayCircleOutlined />} onClick={() => void handleRun(r.id)}>
              立即执行
            </Button>
            <Button
              size="small"
              icon={<HistoryOutlined />}
              onClick={() => setLogDrawer({ open: true, taskId: r.id, taskName: r.name })}
            >
              查看日志
            </Button>
            <Button
              size="small"
              icon={<EditOutlined />}
              onClick={() => router.push(`/safety/scheduled-tasks/${r.id}`)}
            >
              编辑
            </Button>
            <Button
              size="small"
              danger
              icon={<DeleteOutlined />}
              onClick={() => handleDeleteItems([r], clearSelection)}
            >
              删除
            </Button>
          </>
        )}
        renderBatchActions={(records, { clearSelection }) => (
          <>
            <Button
              size="small"
              type="primary"
              icon={<PlayCircleOutlined />}
              onClick={() => void handleBatchRun(records, clearSelection)}
            >
              批量立即执行 ({records.length})
            </Button>
            <Button
              size="small"
              danger
              icon={<DeleteOutlined />}
              onClick={() => handleDeleteItems(records, clearSelection)}
            >
              批量删除 ({records.length})
            </Button>
          </>
        )}
        toolbarExtra={
          <Button type="primary" icon={<PlusOutlined />} onClick={() => router.push('/safety/scheduled-tasks/new')}>
            新建任务
          </Button>
        }
        pagination={{
          current: page,
          pageSize: 20,
          total,
          onChange: (p) => {
            setPage(p)
            void fetchTasks(p)
          },
        }}
      />
      <ScheduledTaskLogDrawer
        open={logDrawer.open}
        taskId={logDrawer.taskId}
        taskName={logDrawer.taskName}
        onClose={() => setLogDrawer({ open: false, taskId: '', taskName: '' })}
      />
    </>
  )
}
