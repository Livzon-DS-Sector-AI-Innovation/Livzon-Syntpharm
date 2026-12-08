'use client'
"use client"

import { useState } from "react"
import Link from "next/link"
import { fetchCpvProducts } from "@/lib/api/client/quality-cpv"
import { CpvProductCreateDrawer } from "@/components/quality/CpvProductCreateDrawer"
import { CpvProductWithStats } from "@/types/quality-cpv"

interface Props {
  initialProducts: CpvProductWithStats[]
}

export function CpvProductListClient({ initialProducts }: Props) {
  const [products, setProducts] = useState<CpvProductWithStats[]>(initialProducts)
  const [loading, setLoading] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)

  async function loadProducts() {
    try {
      setLoading(true)
      const result = await fetchCpvProducts({ page: 1, page_size: 50 })
      setProducts(result.items)
    } catch (err) {
      console.error(err)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="p-6 space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text-primary)]">持续工艺验证</h1>
          <p className="text-sm text-[var(--text-tertiary)] mt-1">原料药 CPV 产品管理与数据统计</p>
        </div>
        <button 
          onClick={() => setDrawerOpen(true)}
          className="px-4 py-2 bg-purple-600 text-white rounded-lg hover:bg-purple-700 text-sm font-medium">
          新增产品
        </button>
      </div>

      {loading ? (
        <div className="text-center text-[var(--text-tertiary)] py-12">加载中...</div>
      ) : (
        <div className="bg-[var(--bg-surface)] rounded-xl border border-[var(--border-default)] overflow-hidden">
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-[var(--bg-subtle)]">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-medium text-[var(--text-tertiary)] uppercase">产品名称</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-[var(--text-tertiary)] uppercase">规格</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-[var(--text-tertiary)] uppercase">工艺版本</th>
                <th className="px-4 py-3 text-center text-xs font-medium text-[var(--text-tertiary)] uppercase">CPP指标数</th>
                <th className="px-4 py-3 text-center text-xs font-medium text-[var(--text-tertiary)] uppercase">CQA指标数</th>
                <th className="px-4 py-3 text-center text-xs font-medium text-[var(--text-tertiary)] uppercase">CPP累计批次</th>
                <th className="px-4 py-3 text-center text-xs font-medium text-[var(--text-tertiary)] uppercase">CQA累计批次</th>
                <th className="px-4 py-3 text-center text-xs font-medium text-[var(--text-tertiary)] uppercase">平均CPK</th>
                <th className="px-4 py-3 text-center text-xs font-medium text-[var(--text-tertiary)] uppercase">异常批次</th>
                <th className="px-4 py-3 text-center text-xs font-medium text-[var(--text-tertiary)] uppercase">状态</th>
                <th className="px-4 py-3 text-center text-xs font-medium text-[var(--text-tertiary)] uppercase">操作</th>
              </tr>
            </thead>
            <tbody className="bg-[var(--bg-surface)] divide-y divide-gray-200">
              {products.map((product) => (
                <tr key={product.id} className="hover:bg-[var(--bg-subtle)]">
                  <td className="px-4 py-4 whitespace-nowrap text-sm font-medium text-[var(--text-primary)]">{product.name}</td>
                  <td className="px-4 py-4 whitespace-nowrap text-sm text-[var(--text-tertiary)]">{product.specification || "-"}</td>
                  <td className="px-4 py-4 whitespace-nowrap text-sm text-[var(--text-tertiary)]">{product.process_version || "-"}</td>
                  <td className="px-4 py-4 whitespace-nowrap text-sm text-center text-[var(--text-primary)]">{product.cpp_parameter_count}</td>
                  <td className="px-4 py-4 whitespace-nowrap text-sm text-center text-[var(--text-primary)]">{product.cqa_parameter_count}</td>
                  <td className="px-4 py-4 whitespace-nowrap text-sm text-center text-[var(--text-primary)]">{product.cpp_batch_count}</td>
                  <td className="px-4 py-4 whitespace-nowrap text-sm text-center text-[var(--text-primary)]">{product.cqa_batch_count}</td>
                  <td className="px-4 py-4 whitespace-nowrap text-sm text-center font-medium text-[var(--text-primary)]">
                    {product.cpk_value !== null ? product.cpk_value.toFixed(2) : "-"}
                  </td>
                  <td className="px-4 py-4 whitespace-nowrap text-sm text-center">
                    <span className={product.abnormal_batch_count > 0 ? "font-medium text-red-600" : "text-[var(--text-primary)]"}>
                      {product.abnormal_batch_count}
                    </span>
                  </td>
                  <td className="px-4 py-4 whitespace-nowrap text-center">
                    <span className={`px-2 py-1 inline-flex text-xs leading-5 font-semibold rounded-full ${product.status === "active" ? "bg-green-100 text-green-800" : "bg-[var(--bg-subtle)] text-[var(--text-primary)]"}`}>
                      {product.status === "active" ? "启用" : "停用"}
                    </span>
                  </td>
                  <td className="px-4 py-4 whitespace-nowrap text-center text-sm">
                    <Link href={`/quality/cpv/${product.id}`} className="text-purple-600 hover:text-purple-900 font-medium">
                      查看详情
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {products.length === 0 && (
            <div className="text-center py-12 text-[var(--text-tertiary)]">暂无产品数据</div>
          )}
        </div>
      )}

      <CpvProductCreateDrawer
        isOpen={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        onSuccess={loadProducts}
      />
    </div>
  )
}
