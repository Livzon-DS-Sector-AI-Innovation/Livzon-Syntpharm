'use client'

import { useEffect, useState } from 'react'
import { Card, Row, Col, Typography, Spin, Empty, Input } from 'antd'
import { SearchOutlined } from '@ant-design/icons'
import { useRouter } from 'next/navigation'
import { PageContainer, PageHeader } from '@/components/ui'
import { getProductOutputs } from '@/actions/product-output'
import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import type { ProductOutput } from '@/types/product-output'

const { Text } = Typography

interface ProductInfo {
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
  const { message } = useAppError()
  const router = useRouter()
  const [products, setProducts] = useState<ProductInfo[]>([])
  const [loading, setLoading] = useState(true)
  const [searchText, setSearchText] = useState('')

  useEffect(() => {
    // 只在首次挂载时加载全量产品：loadAllProducts 每次渲染都是新引用，
    // 放进依赖会导致无限重取，这里显式声明「只跑一次」。
    void loadAllProducts()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const loadAllProducts = async () => {
    setLoading(true)
    try {
      const response = await getProductOutputs({ page_size: 200 })

      if (response.code === 200 && response.data) {
        const records = response.data as ProductOutput[]
        const productMap = new Map<string, ProductInfo>()

        records.forEach((record) => {
          const key = record.product_name

          if (!productMap.has(key)) {
            productMap.set(key, {
              product_id: record.product_id || '',
              product_name: record.product_name,
              total_weight: 0,
              total_batches: 0,
              workshops: [],
            })
          }

          const product = productMap.get(key)!
          product.total_weight += record.weight
          product.total_batches += 1

          const workshopIdx = product.workshops.findIndex((w) => w.workshop === record.workshop)
          if (workshopIdx >= 0) {
            product.workshops[workshopIdx].weight += record.weight
            product.workshops[workshopIdx].batches += 1
          } else {
            product.workshops.push({
              workshop: record.workshop,
              weight: record.weight,
              batches: 1,
            })
          }
        })

        setProducts(Array.from(productMap.values()))
      } else {
        message.error(formatError({ message: response.message }, '加载数据失败'))
      }
    } catch (error) {
      console.error('加载产品数据失败:', error)
      message.error('加载数据失败，请检查网络连接')
    } finally {
      setLoading(false)
    }
  }

  const filteredProducts = products.filter((p) =>
    p.product_name.toLowerCase().includes(searchText.toLowerCase()),
  )

  const handleProductClick = (product: ProductInfo) => {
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
                    <Text strong style={{ fontSize: 16 }}>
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