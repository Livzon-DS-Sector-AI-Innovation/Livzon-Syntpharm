/**
 * 产品产量统计的取数辅助。
 *
 * 后端 `page_size` 上限为 200，统计页面必须先逐页拉全量再做聚合；
 * 只取第一页会让「总产量 / 总批次 / 涉及车间」在数据量大时偏小。
 */

import { getProductOutputs } from '@/actions/product-output'
import type { ProductOutput, ProductOutputQueryParams } from '@/types/product-output'

const PAGE_SIZE = 200

export async function fetchAllProductOutputs(params: ProductOutputQueryParams = {}): Promise<ProductOutput[]> {
  const all: ProductOutput[] = []
  let page = 1
  let total = Number.POSITIVE_INFINITY

  while (all.length < total) {
    const response = await getProductOutputs({ ...params, page, page_size: PAGE_SIZE })
    if (response.code !== 200) {
      throw new Error(response.message || '获取产品产量失败')
    }
    const items = (response.data ?? []) as ProductOutput[]
    all.push(...items)
    total = Number(response.meta?.total ?? all.length)
    if (items.length < PAGE_SIZE) break
    page += 1
  }

  return all
}
