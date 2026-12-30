'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Alert, Card, Col, Empty, Input, Row, Space, Table, Tag, Typography } from 'antd'
import type { ColumnsType } from 'antd/es/table'

import { fetchRegulatoryHits } from '@/lib/api/client/research/safety-assessment'
import { queryKeys } from '@/lib/query/keys'
import type { SaRegulatoryHit, SaRegulatoryList } from '@/types/research/safety-assessment'

const PAGE_SIZE = 20

interface RegulatoryPanelProps {
  lists: SaRegulatoryList[]
}

/** 清单编码对应的强调色，四类清单在界面上可快速区分 */
const LIST_COLORS: Record<string, string> = {
  precursor: 'red',
  explosive_precursor: 'volcano',
  monitored: 'purple',
  hazardous: 'blue',
}

/**
 * 法规清单浏览：左侧选清单，右侧按 CAS/名称搜索条目。
 *
 * 清单数据由 seed 脚本一次性导入（2831 条），这里只读不写。
 */
export function RegulatoryPanel({ lists }: RegulatoryPanelProps) {
  const [activeId, setActiveId] = useState<string | null>(lists[0]?.id ?? null)
  const [keyword, setKeyword] = useState('')
  const [searchText, setSearchText] = useState('')
  const [page, setPage] = useState(1)

  const hitsQuery = useQuery({
    queryKey: queryKeys.researchSafetyRegulatoryHits(activeId, searchText, page),
    queryFn: () =>
      fetchRegulatoryHits(activeId as string, {
        keyword: searchText || undefined,
        page,
        page_size: PAGE_SIZE,
      }),
    enabled: Boolean(activeId),
    placeholderData: (previous) => previous,
  })

  const active = lists.find((item) => item.id === activeId) ?? null
  const pageData = hitsQuery.data

  const columns: ColumnsType<SaRegulatoryHit> = [
    { title: 'CAS 号', dataIndex: 'cas_number', width: 130 },
    { title: '物质名称', dataIndex: 'material_name', width: 240, ellipsis: true },
    {
      title: '类别',
      dataIndex: 'category',
      width: 180,
      render: (value: string | null) => (value ? <Tag>{value}</Tag> : '—'),
    },
    { title: '限值/备注', dataIndex: 'limit_value', width: 140, render: (value: string | null) => value || '—' },
  ]

  if (lists.length === 0) {
    return (
      <Alert
        type="warning"
        showIcon
        title="还没有导入法规清单"
        description="请在 backend 容器内执行 python scripts/seed/seed_regulatory_lists.py 导入四类清单。"
      />
    )
  }

  return (
    <Row gutter={[16, 16]}>
      <Col xs={24} lg={7} xxl={6}>
        <Space orientation="vertical" size={12} style={{ width: '100%' }}>
          {lists.map((item) => {
            const selected = item.id === activeId
            return (
              <Card
                key={item.id}
                size="small"
                hoverable
                onClick={() => {
                  setActiveId(item.id)
                  setPage(1)
                  setKeyword('')
                  setSearchText('')
                }}
                style={{
                  cursor: 'pointer',
                  borderColor: selected ? 'var(--brand-primary)' : undefined,
                  boxShadow: selected ? '0 0 0 2px var(--brand-border-tint)' : undefined,
                }}
                styles={{ body: { padding: 12 } }}
              >
                <Space size={6} wrap>
                  <Tag color={LIST_COLORS[item.code] ?? 'default'}>{item.code}</Tag>
                  {item.version && <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>{item.version} 版</span>}
                </Space>
                <div style={{ fontSize: 14, fontWeight: 600, marginTop: 6 }}>{item.name}</div>
                <div style={{ fontSize: 12, color: 'var(--text-tertiary)', marginTop: 4 }}>{item.authority || '—'}</div>
              </Card>
            )
          })}
        </Space>
      </Col>

      <Col xs={24} lg={17} xxl={18}>
        <Card
          size="small"
          title={active ? `${active.name}（${active.version ?? '—'}）` : '清单条目'}
          extra={
            <Input.Search
              allowClear
              placeholder="按 CAS 号或物质名称搜索"
              style={{ width: 260 }}
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              onSearch={(value) => {
                setSearchText(value.trim())
                setPage(1)
              }}
            />
          }
        >
          {active?.description && (
            <Typography.Paragraph type="secondary" style={{ fontSize: 12, marginBottom: 12 }}>
              {active.description}
            </Typography.Paragraph>
          )}

          <Table<SaRegulatoryHit>
            size="small"
            rowKey="id"
            columns={columns}
            dataSource={pageData?.items ?? []}
            loading={hitsQuery.isFetching}
            locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有匹配的条目" /> }}
            pagination={{
              current: pageData?.page ?? page,
              pageSize: PAGE_SIZE,
              total: pageData?.total ?? 0,
              showSizeChanger: false,
              showTotal: (total) => `共 ${total} 条`,
              onChange: (next) => setPage(next),
            }}
          />
        </Card>
      </Col>
    </Row>
  )
}