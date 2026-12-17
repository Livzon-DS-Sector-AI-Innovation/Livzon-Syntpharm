import { apiFetchData, getApiBaseUrl } from '@/lib/api/server/base'
import type {
  SaFileKind,
  SaGbtThermalResult,
  SaHazopGrid,
  SaHazopDeviation,
  SaHazopDeviationInput,
  SaMaterialInput,
  SaDuplicateGroup,
  SaMaterialRead,
  SaOverallRating,
  SaReportTemplate,
  SaOverviewResponse,
  SaProjectCreateInput,
  SaProjectInfo,
  SaReactionDetail,
  SaReactionInput,
  SaQuantityProposal,
  SaReactionRead,
  SaRegulatoryHit,
  SaRegulatoryBatchResult,
  SaRegulatoryImportReport,
  SaRegulatoryList,
  SaSdsFile,
  SaThermalParams,
  SaThermalStudyRead,
  SaUploadResult,
  SaBatchAssessItem,
} from '@/types/research/safety-assessment'

/**
 * 反应安全评估的服务端取数与写操作封装。
 *
 * 写操作只能从这里进（Server Action 调用），浏览器端只保留 GET，
 * 与仓库「写操作必须走 Server Actions」的约定一致。
 */

const SA_PREFIX = '/api/v1/research/safety-assessment'

function saUrl(path: string): string {
  return `${getApiBaseUrl()}${SA_PREFIX}${path}`
}

/** 首屏总览（无筛选），筛选后的重新取数走 client 封装 */
export async function fetchSafetyOverview(): Promise<SaOverviewResponse> {
  return apiFetchData<SaOverviewResponse>(saUrl('/overview'))
}

/** 研发项目基本信息（工作台头部：项目名、编号、负责人、阶段） */
export async function fetchSaProject(projectId: string): Promise<SaProjectInfo> {
  return apiFetchData<SaProjectInfo>(`${getApiBaseUrl()}/api/v1/research/rd-projects/${projectId}`)
}

/**
 * 新建研发项目。
 *
 * 安全评估页的入口也写研发主数据（`research.rd_projects`），不另建一套项目表，
 * 否则研发项目模块与安全评估会各有一套互不相通的项目。
 */
export async function createSaProject(input: SaProjectCreateInput): Promise<SaProjectInfo> {
  return apiFetchData<SaProjectInfo>(`${getApiBaseUrl()}/api/v1/research/rd-projects`, {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

/** 项目下的反应步骤列表（按步骤号升序） */
export async function fetchSaReactionList(projectId: string): Promise<SaReactionRead[]> {
  return apiFetchData<SaReactionRead[]>(saUrl(`/projects/${projectId}/reactions`))
}

/** 单个反应的完整详情（含物料清单与放热记录） */
export async function fetchSaReactionDetail(reactionId: string): Promise<SaReactionDetail> {
  return apiFetchData<SaReactionDetail>(saUrl(`/reactions/${reactionId}`))
}

export async function createSaReaction(projectId: string, input: SaReactionInput): Promise<SaReactionRead> {
  return apiFetchData<SaReactionRead>(saUrl('/reactions'), {
    method: 'POST',
    body: JSON.stringify({ project_id: projectId, ...input }),
  })
}

export async function updateSaReaction(
  reactionId: string,
  input: Partial<SaReactionInput>,
): Promise<SaReactionRead> {
  return apiFetchData<SaReactionRead>(saUrl(`/reactions/${reactionId}`), {
    method: 'PUT',
    body: JSON.stringify(input),
  })
}

export async function deleteSaReaction(reactionId: string): Promise<void> {
  await apiFetchData<{ id: string }>(saUrl(`/reactions/${reactionId}`), { method: 'DELETE' })
}

export async function createSaMaterial(reactionId: string, input: SaMaterialInput): Promise<SaMaterialRead> {
  return apiFetchData<SaMaterialRead>(saUrl(`/reactions/${reactionId}/materials`), {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export async function updateSaMaterial(
  reactionId: string,
  materialId: string,
  input: Partial<SaMaterialInput>,
): Promise<SaMaterialRead> {
  return apiFetchData<SaMaterialRead>(saUrl(`/reactions/${reactionId}/materials/${materialId}`), {
    method: 'PUT',
    body: JSON.stringify(input),
  })
}

export async function deleteSaMaterial(reactionId: string, materialId: string): Promise<void> {
  await apiFetchData<{ id: string }>(saUrl(`/reactions/${reactionId}/materials/${materialId}`), {
    method: 'DELETE',
  })
}

export async function upsertSaThermal(
  reactionId: string,
  params: SaThermalParams,
  studyRef?: string | null,
  notes?: string | null,
  reportPage?: string | null,
): Promise<SaThermalStudyRead> {
  return apiFetchData<SaThermalStudyRead>(saUrl(`/reactions/${reactionId}/thermal`), {
    method: 'PUT',
    body: JSON.stringify({
      params,
      study_ref: studyRef ?? null,
      notes: notes ?? null,
      report_page: reportPage ?? null,
    }),
  })
}

/** GB/T 42300 五项评级（纯计算，不写库） */
export async function fetchSaThermalGrading(reactionId: string): Promise<SaGbtThermalResult> {
  return apiFetchData<SaGbtThermalResult>(saUrl(`/reactions/${reactionId}/thermal/grading`))
}

/**
 * 上传评估附件（multipart）。
 *
 * 四类附件共用同一形态，只有 SDS 额外带 `cas_number` 查询参数（用于关联危害档案）。
 * 上传结构文件时后端会顺手解析方程式并写回配平结论。
 */
export async function uploadSaFile(
  kind: SaFileKind,
  reactionId: string,
  file: Blob,
  fileName: string,
  casNumber?: string | null,
): Promise<SaUploadResult> {
  const form = new FormData()
  form.append('file', file, fileName)
  const query = kind === 'sds' && casNumber ? `?${new URLSearchParams({ cas_number: casNumber })}` : ''
  return apiFetchData<SaUploadResult>(saUrl(`/reactions/${reactionId}/files/${kind}${query}`), {
    method: 'POST',
    body: form,
  })
}

/** 反应相关的 SDS 列表（首屏服务端取，避免加载闪烁） */
export async function fetchSaSdsList(reactionId: string): Promise<SaSdsFile[]> {
  return apiFetchData<SaSdsFile[]>(saUrl(`/reactions/${reactionId}/sds`))
}

/** 四类法规清单（清单浏览页与工作台共用） */
export async function fetchSaRegulatoryLists(): Promise<SaRegulatoryList[]> {
  return apiFetchData<SaRegulatoryList[]>(saUrl('/regulatory/lists'))
}

/** 该反应物料的法规命中（工作台概览展示） */
export async function fetchSaReactionRegulatoryHits(reactionId: string): Promise<SaRegulatoryHit[]> {
  return apiFetchData<SaRegulatoryHit[]>(saUrl(`/reactions/${reactionId}/regulatory-hits`))
}

/** 触发物料 CAS 补全（后端异步执行，立即返回） */
export async function startCasLookup(reactionId: string): Promise<{ reaction_id: string; status: string }> {
  return apiFetchData<{ reaction_id: string; status: string }>(saUrl(`/reactions/${reactionId}/materials/lookup-cas`), {
    method: 'POST',
  })
}

/** 触发工艺描述提取（后端异步执行，立即返回） */
export async function startProcessExtract(reactionId: string): Promise<{ reaction_id: string; status: string }> {
  return apiFetchData<{ reaction_id: string; status: string }>(saUrl(`/reactions/${reactionId}/process/extract`), {
    method: 'POST',
  })
}

/** 触发 SDS 解析（后端异步执行，立即返回） */
export async function startSdsParse(reactionId: string, fileId: string): Promise<{ file_id: string; status: string }> {
  return apiFetchData<{ file_id: string; status: string }>(saUrl(`/reactions/${reactionId}/sds/${fileId}/parse`), {
    method: 'POST',
  })
}


/** 生成 HAZOP 网格（确定性、秒级） */
export async function generateHazopGrid(reactionId: string): Promise<{
  run_id: string
  node_count: number
  deviation_count: number
  applicable_count: number
}> {
  return apiFetchData(`${saUrl(`/reactions/${reactionId}/hazop/grid`)}`, { method: 'POST' })
}

/** 提交 HAZOP 内容生成（异步任务） */
export async function submitHazopContent(reactionId: string): Promise<{ reaction_id: string; status: string }> {
  return apiFetchData<{ reaction_id: string; status: string }>(saUrl(`/reactions/${reactionId}/hazop/content`), {
    method: 'POST',
  })
}

/** 人工修订一条偏差 */
export async function patchHazopDeviation(
  deviationId: string,
  payload: SaHazopDeviationInput,
): Promise<SaHazopDeviation> {
  return apiFetchData<SaHazopDeviation>(saUrl(`/hazop/deviations/${deviationId}`), {
    method: 'PUT',
    body: JSON.stringify(payload),
    headers: { 'Content-Type': 'application/json' },
  })
}

/** 读取 HAZOP 网格（首屏服务端取，避免页签先闪 loading） */
export async function fetchSaHazopGrid(reactionId: string): Promise<SaHazopGrid> {
  return apiFetchData<SaHazopGrid>(saUrl(`/reactions/${reactionId}/hazop`))
}

/** 综合评价（首屏服务端取） */
export async function fetchSaOverallRating(reactionId: string): Promise<SaOverallRating> {
  return apiFetchData<SaOverallRating>(saUrl(`/reactions/${reactionId}/overall-rating`))
}

/** 导出反应安全评估报告（docx），返回对象键与文件名 */
export async function exportSaReport(
  reactionId: string,
): Promise<{ object_key: string; file_name: string; file_size: number | null }> {
  return apiFetchData<{ object_key: string; file_name: string; file_size: number | null }>(
    saUrl(`/reactions/${reactionId}/report/export`),
    { method: 'POST' },
  )
}

/** 上传放热报告 PDF 并触发自动识别（异步任务） */
export async function uploadHeatReport(
  reactionId: string,
  form: FormData,
): Promise<{ reaction_id: string; status: string; file_name: string | null }> {
  return apiFetchData<{ reaction_id: string; status: string; file_name: string | null }>(
    saUrl(`/reactions/${reactionId}/thermal/parse-report`),
    { method: 'POST', body: form },
  )
}

/** 报告母本列表（无母本时后端会自动播种内置母本） */
export async function fetchSaReportTemplates(): Promise<SaReportTemplate[]> {
  return apiFetchData<SaReportTemplate[]>(saUrl('/report-templates'))
}

/** 上传/替换报告母本 */
export async function uploadSaReportTemplate(form: FormData): Promise<SaReportTemplate> {
  return apiFetchData<SaReportTemplate>(saUrl('/report-templates'), { method: 'POST', body: form })
}

/** 作废当前母本，返回重新播种后的列表 */
export async function deleteSaReportTemplate(templateId: string): Promise<SaReportTemplate[]> {
  return apiFetchData<SaReportTemplate[]>(saUrl(`/report-templates/${templateId}`), { method: 'DELETE' })
}

/** 重新解析已上传的结构文件（补齐方程式与物料结构式） */
export async function reparseSaEquation(
  reactionId: string,
): Promise<{ substances: number; materials_backfilled: number }> {
  return apiFetchData<{ substances: number; materials_backfilled: number }>(
    saUrl(`/reactions/${reactionId}/equation/reparse`),
    { method: 'POST' },
  )
}

/** 导出项目级报告（返回对象键，下载走附件代理） */
export async function exportProjectReport(
  projectId: string,
  layout: 'template' | 'summary' = 'template',
): Promise<{ object_key: string; file_name: string; file_size: number | null }> {
  const query = new URLSearchParams({ layout })
  return apiFetchData<{ object_key: string; file_name: string; file_size: number | null }>(
    saUrl(`/projects/${projectId}/report/export?${query.toString()}`),
    { method: 'POST' },
  )
}

/** 发起一键评估（同反应运行中会复用） */
export async function submitSaAssessment(
  reactionId: string,
): Promise<{ run_id: string; job_id: string; reused: boolean }> {
  return apiFetchData<{ run_id: string; job_id: string; reused: boolean }>(
    saUrl(`/reactions/${reactionId}/assess`),
    { method: 'POST' },
  )
}

/** 查询评估进度（阶段 / 进度条 / 结论等级） */
export async function fetchSaAssessmentJob(runId: string): Promise<{
  run_id: string
  status: string
  stage: string | null
  stage_index: number
  stage_total: number
  grade: string | null
  error: string | null
  finished: boolean
}> {
  return apiFetchData(saUrl(`/jobs/${runId}`))
}

/** 重新起草报告正文（项目介绍 / 结论） */
export async function draftSaReportProse(
  reactionId: string,
): Promise<{ intro: string | null; conclusion: string | null }> {
  return apiFetchData<{ intro: string | null; conclusion: string | null }>(
    saUrl(`/reactions/${reactionId}/report/prose`),
    { method: 'POST' },
  )
}

/* ---------------------------------------------------- 法规清单管理（上传/批量检查） */

/** 导入法规清单（CSV / JSON / XLSX），返回逐行校验报告 */
export async function importSaRegulatoryList(input: {
  name: string
  file: Blob
  fileName: string
  authority?: string | null
  version?: string | null
  description?: string | null
  mode?: 'overwrite' | 'new_version'
}): Promise<SaRegulatoryImportReport> {
  const form = new FormData()
  form.append('name', input.name)
  form.append('file', input.file, input.fileName)
  if (input.authority) form.append('authority', input.authority)
  if (input.version) form.append('version', input.version)
  if (input.description) form.append('description', input.description)
  form.append('mode', input.mode ?? 'overwrite')
  return apiFetchData<SaRegulatoryImportReport>(saUrl('/regulatory/lists/import'), {
    method: 'POST',
    body: form,
  })
}

/** 删除法规清单（软删） */
export async function deleteSaRegulatoryList(listId: string): Promise<SaRegulatoryList[]> {
  return apiFetchData<SaRegulatoryList[]>(saUrl(`/regulatory/lists/${listId}`), { method: 'DELETE' })
}

/** 启用 / 停用清单 */
export async function toggleSaRegulatoryList(listId: string, active: boolean): Promise<SaRegulatoryList[]> {
  return apiFetchData<SaRegulatoryList[]>(saUrl(`/regulatory/lists/${listId}/active?${new URLSearchParams({ active: String(active) })}`), {
    method: 'PUT',
  })
}

/** 全部清单（含停用与条目数） */
export async function fetchSaRegulatoryListsAdmin(): Promise<SaRegulatoryList[]> {
  return apiFetchData<SaRegulatoryList[]>(saUrl('/regulatory/lists'))
}

/** 批量检查：反应 × 清单命中矩阵 */
export async function checkSaRegulatoryBatch(projectId?: string | null): Promise<SaRegulatoryBatchResult> {
  return apiFetchData<SaRegulatoryBatchResult>(saUrl('/regulatory/check-batch'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ project_id: projectId ?? null }),
  })
}

/** 删除一条导出记录（软删，文件保留） */
export async function deleteSaReportExport(exportId: string): Promise<{ deleted: boolean }> {
  return apiFetchData<{ deleted: boolean }>(saUrl(`/reports/exports/${exportId}`), { method: 'DELETE' })
}

/** 更新研发项目主数据（品种名/CAS/分子式/分子量/阶段/优先级/开始日期/备注） */
export async function updateSaProjectInfo(
  projectId: string,
  payload: Record<string, unknown>,
): Promise<SaProjectInfo> {
  return apiFetchData<SaProjectInfo>(`${getApiBaseUrl()}/api/v1/research/rd-projects/${projectId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
}

/** 预览：从工艺描述抽取的投料质量 / 当量（不写库） */
export async function fetchSaMaterialQuantities(reactionId: string): Promise<SaQuantityProposal[]> {
  return apiFetchData<SaQuantityProposal[]>(saUrl(`/reactions/${reactionId}/materials/quantities`))
}

/** 写回用户确认过的质量 / 当量（只填空白字段） */
export async function applySaMaterialQuantities(
  reactionId: string,
  items: { material_id: string; mass: number | null; equivalents: number | null }[],
): Promise<{ updated: number }> {
  return apiFetchData<{ updated: number }>(saUrl(`/reactions/${reactionId}/materials/quantities`), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(items),
  })
}

/** 疑似重复物料（只提示，不自动合并） */
export async function fetchSaMaterialDuplicates(reactionId: string): Promise<SaDuplicateGroup[]> {
  return apiFetchData<SaDuplicateGroup[]>(saUrl(`/reactions/${reactionId}/materials/duplicates`))
}

/** 项目级批量评估：逐步骤提交，运行中的复用 */
export async function submitSaProjectBatchAssess(projectId: string): Promise<SaBatchAssessItem[]> {
  return apiFetchData<SaBatchAssessItem[]>(saUrl(`/projects/${projectId}/assess-batch`), { method: 'POST' })
}

/** 批量清理历史导出记录（默认只软删记录） */
export async function cleanupSaReportExports(payload: {
  project_id?: string
  reaction_id?: string
  keep_latest?: number
  before_days?: number
  remove_files?: boolean
}): Promise<{ deleted: number; kept: number; files_removed: number }> {
  return apiFetchData<{ deleted: number; kept: number; files_removed: number }>(
    saUrl('/reports/exports/cleanup'),
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  )
}

/** 标记/取消免于量热测试（需给理由，报告会引用） */
export async function setSaThermalWaiver(
  reactionId: string,
  payload: { waived: boolean; reason?: string | null },
): Promise<SaReactionRead> {
  return apiFetchData<SaReactionRead>(saUrl(`/reactions/${reactionId}/thermal-waiver`), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
}
