'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Button, Space, Typography } from 'antd'
import { useQuery } from '@tanstack/react-query'

import { DataUnavailable } from '@/components/common/DataUnavailable'
import { ErrorAlert } from '@/components/common/ErrorAlert'
import { UserLabel } from '@/components/common/UserAvatar'
import { PageContainer, PageHeader, SectionCard, StatusBadge } from '@/components/ui'
import { updateOffboardingAfterAction } from '@/actions/hr'
import { useListRefresh } from '@/hooks/useListRefresh'
import { useOffboardingAccess } from '@/hooks/useOffboardingAccess'
import { fetchOffboardingTodos } from '@/lib/api/client/hr'
import { queryKeys } from '@/lib/query/keys'
import type { OffboardingTodoGroupData, OffboardingTodoItem } from '@/types/hr'
import OffboardingTabs from './OffboardingTabs'

interface OffboardingTodosClientProps {
  initialTodos: OffboardingTodoGroupData
}

function TodoList({
  items,
  canAction,
  canRead,
  busyId,
  onCompleteAfterAction,
}: {
  items: OffboardingTodoItem[]
  canAction: boolean
  canRead: boolean
  busyId: string | null
  onCompleteAfterAction: (id: string) => void
}) {
  if (items.length === 0) {
    return <Typography.Text type="secondary">暂无待办</Typography.Text>
  }
  const detailHref = (flowId: string) =>
    canRead ? `/hr/offboarding/flows/${flowId}` : `/hr/offboarding/my/${flowId}`
  return (
    <div className="space-y-2">
      {items.map((item) => (
        <div
          key={`${item.kind}-${item.target_id}`}
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--color-surface-soft)] px-4 py-3"
        >
          <div className="flex items-center gap-3">
            <Link href={detailHref(item.flow_id)} className="font-medium text-[var(--brand-primary)]">
              {item.flow_no}
            </Link>
            <UserLabel name={item.employee_name || '—'} avatarSize="small" />
            <span>{item.node_name}</span>
            {item.is_overdue && <StatusBadge tone="error">已超时</StatusBadge>}
          </div>
          <Space size="small">
            <span className="text-[var(--text-tertiary)]">
              截止：{item.due_at ? item.due_at.slice(0, 16).replace('T', ' ') : '—'}
            </span>
            {item.kind === 'after_action' && canAction && (
              <Button
                type="link"
                size="small"
                loading={busyId === item.target_id}
                onClick={() => onCompleteAfterAction(item.target_id)}
              >
                标记完成
              </Button>
            )}
            {item.kind === 'approval' ? (
              <span className="text-[var(--text-tertiary)]">请在飞书中处理</span>
            ) : (
              <Link href={detailHref(item.flow_id)}>
                <Button type="link" size="small">
                  去处理
                </Button>
              </Link>
            )}
          </Space>
        </div>
      ))}
    </div>
  )
}

export default function OffboardingTodosClient({ initialTodos }: OffboardingTodosClientProps) {
  const access = useOffboardingAccess()
  const refreshList = useListRefresh()
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<unknown>(null)

  const query = useQuery({
    queryKey: queryKeys.hrOffboardingTodos,
    queryFn: fetchOffboardingTodos,
    initialData: initialTodos,
    staleTime: 0,
  })

  const todos = query.data ?? initialTodos

  const handleComplete = async (actionId: string) => {
    setError(null)
    setBusyId(actionId)
    try {
      await updateOffboardingAfterAction(actionId, { status: 'done' })
      await refreshList([queryKeys.hrOffboardingTodos])
    } catch (err) {
      setError(err)
    } finally {
      setBusyId(null)
    }
  }

  return (
    <PageContainer variant="list">
      <PageHeader
        title="我的离职待办"
        subtitle={`当前待办共 ${todos.total} 项`}
        breadcrumbs={[
          { label: '人事管理', href: '/hr' },
          { label: '离职管理', href: '/hr/offboarding' },
          { label: '我的离职待办' },
        ]}
      />
      <OffboardingTabs />

      {Boolean(error) && <ErrorAlert error={error} />}

      {query.isError ? (
        <DataUnavailable title="待办加载失败" onRetry={() => void query.refetch()} />
      ) : (
        <div className="space-y-4">
          <SectionCard title={`审批待办（${(todos.approval ?? []).length}）`}>
            <TodoList
              items={todos.approval ?? []}
              canAction={access.canAction}
              canRead={access.canRead}
              busyId={busyId}
              onCompleteAfterAction={(id) => void handleComplete(id)}
            />
          </SectionCard>
          <SectionCard title={`物资清退待办（${(todos.clearance ?? []).length}）`}>
            <TodoList
              items={todos.clearance ?? []}
              canAction={access.canAction}
              canRead={access.canRead}
              busyId={busyId}
              onCompleteAfterAction={(id) => void handleComplete(id)}
            />
          </SectionCard>
          <SectionCard title={`离职后待办（${(todos.after_action ?? []).length}）`}>
            <TodoList
              items={todos.after_action ?? []}
              canAction={access.canAction}
              canRead={access.canRead}
              busyId={busyId}
              onCompleteAfterAction={(id) => void handleComplete(id)}
            />
          </SectionCard>
        </div>
      )}
    </PageContainer>
  )
}
