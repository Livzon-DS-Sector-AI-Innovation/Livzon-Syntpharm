'use client'

import type { ReactNode } from 'react'
import { Divider, Flex, Typography } from 'antd'

export interface SectionTitleProps {
  /** 板块标题文案 */
  title: ReactNode
  /** 标题右侧副信息（如条数/单位/状态） */
  meta?: ReactNode
  /** 右侧操作区 */
  extra?: ReactNode
  /** 语义层级，默认 h2（独立内容板块）；嵌套子分区可用 h3 */
  as?: 'h2' | 'h3'
  /** 是否显示底部细分割线 */
  divider?: boolean
  className?: string
}

/**
 * 全站统一内容板块标题（Ant Design Typography.Title level=5）。
 */
export function SectionTitle({
  title,
  meta,
  extra,
  as = 'h2',
  divider = false,
  className = '',
}: SectionTitleProps) {
  return (
    <div className={className}>
      <Flex wrap align="center" justify="space-between" gap={8}>
        <Flex align="center" gap={8} style={{ minWidth: 0 }}>
          <Typography.Title
            level={5}
            style={{ margin: 0 }}
            {...(as === 'h3' ? { 'aria-level': 3 } : {})}
          >
            {title}
          </Typography.Title>
          {meta && <Typography.Text type="secondary">{meta}</Typography.Text>}
        </Flex>
        {extra && (
          <Flex align="center" gap={8} wrap>
            {extra}
          </Flex>
        )}
      </Flex>
      {divider && <Divider style={{ margin: '8px 0 0' }} />}
    </div>
  )
}