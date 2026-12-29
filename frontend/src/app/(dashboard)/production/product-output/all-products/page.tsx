'use client'

import { useState } from 'react'
import { Card, Row, Col, Typography, Spin, Empty, Input } from 'antd'
import { SearchOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { PageContainer, PageHeader } from '@/components/ui'
import { DataUnavailable } from '@/components/common/DataUnavailable'
import { fetchAllProductOutputs } from '@/lib/production/product-output-stats'
import { queryKeys } from '@/lib/query/keys'
// ProductOutput 由 @/lib/production/product-output-stats 内部收窄，页面不再直接引用

const { Text } = Typography

interface ProductOutputAggregate {
  product_id: string
  product_name: string
  total_weight: number
  total_batches: number
  workshops: Array<{
    workshop: string
    weight: number
    batches: number
  }>
}

export default function AllProductsPage() {
  const router = useRouter()
  const [searchText, setSearchText] = useState('')

  const {
    data: products = [],
    isLoading: loading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: queryKeys.productOutputAllProducts,
    queryFn: async (): Promise<ProductOutputAggregate[]> => {
      // 分页拉全量：单页 200 条会把合计算小
      const records = await fetchAllProductOutputs()
      const productMap = new Map<string, ProductOutputAggregate>()

      // 聚合用不可变更新：不改已放进 Map 的对象，避免 React DevTools 里状态被"原地改"
      records.forEach((record) => {
        const key = record.product_name
        const prev = productMap.get(key) ?? {
          product_id: record.product_id || '',
          product_name: record.product_name,
          total_weight: 0,
          total_batches: 0,
          workshops: [],
        }
        const workshopIdx = prev.workshops.findIndex((w) => w.workshop === record.workshop)
        const workshops =
          workshopIdx >= 0
            ? prev.workshops.map((w, index) =>
                index === workshopIdx ? { ...w, weight: w.weight + record.weight, batches: w.batches + 1 } : w,
              )
            : [...prev.workshops, { workshop: record.workshop, weight: record.weight, batches: 1 }]

        productMap.set(key, {
          ...prev,
          total_weight: prev.total_weight + record.weight,
          total_batches: prev.total_batches + 1,
          workshops,
        })
      })

      return Array.from(productMap.values())
    },
  })

  const filteredProducts = products.filter((p) =>
    p.product_name.toLowerCase().includes(searchText.toLowerCase()),
  )

  const handleProductClick = (product: ProductOutputAggregate) => {
    router.push(`/production/product-output/product/${encodeURIComponent(product.product_name)}`)
  }

  return (
    <PageContainer variant="list">
      <PageHeader
        title="全部产品"
        subtitle="跨车间查看产品产量统计"
        breadcrumbs={[
          { label: '产品管理', href: '/production/product-output' },
          { label: '全部产品' },
        ]}
        actions={
          <Input
            placeholder="搜索产品名称"
            prefix={<SearchOutlined />}
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            style={{ width: 250 }}
            allowClear
          />
        }
      />

      {loading ? (
        <div className="flex h-64 items-center justify-center">
          <Spin size="large" />
        </div>
      ) : isError ? (
        <DataUnavailable error={error} onRetry={() => void refetch()} />
      ) : filteredProducts.length === 0 ? (
        <Empty description={products.length === 0 ? '暂无产品数据' : '没有找到匹配的产品'} />
      ) : (
        <Row gutter={[16, 16]}>
          {filteredProducts.map((product) => (
            <Col key={product.product_id || product.product_name} xs={24} sm={12} md={8} lg={6}>
              <Card
                hoverable
                onClick={() => handleProductClick(product)}
                className="h-full"
              >
                <Card.Meta
                  title={
                    <Text strong className="text-[length:var(--fs-title)]">
                      {product.product_name}
                    </Text>
                  }
                  description={
                    <div className="mt-2">
                      <div className="text-sm">
                        <span className="text-[var(--text-secondary)]">总产量：</span>
                        <span className="font-semibold text-[var(--text-primary)]">
                          {product.total_weight.toFixed(2)} kg
                        </span>
                      </div>
                      <div className="text-sm">
                        <span className="text-[var(--text-secondary)]">总批次：</span>
                        <span className="font-semibold text-[var(--text-primary)]">
                          {product.total_batches} 批
                        </span>
                      </div>
                      <div className="mt-2 text-sm">
                        <span className="text-[var(--text-secondary)]">涉及车间：</span>
                        <span className="text-[var(--text-primary)]">
                          {product.workshops.map((w) => w.workshop).join('、')}
                        </span>
                      </div>
                    </div>
                  }
                />
              </Card>
            </Col>
          ))}
        </Row>
      )}
    </PageContainer>
  )
}