'use server'

import { revalidatePath } from 'next/cache'

import {
  createSaMaterial,
  createSaReaction,
  deleteSaMaterial,
  deleteSaReaction,
  fetchSaThermalGrading,
  updateSaMaterial,
  updateSaReaction,
  upsertSaThermal,
} from '@/lib/api/server/research/safety-assessment'
import type {
  SaGbtThermalResult,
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

/** 保存放热参数后返回的结果：记录本体 + 重新算出的五项评级 */
export interface SaThermalSavePayload {
  study: SaThermalStudyRead
  /** 评级计算失败时为 null：参数已保存成功，不应因此回报失败 */
  grading: SaGbtThermalResult | null
}

export async function saveThermalAction(
  reactionId: string,
  params: SaThermalParams,
  studyRef?: string | null,
  notes?: string | null,
): Promise<SaWriteResult<SaThermalSavePayload>> {
  let study: SaThermalStudyRead
  try {
    study = await upsertSaThermal(reactionId, params, studyRef, notes)
  } catch (error) {
    return { ok: false, message: toMessage(error, '保存放热参数失败') }
  }

  // 参数已落库，评级只是派生展示：算不出来时降级为 null，不让保存显示为失败。
  let grading: SaGbtThermalResult | null = null
  try {
    grading = await fetchSaThermalGrading(reactionId)
  } catch {
    grading = null
  }

  revalidatePath(LIST_PATH)
  return { ok: true, data: { study, grading } }
}

/** 单独重算评级（页面上「重新计算」按钮用） */
export async function fetchThermalGradingAction(reactionId: string): Promise<SaWriteResult<SaGbtThermalResult>> {
  try {
    return { ok: true, data: await fetchSaThermalGrading(reactionId) }
  } catch (error) {
    return { ok: false, message: toMessage(error, '评级计算失败') }
  }
}