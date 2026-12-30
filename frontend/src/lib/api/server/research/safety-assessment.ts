import { apiFetchData, getApiBaseUrl } from '@/lib/api/server/base'
import type { components, operations } from '@/types/generated/schema'

type Schemas = components['schemas']

type ImportRegulatoryListBody = NonNullable<
  operations['import_regulatory_list_api_api_v1_research_safety_assessment_regulatory_lists_import_post']['requestBody']
>['content']['multipart/form-data']

/**
 * 反应安全评估的服务端取数与写操作封装。
 *
 * 写操作只能从这里进（Server Action 调用），浏览器端只保留 GET，
 * 与仓库「写操作必须走 Server Actions」的约定一致。
 */

const RESEARCH_PREFIX = '/api/v1/research'
const SA_PREFIX = '/api/v1/research/safety-assessment'

function saUrl(path: string): string {
  return `${getApiBaseUrl()}${SA_PREFIX}${path}`
}

function researchUrl(path: string): string {
  return `${getApiBaseUrl()}${RESEARCH_PREFIX}${path}`
}

/** 首屏总览（无筛选），筛选后的重新取数走 client 封装 */
export async function fetchSafetyOverview(): Promise<Schemas['OverviewResponse']> {
  return apiFetchData<Schemas['OverviewResponse']>(saUrl('/overview'))
}

/** 研发项目基本信息（工作台头部：项目名、编号、负责人、阶段） */
export async function fetchSaProject(projectId: string): Promise<Schemas['RdProjectResponse']> {
  return apiFetchData<Schemas['RdProjectResponse']>(researchUrl(`/rd-projects/${projectId}`))
}

/**
 * 新建研发项目。
 *
 * 安全评估页的入口也写研发主数据（`research.rd_projects`），不另建一套项目表，
 * 否则研发项目模块与安全评估会各有一套互不相通的项目。
 */
export async function createSaProject(
  input: Pick<Schemas['RdProjectCreate'], 'name' | 'api_name' | 'cas_number' | 'notes'>,
): Promise<Schemas['RdProjectResponse']> {
  return apiFetchData<Schemas['RdProjectResponse']>(researchUrl('/rd-projects'), {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

/** 项目下的反应步骤列表（按步骤号升序） */
export async function fetchSaReactionList(projectId: string): Promise<Schemas['ReactionRead'][]> {
  return apiFetchData<Schemas['ReactionRead'][]>(saUrl(`/projects/${projectId}/reactions`))
}

/** 单个反应的完整详情（含物料清单与放热记录） */
export async function fetchSaReactionDetail(reactionId: string): Promise<Schemas['ReactionDetail']> {
  return apiFetchData<Schemas['ReactionDetail']>(saUrl(`/reactions/${reactionId}`))
}

export async function createSaReaction(
  projectId: string,
  input: Pick<Schemas['ReactionCreate'], 'step_no' | 'step_name' | 'process_description' | 'notes'>,
): Promise<Schemas['ReactionRead']> {
  return apiFetchData<Schemas['ReactionRead']>(saUrl('/reactions'), {
    method: 'POST',
    body: JSON.stringify({ project_id: projectId, ...input }),
  })
}

export async function updateSaReaction(
  reactionId: string,
  input: Partial<Pick<Schemas['ReactionCreate'], 'step_no' | 'step_name' | 'process_description' | 'notes'>>,
): Promise<Schemas['ReactionRead']> {
  return apiFetchData<Schemas['ReactionRead']>(saUrl(`/reactions/${reactionId}`), {
    method: 'PUT',
    body: JSON.stringify(input),
  })
}

export async function deleteSaReaction(reactionId: string): Promise<Schemas['SaIdResult']> {
  return apiFetchData<Schemas['SaIdResult']>(saUrl(`/reactions/${reactionId}`), { method: 'DELETE' })
}

export async function createSaMaterial(
  reactionId: string,
  input: Schemas['MaterialUpdate'],
): Promise<Schemas['MaterialRead']> {
  return apiFetchData<Schemas['MaterialRead']>(saUrl(`/reactions/${reactionId}/materials`), {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export async function updateSaMaterial(
  reactionId: string,
  materialId: string,
  input: Schemas['MaterialUpdate'],
): Promise<Schemas['MaterialRead']> {
  return apiFetchData<Schemas['MaterialRead']>(saUrl(`/reactions/${reactionId}/materials/${materialId}`), {
    method: 'PUT',
    body: JSON.stringify(input),
  })
}

export async function deleteSaMaterial(reactionId: string, materialId: string): Promise<Schemas['SaIdResult']> {
  return apiFetchData<Schemas['SaIdResult']>(saUrl(`/reactions/${reactionId}/materials/${materialId}`), {
    method: 'DELETE',
  })
}

export async function upsertSaThermal(
  reactionId: string,
  params: Schemas['ThermalParams'],
  studyRef?: string | null,
  notes?: string | null,
  reportPage?: string | null,
): Promise<Schemas['ThermalStudyRead']> {
  return apiFetchData<Schemas['ThermalStudyRead']>(saUrl(`/reactions/${reactionId}/thermal`), {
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
export async function fetchSaThermalGrading(reactionId: string): Promise<Schemas['GbtThermalResult']> {
  return apiFetchData<Schemas['GbtThermalResult']>(saUrl(`/reactions/${reactionId}/thermal/grading`))
}

/**
 * 上传评估附件（multipart）。
 *
 * 四类附件共用同一形态，只有 SDS 额外带 `cas_number` 查询参数（用于关联危害档案）。
 * 上传结构文件时后端会顺手解析方程式并写回配平结论。
 */
export async function uploadSaFile(
  kind: 'equation' | 'thermal-report' | 'process-description' | 'sds',
  reactionId: string,
  file: Blob,
  fileName: string,
  casNumber?: string | null,
): Promise<Schemas['SaUploadResult']> {
  const form = new FormData()
  form.append('file', file, fileName)
  const query = kind === 'sds' && casNumber ? `?${new URLSearchParams({ cas_number: casNumber })}` : ''
  return apiFetchData<Schemas['SaUploadResult']>(saUrl(`/reactions/${reactionId}/files/${kind}${query}`), {
    method: 'POST',
    body: form,
  })
}

/** 反应相关的 SDS 列表（首屏服务端取，避免加载闪烁） */
export async function fetchSaSdsList(reactionId: string): Promise<Schemas['SdsFileRead'][]> {
  return apiFetchData<Schemas['SdsFileRead'][]>(saUrl(`/reactions/${reactionId}/sds`))
}

/** 四类法规清单（清单浏览页与工作台共用） */
export async function fetchSaRegulatoryLists(): Promise<Schemas['RegulatoryListRead'][]> {
  return apiFetchData<Schemas['RegulatoryListRead'][]>(saUrl('/regulatory/lists'))
}

/** 该反应物料的法规命中（工作台概览展示） */
export async function fetchSaReactionRegulatoryHits(reactionId: string): Promise<Schemas['RegulatoryHitRead'][]> {
  return apiFetchData<Schemas['RegulatoryHitRead'][]>(saUrl(`/reactions/${reactionId}/regulatory-hits`))
}

/** 触发物料 CAS 补全（后端异步执行，立即返回） */
export async function startCasLookup(reactionId: string): Promise<Schemas['CasLookupResult']> {
  return apiFetchData<Schemas['CasLookupResult']>(saUrl(`/reactions/${reactionId}/materials/lookup-cas`), {
    method: 'POST',
  })
}

/** 触发工艺描述提取（后端异步执行，立即返回） */
export async function startProcessExtract(reactionId: string): Promise<Schemas['ProcessExtractResult']> {
  return apiFetchData<Schemas['ProcessExtractResult']>(saUrl(`/reactions/${reactionId}/process/extract`), {
    method: 'POST',
  })
}

/** 触发 SDS 解析（后端异步执行，立即返回） */
export async function startSdsParse(reactionId: string, fileId: string): Promise<Schemas['SdsParseResult']> {
  return apiFetchData<Schemas['SdsParseResult']>(saUrl(`/reactions/${reactionId}/sds/${fileId}/parse`), {
    method: 'POST',
  })
}

/** 综合评价（首屏服务端取） */
export async function fetchSaOverallRating(reactionId: string): Promise<Schemas['OverallRatingRead']> {
  return apiFetchData<Schemas['OverallRatingRead']>(saUrl(`/reactions/${reactionId}/overall-rating`))
}

/** 导出反应安全评估报告（异步任务，返回任务 id） */
export async function exportSaReport(reactionId: string): Promise<Schemas['AsyncJobAccepted']> {
  return apiFetchData<Schemas['AsyncJobAccepted']>(saUrl(`/reactions/${reactionId}/report/export`), {
    method: 'POST',
  })
}

/** 上传放热报告 PDF 并触发自动识别（异步任务） */
export async function uploadHeatReport(reactionId: string, form: FormData): Promise<Schemas['HeatParseResult']> {
  return apiFetchData<Schemas['HeatParseResult']>(saUrl(`/reactions/${reactionId}/thermal/parse-report`), {
    method: 'POST',
    body: form,
  })
}

/**
 * 报告母本信息（无母本时后端自动播种内置母本）。
 *
 * 母本已并入交付物模板（需求 #255 决策 13）：接口挂在 `/research/deliverable-templates` 下，
 * 权限沿用 `research:deliverable-template:*`，不再使用 `safety-assessment:template`。
 */
export async function fetchSaDeliverableTemplate(): Promise<Schemas['TemplateFileInfo']> {
  return apiFetchData<Schemas['TemplateFileInfo']>(
    researchUrl('/deliverable-templates/safety-assessment/template'),
  )
}

/** 上传/替换母本文件（键控 .docx，缺占位符会被拒收） */
export async function uploadSaDeliverableTemplateFile(
  templateId: string,
  form: FormData,
): Promise<Schemas['TemplateFileInfo']> {
  return apiFetchData<Schemas['TemplateFileInfo']>(researchUrl(`/deliverable-templates/${templateId}/file`), {
    method: 'POST',
    body: form,
  })
}

/** 重新解析已上传的结构文件（异步任务） */
export async function reparseSaEquation(reactionId: string): Promise<Schemas['AsyncJobAccepted']> {
  return apiFetchData<Schemas['AsyncJobAccepted']>(saUrl(`/reactions/${reactionId}/equation/reparse`), {
    method: 'POST',
  })
}

/** 导出项目级报告（异步任务，返回任务 id） */
export async function exportProjectReport(
  projectId: string,
  layout: 'template' | 'summary' | 'merged' = 'template',
): Promise<Schemas['AsyncJobAccepted']> {
  const query = new URLSearchParams({ layout })
  return apiFetchData<Schemas['AsyncJobAccepted']>(
    saUrl(`/projects/${projectId}/report/export?${query.toString()}`),
    { method: 'POST' },
  )
}

/** 发起一键评估（同反应运行中会复用） */
export async function submitSaAssessment(reactionId: string): Promise<Schemas['AssessmentSubmitResponse']> {
  return apiFetchData<Schemas['AssessmentSubmitResponse']>(saUrl(`/reactions/${reactionId}/assess`), {
    method: 'POST',
  })
}

/** 查询评估进度（阶段 / 进度条 / 结论等级） */
export async function fetchSaAssessmentJob(runId: string): Promise<Schemas['AssessmentJobStatus']> {
  return apiFetchData<Schemas['AssessmentJobStatus']>(saUrl(`/jobs/${runId}`))
}

/** 重新起草报告正文（异步任务） */
export async function draftSaReportProse(reactionId: string): Promise<Schemas['AsyncJobAccepted']> {
  return apiFetchData<Schemas['AsyncJobAccepted']>(saUrl(`/reactions/${reactionId}/report/prose`), {
    method: 'POST',
  })
}

/* ---------------------------------------------------- 法规清单管理（上传/批量检查） */

/** 导入法规清单（CSV / JSON / XLSX），返回逐行校验报告 */
export async function importSaRegulatoryList(
  input: Omit<ImportRegulatoryListBody, 'file' | 'mode'> & {
    file: Blob
    fileName: string
    mode?: ImportRegulatoryListBody['mode']
  },
): Promise<Schemas['RegulatoryImportReportRead']> {
  const form = new FormData()
  form.append('name', input.name)
  form.append('file', input.file, input.fileName)
  if (input.authority) form.append('authority', input.authority)
  if (input.version) form.append('version', input.version)
  if (input.description) form.append('description', input.description)
  form.append('mode', input.mode ?? 'overwrite')
  return apiFetchData<Schemas['RegulatoryImportReportRead']>(saUrl('/regulatory/lists/import'), {
    method: 'POST',
    body: form,
  })
}

/** 删除法规清单（软删） */
export async function deleteSaRegulatoryList(listId: string): Promise<Schemas['RegulatoryListRead'][]> {
  return apiFetchData<Schemas['RegulatoryListRead'][]>(saUrl(`/regulatory/lists/${listId}`), { method: 'DELETE' })
}

/** 启用 / 停用清单 */
export async function toggleSaRegulatoryList(
  listId: string,
  active: boolean,
): Promise<Schemas['RegulatoryListRead'][]> {
  return apiFetchData<Schemas['RegulatoryListRead'][]>(
    saUrl(`/regulatory/lists/${listId}/active?${new URLSearchParams({ active: String(active) })}`),
    { method: 'PUT' },
  )
}

/** 全部清单（含停用与条目数） */
export async function fetchSaRegulatoryListsAdmin(): Promise<Schemas['RegulatoryListRead'][]> {
  return apiFetchData<Schemas['RegulatoryListRead'][]>(saUrl('/regulatory/lists'))
}

/** 批量检查：反应 × 清单命中矩阵 */
export async function checkSaRegulatoryBatch(projectId?: string | null): Promise<Schemas['RegulatoryBatchCheckRead']> {
  return apiFetchData<Schemas['RegulatoryBatchCheckRead']>(saUrl('/regulatory/check-batch'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ project_id: projectId ?? null }),
  })
}

/** 删除一条导出记录（软删，文件保留） */
export async function deleteSaReportExport(exportId: string): Promise<Schemas['ReportExportDeleteResult']> {
  return apiFetchData<Schemas['ReportExportDeleteResult']>(saUrl(`/reports/exports/${exportId}`), {
    method: 'DELETE',
  })
}

/** 预览：从工艺描述抽取的投料质量 / 当量（不写库） */
export async function fetchSaMaterialQuantities(reactionId: string): Promise<Schemas['QuantityProposalRead'][]> {
  return apiFetchData<Schemas['QuantityProposalRead'][]>(saUrl(`/reactions/${reactionId}/materials/quantities`))
}

/** 写回用户确认过的质量 / 当量（只填空白字段） */
export async function applySaMaterialQuantities(
  reactionId: string,
  items: Schemas['QuantityApplyItem'][],
): Promise<Schemas['QuantityApplyResult']> {
  return apiFetchData<Schemas['QuantityApplyResult']>(saUrl(`/reactions/${reactionId}/materials/quantities`), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(items),
  })
}

/** 疑似重复物料（只提示，不自动合并） */
export async function fetchSaMaterialDuplicates(
  reactionId: string,
): Promise<Schemas['DuplicateGroupRead'][]> {
  return apiFetchData<Schemas['DuplicateGroupRead'][]>(saUrl(`/reactions/${reactionId}/materials/duplicates`))
}

/** 项目级批量评估：逐步骤提交，运行中的复用 */
export async function submitSaProjectBatchAssess(projectId: string): Promise<Schemas['BatchAssessItem'][]> {
  return apiFetchData<Schemas['BatchAssessItem'][]>(saUrl(`/projects/${projectId}/assess-batch`), { method: 'POST' })
}

/** 批量清理历史导出记录（默认只软删记录） */
export async function cleanupSaReportExports(
  payload: Schemas['ReportExportCleanupRequest'],
): Promise<Schemas['ReportExportCleanupResult']> {
  return apiFetchData<Schemas['ReportExportCleanupResult']>(saUrl('/reports/exports/cleanup'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
}

/** 标记/取消免于量热测试（需给理由，报告会引用） */
export async function setSaThermalWaiver(
  reactionId: string,
  payload: Schemas['ThermalWaiverUpdate'],
): Promise<Schemas['ReactionRead']> {
  return apiFetchData<Schemas['ReactionRead']>(saUrl(`/reactions/${reactionId}/thermal-waiver`), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
}
