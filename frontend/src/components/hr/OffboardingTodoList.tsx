'use client'

import { useRouter } from 'next/navigation'
import { Badge, Card, Empty, List, Space, Tag } from 'antd'
import { useQuery } from '@tanstack/react-query'

import { fetchOffboardingTodos } from '@/lib/api/client/hr'
import { isOffboardingMockEnabled, mockTodos } from '@/lib/hr/offboardingMock'
import type { OffboardingTodoGroup } from '@/types/hr'

interface Props {
  initialGroups: OffboardingTodoGroup[]
}

export default function OffboardingTodoList({ initialGroups }: Props) {
  const router = useRouter()
  const mockEnabled = isOffboardingMockEnabled()
  const { data } = useQuery({
    queryKey: ['hr-offboarding-todos', mockEnabled],
    queryFn: () => (mockEnabled ? Promise.resolve(mockTodos()) : fetchOffboardingTodos()),
    initialData: initialGroups,
    staleTime: 0,
    refetchInterval: 60_000,
  })

  const groups = data ?? initialGroups

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      {groups.map((group) => (
        <Card
          key={group.key}
          title={
            <Space>
              <span>{group.label}</span>
              <Badge count={group.total} showZero color={group.total ? '#1677ff' : '#d9d9d9'} />
            </Space>
          }
        >
          {group.items.length ? (
            <List
              dataSource={group.items}
              renderItem={(item) => (
                <List.Item
                  style={{ cursor: 'pointer' }}
                  onClick={() => router.push(`/hr/offboarding/flows/${item.id}`)}
                >
                  <List.Item.Meta
                    title={
                      <Space wrap>
                        <span>{item.name}</span>
                        <Tag>{item.status_label}</Tag>
                        {item.is_stuck ? <Tag color="red">卡点</Tag> : null}
                      </Space>
                    }
                    description={
                      <span className="text-xs">
                        {item.department_level1}
                        {item.department_level2 ? ` / ${item.department_level2}` : ''} ·{' '}
                        {item.current_node_name ?? '—'}
                      </span>
                    }
                  />
                </List.Item>
              )}
            />
          ) : (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无待办" />
          )}
        </Card>
      ))}
    </div>
  )
}