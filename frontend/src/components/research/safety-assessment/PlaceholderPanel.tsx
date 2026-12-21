'use client'

import { Card, Tag, Typography } from 'antd'

interface PlaceholderPanelProps {
  title: string
  phase: string
  description: string
  planned: string[]
}

/**
 * 尚未实现的页签占位。
 *
 * 明确写明「第几期会做、届时包含什么」，避免使用者误以为功能坏了。
 * 列表用原生 ul 而不是 antd `List`：这里最多三五行静态文案，
 * 不需要虚拟滚动，而 `List` 在 antd 6.6 起已标记废弃（推荐 Listy）。
 */
export function PlaceholderPanel({ title, phase, description, planned }: PlaceholderPanelProps) {
  return (
    <Card styles={{ body: { padding: 24 } }}>
      <Typography.Title level={5} style={{ marginTop: 0 }}>
        {title}
        <Tag color="orange" style={{ marginLeft: 8 }}>
          {phase}
        </Tag>
      </Typography.Title>
      <Typography.Paragraph type="secondary" style={{ marginBottom: 16 }}>
        {description}
      </Typography.Paragraph>
      {planned.length > 0 && (
        <>
          <div style={{ fontSize: 12, color: 'var(--text-tertiary)', marginBottom: 8 }}>届时包含</div>
          <ul style={{ margin: 0, paddingLeft: 20, fontSize: 13, lineHeight: 2, color: 'var(--text-primary)' }}>
            {planned.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </>
      )}
    </Card>
  )
}