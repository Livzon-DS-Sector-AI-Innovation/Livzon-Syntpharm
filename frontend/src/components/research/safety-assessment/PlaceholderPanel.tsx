'use client'

import { Card, List, Tag, Typography } from 'antd'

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
      <List
        size="small"
        header={<span style={{ fontSize: 12, color: '#86909C' }}>届时包含</span>}
        dataSource={planned}
        renderItem={(item) => <List.Item style={{ fontSize: 13 }}>{item}</List.Item>}
      />
    </Card>
  )
}