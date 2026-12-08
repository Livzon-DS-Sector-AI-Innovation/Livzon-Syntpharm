"use client"

// Stub component for CardPreview
interface CardPreviewProps {
  content?: string
  dataSources?: { id: string; name: string }[]
  cardTemplate?: string
  headerColor?: string
}

export default function CardPreview({ content, dataSources: _dataSources, cardTemplate: _cardTemplate, headerColor: _headerColor }: CardPreviewProps) {
  return (
    <div style={{ padding: "16px", border: "1px solid #d9d9d9", borderRadius: "6px", backgroundColor: 'var(--bg-canvas)' }}>
      <div dangerouslySetInnerHTML={{ __html: content || "<p>暂无内容</p>" }} />
    </div>
  )
}
