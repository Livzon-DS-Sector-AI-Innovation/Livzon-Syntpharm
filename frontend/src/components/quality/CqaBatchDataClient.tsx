'use client'

import { BatchDataClient } from '@/components/quality/BatchDataClient'
import type { CpvParameter, CpvProduct } from '@/types/quality-cpv'

interface Props {
  productId: string
  initialProduct: CpvProduct
  initialParameters: CpvParameter[]
}

/** CQA 批次数据页：公共骨架固定按 CQA 数据类型取数与展示 */
export function CqaBatchDataClient(props: Props) {
  return <BatchDataClient {...props} dataType="CQA" />
}
