'use client'

import { Steps, Tag } from 'antd'

const CHAIN = [
  { key: 'draft', label: '草稿' },
  { key: 'approving', label: '审批中' },
  { key: 'handover_pending', label: '待交接' },
  { key: 'clearance_in_progress', label: '清退中' },
  { key: 'closing', label: '待办结' },
  { key: 'closed', label: '已办结' },
  { key: 'archived', label: '已归档' },
]

const INDEX_BY_STATUS: Record<string, number> = {
  draft: 0,
  approving: 1,
  rejected: 1,
  withdrawn: 1,
  handover_pending: 2,
  clearance_in_progress: 3,
  closing: 4,
  closed: 5,
  archived: 6,
}

interface Props {
  status: string
  statusLabel: string
}

/**
 * 离职状态链：一条链看全流程位置。
 * 驳回 / 撤回不占独立环节，挂在「审批中」并用状态色区分。
 */
export default function OffboardingStatusChain({ status, statusLabel }: Props) {
  const current = INDEX_BY_STATUS[status] ?? 0
  const abnormal = status === 'rejected' || status === 'withdrawn'
  const finished = status === 'closed' || status === 'archived'

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-gray-500">当前状态</span>
        <Tag color={abnormal ? 'red' : finished ? 'green' : status === 'closing' ? 'gold' : 'blue'}>
          {statusLabel}
        </Tag>
        {status === 'rejected' ? <span className="text-xs text-red-500">已退回，修改后可重新提交</span> : null}
        {status === 'withdrawn' ? <span className="text-xs text-gray-500">员工已撤回，不生成台账记录</span> : null}
      </div>
      <Steps
        size="small"
        current={current}
        status={abnormal ? 'error' : finished ? 'finish' : 'process'}
        responsive
        items={CHAIN.map((step, index) => ({
          title: step.label,
          status:
            abnormal && index === 1
              ? 'error'
              : index < current
                ? 'finish'
                : index === current
                  ? finished
                    ? 'finish'
                    : 'process'
                  : 'wait',
        }))}
      />
    </div>
  )
}