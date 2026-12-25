'use client'

import Link from 'next/link'
import { Button, Descriptions, Typography } from 'antd'
import { ArrowLeftOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'

import { DataUnavailable } from '@/components/common/DataUnavailable'
import { PageContainer, PageHeader, SectionCard, StatusBadge } from '@/components/ui'
import { fetchMyOffboardingFlowDetail } from '@/lib/api/client/hr'
import { getStatusMeta, OFFBOARDING_FLOW_STATUS } from '@/lib/hr/offboarding-status'
import { queryKeys } from '@/lib/query/keys'
import type { OffboardingFlowDetail } from '@/types/hr'
import OffboardingFlowTimeline from './OffboardingFlowTimeline'
import OffboardingTabs from './OffboardingTabs'

interface MyOffboardingFlowDetailClientProps {
  initialFlow: OffboardingFlowDetail
}

function fmtTime(val: string | null | undefined): string {
  if (!val) return '—'
  return val.slice(0, 16).replace('T', ' ')
}

export default function MyOffboardingFlowDetailClient({ initialFlow }: MyOffboardingFlowDetailClientProps) {
  const query = useQuery({
    queryKey: queryKeys.hrMyOffboardingFlowDetail(initialFlow.id),
    queryFn: () => fetchMyOffboardingFlowDetail(initialFlow.id),
    initialData: initialFlow,
    staleTime: 0,
  })

  const flow = query.data ?? initialFlow
  const statusMeta = getStatusMeta(OFFBOARDING_FLOW_STATUS, flow.status)

  return (
    <PageContainer variant="list">
      <PageHeader
        title="我的离职流程"
        breadcrumbs={[
          { label: '人事管理', href: '/hr' },
          { label: '离职管理', href: '/hr/offboarding' },
          { label: '我的离职', href: '/hr/offboarding/my' },
          { label: flow.flow_no },
        ]}
        actions={
          <Link href="/hr/offboarding/my">
            <Button icon={<ArrowLeftOutlined />}>返回列表</Button>
          </Link>
        }
      />
      <OffboardingTabs />
      <Typography.Text type="secondary">
        审批操作请在飞书内完成；本页面每 5 分钟同步一次飞书审批状态
      </Typography.Text>

      {query.isError ? (
        <DataUnavailable title="离职流程加载失败" onRetry={() => void query.refetch()} />
      ) : (
        <div className="space-y-4">
          <SectionCard title="流程摘要">
            <Descriptions size="small" column={{ xs: 1, sm: 2, lg: 4 }}>
              <Descriptions.Item label="流程编号">{flow.flow_no}</Descriptions.Item>
              <Descriptions.Item label="状态">
                <StatusBadge tone={statusMeta.tone}>{statusMeta.label}</StatusBadge>
              </Descriptions.Item>
              <Descriptions.Item label="离职类别">{flow.leave_category || '—'}</Descriptions.Item>
              <Descriptions.Item label="最后工作日">
                {flow.leave_date || flow.expect_leave_date || '—'}
              </Descriptions.Item>
              <Descriptions.Item label="当前节点">{flow.current_node_name || '—'}</Descriptions.Item>
              <Descriptions.Item label="当前责任人">
                {(flow.next_owner_names ?? []).length > 0 ? (flow.next_owner_names ?? []).join('、') : '—'}
              </Descriptions.Item>
              <Descriptions.Item label="当前轮次">第 {flow.current_round} 轮</Descriptions.Item>
              <Descriptions.Item label="提交时间">{fmtTime(flow.submitted_at)}</Descriptions.Item>
              <Descriptions.Item label="创建时间">{fmtTime(flow.created_at)}</Descriptions.Item>
              <Descriptions.Item label="更新时间">{fmtTime(flow.updated_at)}</Descriptions.Item>
            </Descriptions>
          </SectionCard>

          <SectionCard title="审批节点">
            <OffboardingFlowTimeline nodes={flow.nodes ?? []} />
          </SectionCard>
        </div>
      )}
    </PageContainer>
  )
}
