'use client'

import type { ReactNode } from 'react'
import { Card, Flex, Typography, theme } from 'antd'

export interface SectionCardProps {
  title?: ReactNode
  /** 标题右侧副信息（如数量统计） */
  meta?: ReactNode
  /** 右侧操作区 */
  extra?: ReactNode
  children: ReactNode
  /** 是否移除内容区内边距（适合内嵌表格或全幅列表） */
  noPadding?: boolean
  /** 兼容旧签名：语义上等价于卡片可交互，由 antd Card 默认形态承载 */
  interactive?: boolean
  /** 底部操作或汇总条 */
  footer?: ReactNode
  id?: string
  className?: string
  bodyClassName?: string
}

/**
 * 全站统一内容区块卡片（Ant Design Card 原生形态）。
 */
export function SectionCard({
  title,
  meta,
  extra,
  children,
  noPadding = false,
  interactive = false,
  footer,
  id,
  className = '',
  bodyClassName = '',
}: SectionCardProps) {
  const { token } = theme.useToken()
  const hasHeader = Boolean(title || meta || extra)

  return (
    <Card
      id={id}
      hoverable={interactive}
      className={className}
      title={
        hasHeader ? (
          <Flex align="center" gap={8} wrap>
            {title}
            {meta && <Typography.Text type="secondary">{meta}</Typography.Text>}
          </Flex>
        ) : undefined
      }
      extra={extra}
      styles={{ body: { padding: noPadding ? 0 : undefined } }}
    >
      <div className={bodyClassName}>{children}</div>
      {footer && (
        <div
          style={{
            marginTop: 16,
            paddingTop: 12,
            borderTop: `1px solid ${token.colorBorderSecondary}`,
          }}
        >
          {footer}
        </div>
      )}
    </Card>
  )
}