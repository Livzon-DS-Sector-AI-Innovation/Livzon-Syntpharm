'use client'

import type { ReactNode } from 'react'
import { Empty, Typography } from 'antd'

export interface EmptyStateProps {
  description?: ReactNode
  hint?: ReactNode
  action?: ReactNode
  compact?: boolean
  className?: string
}

export function EmptyState({
  description = '暂无数据',
  hint,
  action,
  compact = false,
  className = '',
}: EmptyStateProps) {
  return (
    <div className={`flex flex-col items-center justify-center text-center ${className}`}>
      <Empty
        image={Empty.PRESENTED_IMAGE_SIMPLE}
        style={{ margin: compact ? '12px 0' : '24px 0' }}
        description={
          <div className="space-y-1">
            <div>{description}</div>
            {hint && <Typography.Text type="secondary">{hint}</Typography.Text>}
          </div>
        }
      >
        {action}
      </Empty>
    </div>
  )
}