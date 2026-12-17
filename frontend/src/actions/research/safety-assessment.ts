'use server'

import { revalidatePath } from 'next/cache'

import {
  createSaMaterial,
  createSaProject,
  createSaReaction,
  deleteSaMaterial,
  deleteSaReaction,
  deleteSaReportTemplate,
  draftSaReportProse,
  importSaRegulatoryList,
  deleteSaRegulatoryList,
  cleanupSaReportExports,
  deleteSaReportExport,
  toggleSaRegulatoryList,
  updateSaProjectInfo,
  checkSaRegulatoryBatch,
  exportProjectReport,
  exportSaReport,
  fetchSaReportTemplates,
  uploadSaReportTemplate,
  fetchSaAssessmentJob,
  fetchSaThermalGrading,
  generateHazopGrid,
  patchHazopDeviation,
  reparseSaEquation,
  startCasLookup,
  setSaThermalWaiver,
  submitSaAssessment,
  submitSaProjectBatchAssess,
  startProcessExtract,
  startSdsParse,
  submitHazopContent,
  uploadHeatReport,
  updateSaMaterial,
  updateSaReaction,
  uploadSaFile,
  upsertSaThermal,
  fetchSaMaterialDuplicates,
  fetchSaMaterialQuantities,
  applySaMaterialQuantities,
} from '@/lib/api/server/research/safety-assessment'
import type {
  SaFileKind,
  SaReportTemplate,
  SaHazopDeviationInput,
  SaGbtThermalResult,
  SaMaterialInput,
  SaRegulatoryBatchResult,
  SaRegulatoryImportReport,
  SaDuplicateGroup,
  SaMaterialRead,
  SaProjectCreateInput,
  SaProjectInfo,
  SaQuantityProposal,
  SaReactionInput,
  SaReactionRead,
  SaThermalParams,
  SaThermalStudyRead,
  SaUploadResult,
  SaBatchAssessItem,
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

/** 在安全评估页新建研发项目：数据写入 research.rd_projects，与研发项目模块共用同一份主数据 */
export async function createSaProjectAction(input: SaProjectCreateInput): Promise<SaWriteResult<SaProjectInfo>> {
  try {
    const data = await createSaProject(input)
    revalidatePath(LIST_PATH)
    return { ok: true, data }
  } catch (error) {
    return { ok: false, message: toMessage(error, '创建项目失败') }
  }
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
  reportPage?: string | null,
): Promise<SaWriteResult<SaThermalSavePayload>> {
  let study: SaThermalStudyRead
  try {
    study = await upsertSaThermal(reactionId, params, studyRef, notes, reportPage)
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

/** 触发物料 CAS 补全（后端异步查 PubChem，前端轮询物料表） */
export async function lookupCasAction(reactionId: string): Promise<SaVoidResult> {
  try {
    await startCasLookup(reactionId)
    return { ok: true, message: '已提交 CAS 查询，正在逐个查询（每条约 2~5 秒）' }
  } catch (error) {
    return { ok: false, message: toMessage(error, '提交 CAS 查询失败') }
  }
}

/** 触发工艺描述提取（后端异步执行，前端轮询物料清单是否增加） */
export async function extractProcessAction(reactionId: string): Promise<SaVoidResult> {
  try {
    await startProcessExtract(reactionId)
    return { ok: true, message: '已提交提取，AI 处理中（约 30~60 秒）' }
  } catch (error) {
    return { ok: false, message: toMessage(error, '提交提取失败') }
  }
}

/** 触发 SDS 解析（后端异步执行，前端稍后刷新列表查看结果） */
export async function parseSdsAction(reactionId: string, fileId: string): Promise<SaVoidResult> {
  try {
    await startSdsParse(reactionId, fileId)
    revalidatePath(LIST_PATH)
    return { ok: true, message: '已提交解析，请稍后刷新查看结果' }
  } catch (error) {
    return { ok: false, message: toMessage(error, '提交解析失败') }
  }
}

/**
 * 上传评估附件。
 *
 * 客户端把 `File` 放进 FormData 提交；文件名单独放在 `file_name` 字段，
 * 因为表单里的 File 对象经序列化后不一定保留原始名字。
 */
export async function uploadSaFileAction(
  reactionId: string,
  kind: SaFileKind,
  formData: FormData,
): Promise<SaWriteResult<SaUploadResult>> {
  const file = formData.get('file')
  if (!(file instanceof Blob) || file.size === 0) {
    return { ok: false, message: '请选择要上传的文件' }
  }
  const rawName = formData.get('file_name')
  const fileName = typeof rawName === 'string' && rawName ? rawName : 'upload'
  const rawCas = formData.get('cas_number')
  const casNumber = typeof rawCas === 'string' && rawCas.trim() ? rawCas.trim() : null

  try {
    const data = await uploadSaFile(kind, reactionId, file, fileName, casNumber)
    revalidatePath(LIST_PATH)
    return { ok: true, data }
  } catch (error) {
    return { ok: false, message: toMessage(error, '上传失败') }
  }
}
/** 生成 HAZOP 网格（覆盖上一轮） */
export async function generateHazopGridAction(reactionId: string): Promise<SaVoidResult> {
  try {
    const summary = await generateHazopGrid(reactionId)
    return {
      ok: true,
      message: `网格已生成：${summary.node_count} 个节点、${summary.deviation_count} 条偏差（其中 ${summary.applicable_count} 条适用）`,
    }
  } catch (error) {
    return { ok: false, message: toMessage(error, '生成网格失败') }
  }
}

/** 提交 HAZOP 内容生成（异步，逐批调用模型） */
export async function submitHazopContentAction(reactionId: string): Promise<SaVoidResult> {
  try {
    await submitHazopContent(reactionId)
    return { ok: true, message: '已提交内容生成，数百条偏差可能需要几分钟' }
  } catch (error) {
    return { ok: false, message: toMessage(error, '提交内容生成失败') }
  }
}

/** 人工修订一条 HAZOP 偏差 */
export async function updateHazopDeviationAction(
  deviationId: string,
  payload: SaHazopDeviationInput,
): Promise<SaVoidResult> {
  try {
    await patchHazopDeviation(deviationId, payload)
    return { ok: true, message: '已保存' }
  } catch (error) {
    return { ok: false, message: toMessage(error, '保存失败') }
  }
}

export type SaReportExportResult =
  | { ok: true; objectKey: string; fileName: string }
  | { ok: false; message: string }

/** 导出报告：只负责生成文件，下载由前端打开附件代理完成 */
export async function exportReportAction(reactionId: string): Promise<SaReportExportResult> {
  try {
    const result = await exportSaReport(reactionId)
    return { ok: true, objectKey: result.object_key, fileName: result.file_name }
  } catch (error) {
    return { ok: false, message: toMessage(error, '导出报告失败') }
  }
}

/** 上传放热报告 PDF，由后端异步识别 8 个参数 */
export async function parseHeatReportAction(reactionId: string, formData: FormData): Promise<SaVoidResult> {
  try {
    await uploadHeatReport(reactionId, formData)
    return { ok: true, message: '已提交识别，通常 30~60 秒完成' }
  } catch (error) {
    return { ok: false, message: toMessage(error, '上传报告失败') }
  }
}

export type SaTemplateActionResult =
  | { ok: true; templates: SaReportTemplate[] }
  | { ok: false; message: string }

/** 替换报告母本；成功后直接返回最新列表，前端不必再拉一次 */
export async function uploadReportTemplateAction(formData: FormData): Promise<SaTemplateActionResult> {
  try {
    await uploadSaReportTemplate(formData)
    const templates = await fetchSaReportTemplates()
    revalidatePath(LIST_PATH)
    return { ok: true, templates }
  } catch (error) {
    return { ok: false, message: toMessage(error, '上传母本失败') }
  }
}

/** 作废当前母本（后端会恢复内置母本） */
export async function deleteReportTemplateAction(templateId: string): Promise<SaTemplateActionResult> {
  try {
    const templates = await deleteSaReportTemplate(templateId)
    revalidatePath(LIST_PATH)
    return { ok: true, templates }
  } catch (error) {
    return { ok: false, message: toMessage(error, '作废母本失败') }
  }
}

/** 重新解析结构文件：回填方程式与物料结构式 */
export async function reparseEquationAction(reactionId: string): Promise<SaVoidResult> {
  try {
    const result = await reparseSaEquation(reactionId)
    revalidatePath(LIST_PATH)
    return {
      ok: true,
      message: `已重新解析：识别 ${result.substances} 个物质，补齐 ${result.materials_backfilled} 条物料结构式`,
    }
  } catch (error) {
    return { ok: false, message: toMessage(error, '重新解析失败') }
  }
}

/** 导出项目级报告（全部反应步骤汇总） */
export async function exportProjectReportAction(
  projectId: string,
  layout: 'template' | 'summary' = 'template',
): Promise<{ ok: true; objectKey: string; fileName: string } | { ok: false; message: string }> {
  try {
    const result = await exportProjectReport(projectId, layout)
    return { ok: true, objectKey: result.object_key, fileName: result.file_name }
  } catch (error) {
    return { ok: false, message: toMessage(error, '导出项目报告失败') }
  }
}

/** 发起一键评估：返回 run_id 供前端轮询进度 */
export async function runAssessmentAction(
  reactionId: string,
): Promise<{ ok: true; runId: string; reused: boolean } | { ok: false; message: string }> {
  try {
    const result = await submitSaAssessment(reactionId)
    revalidatePath(LIST_PATH)
    return { ok: true, runId: result.run_id, reused: result.reused }
  } catch (error) {
    return { ok: false, message: toMessage(error, '发起评估失败') }
  }
}

export interface SaAssessmentJobView {
  status: string
  stage: string | null
  stageIndex: number
  stageTotal: number
  finished: boolean
  grade: string | null
  error: string | null
}

/** 查询评估进度（供客户端轮询） */
export async function getAssessmentJobAction(runId: string): Promise<SaAssessmentJobView | null> {
  try {
    const job = await fetchSaAssessmentJob(runId)
    return {
      status: job.status,
      stage: job.stage,
      stageIndex: job.stage_index,
      stageTotal: job.stage_total,
      finished: job.finished,
      grade: job.grade,
      error: job.error,
    }
  } catch {
    return null
  }
}

/** 重新起草报告正文（模型起草，可能耗时十几秒） */
export async function draftReportProseAction(reactionId: string): Promise<SaVoidResult> {
  try {
    await draftSaReportProse(reactionId)
    revalidatePath(LIST_PATH)
    return { ok: true, message: '正文已重新起草，下次导出报告生效' }
  } catch (error) {
    return { ok: false, message: toMessage(error, '起草正文失败') }
  }
}

/* ---------------------------------------------------- 法规清单管理 */

/** 导入法规清单并返回校验报告 */
export async function importRegulatoryListAction(formData: FormData): Promise<
  { ok: true; report: SaRegulatoryImportReport } | { ok: false; message: string }
> {
  const file = formData.get('file')
  const name = String(formData.get('name') ?? '').trim()
  if (!name) return { ok: false, message: '请填写清单名称' }
  if (!(file instanceof Blob) || file.size === 0) return { ok: false, message: '请选择要上传的文件' }

  try {
    const report = await importSaRegulatoryList({
      name,
      file,
      fileName: (file as File).name ?? '清单.csv',
      authority: String(formData.get('authority') ?? '').trim() || null,
      version: String(formData.get('version') ?? '').trim() || null,
      description: String(formData.get('description') ?? '').trim() || null,
      mode: (String(formData.get('mode') ?? 'overwrite') as 'overwrite' | 'new_version') ?? 'overwrite',
    })
    revalidatePath(LIST_PATH)
    revalidatePath('/research/safety-assessment/regulatory')
    return { ok: true, report }
  } catch (error) {
    return { ok: false, message: toMessage(error, '导入法规清单失败') }
  }
}

/** 删除法规清单（软删） */
export async function deleteRegulatoryListAction(listId: string): Promise<SaVoidResult> {
  try {
    await deleteSaRegulatoryList(listId)
    revalidatePath(LIST_PATH)
    revalidatePath('/research/safety-assessment/regulatory')
    return { ok: true, message: '已删除（历史报告不受影响）' }
  } catch (error) {
    return { ok: false, message: toMessage(error, '删除失败') }
  }
}

/** 启用 / 停用法规清单 */
export async function toggleRegulatoryListAction(listId: string, active: boolean): Promise<SaVoidResult> {
  try {
    await toggleSaRegulatoryList(listId, active)
    revalidatePath('/research/safety-assessment/regulatory')
    return { ok: true, message: active ? '已启用' : '已停用' }
  } catch (error) {
    return { ok: false, message: toMessage(error, '操作失败') }
  }
}

/** 批量检查（服务端动作，供客户端按钮调用） */
export async function runRegulatoryBatchAction(
  projectId?: string | null,
): Promise<{ ok: true; result: SaRegulatoryBatchResult } | { ok: false; message: string }> {
  try {
    const result = await checkSaRegulatoryBatch(projectId ?? null)
    return { ok: true, result }
  } catch (error) {
    return { ok: false, message: toMessage(error, '批量检查失败') }
  }
}

/** 删除一条历史导出记录 */
export async function deleteReportExportAction(exportId: string): Promise<SaVoidResult> {
  try {
    await deleteSaReportExport(exportId)
    return { ok: true, message: '已删除记录（文件保留，可联系管理员恢复）' }
  } catch (error) {
    return { ok: false, message: toMessage(error, '删除失败') }
  }
}

/** 更新项目主数据（安全评估页直接改品种/CAS/阶段等，不必跳去做研发主数据维护） */
export async function updateProjectInfoAction(
  projectId: string,
  payload: Record<string, unknown>,
): Promise<SaVoidResult> {
  try {
    await updateSaProjectInfo(projectId, payload)
    revalidatePath(LIST_PATH)
    revalidatePath(`/research/safety-assessment/projects/${projectId}`)
    return { ok: true, message: '项目信息已更新' }
  } catch (error) {
    return { ok: false, message: toMessage(error, '更新项目信息失败') }
  }
}

/** 预览投料量抽取结果 */
export async function previewQuantitiesAction(
  reactionId: string,
): Promise<{ ok: true; items: SaQuantityProposal[] } | { ok: false; message: string }> {
  try {
    const items = await fetchSaMaterialQuantities(reactionId)
    return { ok: true, items }
  } catch (error) {
    return { ok: false, message: toMessage(error, '提取投料量失败') }
  }
}

/** 应用用户勾选的投料量 */
export async function applyQuantitiesAction(
  reactionId: string,
  items: { material_id: string; mass: number | null; equivalents: number | null }[],
): Promise<SaVoidResult> {
  try {
    const result = await applySaMaterialQuantities(reactionId, items)
    revalidatePath(LIST_PATH)
    return { ok: true, message: `已写入 ${result.updated} 条物料的投料量` }
  } catch (error) {
    return { ok: false, message: toMessage(error, '写入投料量失败') }
  }
}

/** 拉取疑似重复物料（只提示） */
export async function fetchDuplicatesAction(
  reactionId: string,
): Promise<{ ok: true; groups: SaDuplicateGroup[] } | { ok: false; message: string }> {
  try {
    const groups = await fetchSaMaterialDuplicates(reactionId)
    return { ok: true, groups }
  } catch (error) {
    return { ok: false, message: toMessage(error, '检测重复物料失败') }
  }
}

/** 项目级批量评估 */
export async function runProjectBatchAssessAction(
  projectId: string,
): Promise<{ ok: true; items: SaBatchAssessItem[] } | { ok: false; message: string }> {
  try {
    const items = await submitSaProjectBatchAssess(projectId)
    return { ok: true, items }
  } catch (error) {
    return { ok: false, message: toMessage(error, '批量评估提交失败') }
  }
}

/** 批量清理历史导出记录 */
export async function cleanupReportExportsAction(payload: {
  project_id?: string
  reaction_id?: string
  keep_latest?: number
  before_days?: number
  remove_files?: boolean
}): Promise<{ ok: true; message: string } | { ok: false; message: string }> {
  try {
    const result = await cleanupSaReportExports(payload)
    const suffix = result.files_removed ? `，同时删除 ${result.files_removed} 个文件` : ''
    return { ok: true, message: `已清理 ${result.deleted} 条记录，保留 ${result.kept} 条${suffix}` }
  } catch (error) {
    return { ok: false, message: toMessage(error, '清理失败') }
  }
}

/** 标记/取消免于量热测试 */
export async function setThermalWaiverAction(
  reactionId: string,
  payload: { waived: boolean; reason?: string | null },
): Promise<SaVoidResult> {
  try {
    await setSaThermalWaiver(reactionId, payload)
    revalidatePath(LIST_PATH)
    return { ok: true, message: payload.waived ? '已标记为免于量热测试' : '已取消免量热标记' }
  } catch (error) {
    return { ok: false, message: toMessage(error, '保存失败') }
  }
}
