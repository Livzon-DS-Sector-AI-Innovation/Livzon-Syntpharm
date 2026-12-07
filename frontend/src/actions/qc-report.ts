'use server'

/**
 * 质量检验台账：写操作。
 *
 * 写操作一律走这里（Server Action）→ lib/api/server/qc-report.ts → 后端，
 * 与仓库约定一致：客户端组件不直接 fetch 写接口。
 * 唯一例外是「导入提交」的 SSE 进度流（流式响应豁免），见 lib/api/client/qc-report.ts。
 */

import { revalidatePath } from 'next/cache'

import {
  createQcBatch,
  createQcProduct,
  deleteQcProduct,
  importQcBatches,
  rejudgeQcProduct,
  updateQcItem,
} from '@/lib/api/server/qc-report'
import type {
  QcBatchCreateInput,
  QcBatchImportResult,
  QcBatchRow,
  QcItem,
  QcItemUpdatePayload,
  QcProduct,
  QcProductCreateInput,
  QcRejudgeResult,
} from '@/types/qc-report'

const REVALIDATE_PATH = '/quality/inspection'

export async function createQcProductAction(input: QcProductCreateInput): Promise<QcProduct> {
  const product = await createQcProduct(input)
  revalidatePath(REVALIDATE_PATH)
  return product
}

export async function updateQcItemAction(
  itemId: string,
  input: QcItemUpdatePayload,
): Promise<QcItem> {
  return updateQcItem(itemId, input)
}

export async function createQcBatchAction(
  productId: string,
  input: QcBatchCreateInput,
): Promise<QcBatchRow> {
  const batch = await createQcBatch(productId, input)
  revalidatePath(REVALIDATE_PATH)
  return batch
}

export async function rejudgeQcProductAction(productId: string): Promise<QcRejudgeResult> {
  return rejudgeQcProduct(productId)
}

export async function deleteQcProductAction(productId: string): Promise<void> {
  await deleteQcProduct(productId)
  revalidatePath(REVALIDATE_PATH)
}

export async function importQcBatchesAction(
  productId: string,
  file: File,
  mode: 'append' | 'update' = 'append',
): Promise<QcBatchImportResult> {
  const result = await importQcBatches(productId, file, mode)
  revalidatePath(REVALIDATE_PATH)
  return result
}
