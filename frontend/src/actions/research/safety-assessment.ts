'use server'

import { revalidatePath } from 'next/cache'

import {
  createSaMaterial,
  createSaReaction,
  deleteSaMaterial,
  deleteSaReaction,
  updateSaMaterial,
  updateSaReaction,
  upsertSaThermal,
} from '@/lib/api/server/research/safety-assessment'
import type {
  SaMaterialInput,
  SaMaterialRead,
  SaReactionInput,
  SaReactionRead,
  SaThermalParams,
  SaThermalStudyRead,
} from '@/types/research/safety-assessment'

/**
 * 反应安全评估的写操作（Server Actions）。
 *
 * 约定：
 * - 不把后端异常抛给客户端组件（避免整页 error boundary），统一转成 `{ok:false,message}`；
 * - 成功后 revalidatePath 让总览页的统计重新计算；
 * - 后端权限校验仍在 API 层（`research:safety-assessment:*`），这里不做二次判断。
 */

const LIST_PATH = '/research/safety-assessment'

export type SaWriteResult<T> = { ok: true; data: T } | { ok: false; message: string }
export type SaVoidResult = { ok: true; message?: string } | { ok: false; message: string }

function toMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message
  return fallback
}

export async function createReactionAction(
  projectId: string,
  input: SaReactionInput,
): Promise<SaWriteResult<SaReactionRead>> {
  try {
    const data = await createSaReaction(projectId, input)
    revalidatePath(LIST_PATH)
    return { ok: true, data }
  } catch (error) {
    return { ok: false, message: toMessage(error, '创建反应失败') }
  }
}

export async function updateReactionAction(
  reactionId: string,
  input: Partial<SaReactionInput>,
): Promise<SaWriteResult<SaReactionRead>> {
  try {
    const data = await updateSaReaction(reactionId, input)
    revalidatePath(LIST_PATH)
    return { ok: true, data }
  } catch (error) {
    return { ok: false, message: toMessage(error, '更新反应失败') }
  }
}

export async function deleteReactionAction(reactionId: string): Promise<SaVoidResult> {
  try {
    await deleteSaReaction(reactionId)
    revalidatePath(LIST_PATH)
    return { ok: true, message: '反应已删除' }
  } catch (error) {
    return { ok: false, message: toMessage(error, '删除反应失败') }
  }
}

export async function createMaterialAction(
  reactionId: string,
  input: SaMaterialInput,
): Promise<SaWriteResult<SaMaterialRead>> {
  try {
    const data = await createSaMaterial(reactionId, input)
    revalidatePath(LIST_PATH)
    return { ok: true, data }
  } catch (error) {
    return { ok: false, message: toMessage(error, '新增物料失败') }
  }
}

export async function updateMaterialAction(
  reactionId: string,
  materialId: string,
  input: Partial<SaMaterialInput>,
): Promise<SaWriteResult<SaMaterialRead>> {
  try {
    const data = await updateSaMaterial(reactionId, materialId, input)
    revalidatePath(LIST_PATH)
    return { ok: true, data }
  } catch (error) {
    return { ok: false, message: toMessage(error, '更新物料失败') }
  }
}

export async function deleteMaterialAction(reactionId: string, materialId: string): Promise<SaVoidResult> {
  try {
    await deleteSaMaterial(reactionId, materialId)
    revalidatePath(LIST_PATH)
    return { ok: true, message: '物料已删除' }
  } catch (error) {
    return { ok: false, message: toMessage(error, '删除物料失败') }
  }
}

export async function saveThermalAction(
  reactionId: string,
  params: SaThermalParams,
  studyRef?: string | null,
  notes?: string | null,
): Promise<SaWriteResult<SaThermalStudyRead>> {
  try {
    const data = await upsertSaThermal(reactionId, params, studyRef, notes)
    revalidatePath(LIST_PATH)
    return { ok: true, data }
  } catch (error) {
    return { ok: false, message: toMessage(error, '保存放热参数失败') }
  }
}