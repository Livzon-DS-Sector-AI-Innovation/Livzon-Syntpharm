import {apiFetch, apiFetchData, apiFetchRaw, safeApiFetch, buildQueryString} from '@/lib/api/server/base'
import type { components, paths } from '@/types/generated/schema'

type Schemas = components['schemas']
type QueryOf<P extends keyof paths, M extends keyof paths[P]> =
  NonNullable<paths[P][M]> extends { parameters: { query?: infer Q } } ? NonNullable<Q> : never

type HazardApiResponse = components['schemas']['HazardApiResponse']
type HazardListApiResponse = components['schemas']['HazardListApiResponse']
type HazardStatsApiResponse = components['schemas']['HazardStatsApiResponse']
type DepartmentLeaderApiResponse = components['schemas']['DepartmentLeaderApiResponse']
type DepartmentSafetyOfficerApiResponse = components['schemas']['DepartmentSafetyOfficerApiResponse']
type HazardVerifyNotifyApiResponse = components['schemas']['HazardVerifyNotifyApiResponse']
type HazardAiRunApiResponse = components['schemas']['HazardAiRunApiResponse']
type HazardRectificationNotifyApiResponse = components['schemas']['HazardRectificationNotifyApiResponse']
type HazardCategoryApiResponse = components['schemas']['HazardCategoryApiResponse']
type RegulationContentUpdateApiResponse = components['schemas']['RegulationContentUpdateApiResponse']

type SafetyCheckListApiResponse = components['schemas']['SafetyCheckListApiResponse']
type SafetyCheckApiResponse = components['schemas']['SafetyCheckApiResponse']

type AccidentApiResponse = components['schemas']['AccidentApiResponse']

type ContractorApiResponse = components['schemas']['ContractorApiResponse']
type ContractorListApiResponse = components['schemas']['ContractorListApiResponse']
type ContractorWorkRecordApiResponse = components['schemas']['ContractorWorkRecordApiResponse']
type ContractorWorkRecordListApiResponse = components['schemas']['ContractorWorkRecordListApiResponse']

type SafetyTrainingApiResponse = components['schemas']['SafetyTrainingApiResponse']
type SafetyTrainingListApiResponse = components['schemas']['SafetyTrainingListApiResponse']
type TrainingRecordApiResponse = components['schemas']['TrainingRecordApiResponse']
type TrainingRecordListApiResponse = components['schemas']['TrainingRecordListApiResponse']

type SpecialOperationPermitApiResponse = components['schemas']['SpecialOperationPermitApiResponse']
type SpecialOperationPermitListApiResponse = components['schemas']['SpecialOperationPermitListApiResponse']
type SpecialOperationPersonnelApiResponse = components['schemas']['SpecialOperationPersonnelApiResponse']
type SpecialOperationPersonnelListApiResponse = components['schemas']['SpecialOperationPersonnelListApiResponse']
type SpecialOperationReportApiResponse = components['schemas']['SpecialOperationReportApiResponse']
type SpecialOperationReportListApiResponse = components['schemas']['SpecialOperationReportListApiResponse']

type EhsChangeApiResponse = components['schemas']['EhsChangeApiResponse']
type DailyRiskReportApiResponse = components['schemas']['DailyRiskReportApiResponse']
type SafetyKnowledgeArticleApiResponse = components['schemas']['SafetyKnowledgeArticleApiResponse']
type LedgerQueryParseApiResponse = components['schemas']['LedgerQueryParseApiResponse']
type AsyncJobAccepted = components['schemas']['AsyncJobAccepted']
type AsyncJobState = components['schemas']['AsyncJobState']
type RejectEhsChangeRequest = components['schemas']['RejectEhsChangeRequest']
type UpdateActionItemStatusRequest = components['schemas']['UpdateActionItemStatusRequest']
type RejectSpecialOperationReportRequest = components['schemas']['RejectSpecialOperationReportRequest']
type UpdateAbnormalityStatusRequest = components['schemas']['UpdateAbnormalityStatusRequest']
type ToggleScheduledTaskRequest = components['schemas']['ToggleScheduledTaskRequest']
type SafetyKnowledgePptHistoryApiResponse = components['schemas']['SafetyKnowledgePptHistoryApiResponse']
type SafetyKnowledgeGenerateSummaryApiResponse = components['schemas']['SafetyKnowledgeGenerateSummaryApiResponse']
type PptGenerateRequest = components['schemas']['PptGenerateRequest']
type OhHealthExamApiResponse = components['schemas']['OhHealthExamApiResponse']

type OperationRegulationApiResponse = components['schemas']['OperationRegulationApiResponse']
type RegulationRevisionApiResponse = components['schemas']['RegulationRevisionApiResponse']

type ScheduledTaskApiResponse = components['schemas']['ScheduledTaskApiResponse']
type ScheduledTaskLogApiResponse = components['schemas']['ScheduledTaskLogApiResponse']
type CardPreviewApiResponse = components['schemas']['CardPreviewApiResponse']
type ScheduledTaskLogListApiResponse = components['schemas']['ScheduledTaskLogListApiResponse']
type DataSourceOptionListApiResponse = components['schemas']['DataSourceOptionListApiResponse']
type FeishuChatListApiResponse = components['schemas']['FeishuChatListApiResponse']

type OhHazardMonitorApiResponse = components['schemas']['OhHazardMonitorApiResponse']
type AIWorkflowConfigApiResponse = components['schemas']['AIWorkflowConfigApiResponse']

type HazardIdentificationApiResponse = components['schemas']['HazardIdentificationApiResponse']
type HazardIdentificationResponse = components['schemas']['HazardIdentificationResponse']
type OperationRegulationResponse = components['schemas']['OperationRegulationResponse']
type RegulationRevisionResponse = components['schemas']['RegulationRevisionResponse']
type SafetyKnowledgeArticleResponse = components['schemas']['SafetyKnowledgeArticleResponse']
type DailyRiskReportResponse = components['schemas']['DailyRiskReportResponse']
type HazardRiskOption = components['schemas']['HazardRiskOption']
type EhsChangeResponse = components['schemas']['EhsChangeResponse']
type OhHazardMonitorResponse = components['schemas']['OhHazardMonitorResponse']
type OhHealthExamResponse = components['schemas']['OhHealthExamResponse']
type AIWorkflowConfigResponse = components['schemas']['AIWorkflowConfigResponse']
type ScheduledTaskResponse = components['schemas']['ScheduledTaskResponse']
type HazardIdentificationStatsApiResponse = components['schemas']['HazardIdentificationStatsApiResponse']
type HazardIdentificationLedgerStatsApiResponse = components['schemas']['HazardIdentificationLedgerStatsApiResponse']
type HazardIdentificationBatchApiResponse = components['schemas']['HazardIdentificationBatchApiResponse']
type RegulationStagesApiResponse = components['schemas']['RegulationStagesApiResponse']
type SafetyEnumsApiResponse = components['schemas']['SafetyEnumsApiResponse']
type SpecialOperationLedgerStatsApiResponse = components['schemas']['SpecialOperationLedgerStatsApiResponse']
type AccidentListApiResponse = components['schemas']['AccidentListApiResponse']

async function uploadFetch(
  endpoint: string,
  formData: FormData,
  authHeaders?: Record<string, string>
): Promise<unknown> {
  const { 'Content-Type': _, ...uploadHeaders } = authHeaders || {}
  return apiFetch(endpoint, {
    method: 'POST',
    headers: uploadHeaders,
    body: formData,
  })
}

// ============ SafetyCheck ============

export async function getChecks(
  params: QueryOf<'/api/v1/safety/checks', 'get'> = {},
  authHeaders?: Record<string, string>
) {
  return apiFetch<SafetyCheckListApiResponse>(`/api/v1/safety/checks${buildQueryString(params)}`, { headers: authHeaders })
}

export async function getCheck(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<SafetyCheckApiResponse>(`/api/v1/safety/checks/${id}`, { headers: authHeaders })
}

export async function createCheck(data: Schemas['SafetyCheckCreate'], authHeaders?: Record<string, string>) {
  return apiFetch<SafetyCheckApiResponse>('/api/v1/safety/checks', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function updateCheck(id: string, data: Schemas['SafetyCheckUpdate'], authHeaders?: Record<string, string>) {
  return apiFetch<SafetyCheckApiResponse>(`/api/v1/safety/checks/${id}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function submitCheck(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<SafetyCheckApiResponse>(`/api/v1/safety/checks/${id}/submit`, {
    method: 'POST',
    headers: authHeaders,
  })
}

export async function reviewCheck(id: string, result: string, authHeaders?: Record<string, string>) {
  return apiFetch<SafetyCheckApiResponse>(`/api/v1/safety/checks/${id}/review?result=${result}`, {
    method: 'POST',
    headers: authHeaders,
  })
}

export async function deleteCheck(id: string, authHeaders?: Record<string, string>) {
  return safeApiFetch<null>(`/api/v1/safety/checks/${id}`, {
    method: 'DELETE',
    headers: authHeaders,
  })
}

export async function confirmCheckApi(id: string, data: Schemas['ConfirmCheckRequest'], authHeaders?: Record<string, string>) {
  return apiFetch<SafetyCheckApiResponse>(`/api/v1/safety/checks/${id}/confirm`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

// ============ HazardReport ============

export async function fetchHazardStats(authHeaders?: Record<string, string>) {
  return apiFetch<HazardStatsApiResponse>('/api/v1/safety/hazards/stats', { headers: authHeaders })
}

export async function getHazards(params: QueryOf<'/api/v1/safety/hazards', 'get'> = {}, authHeaders?: Record<string, string>) {
  return apiFetch<HazardListApiResponse>(`/api/v1/safety/hazards${buildQueryString(params)}`, { headers: authHeaders })
}

export async function getHazard(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<HazardApiResponse>(`/api/v1/safety/hazards/${id}`, { headers: authHeaders })
}

export async function getDepartmentLeader(departmentName: string, authHeaders?: Record<string, string>) {
  return apiFetch<DepartmentLeaderApiResponse>(`/api/v1/safety/hazards/department-leader?department_name=${encodeURIComponent(departmentName)}`, { headers: authHeaders })
}

export async function getDepartmentSafetyOfficer(departmentName: string, authHeaders?: Record<string, string>) {
  return apiFetch<DepartmentSafetyOfficerApiResponse>(`/api/v1/safety/hazards/department-safety-officer?department_name=${encodeURIComponent(departmentName)}`, { headers: authHeaders })
}

export async function createHazard(data: Schemas['HazardReportCreate'], authHeaders?: Record<string, string>) {
  return apiFetch<HazardApiResponse>('/api/v1/safety/hazards', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function createHazardCategory(name: string, authHeaders?: Record<string, string>) {
  return apiFetch<HazardCategoryApiResponse>('/api/v1/safety/hazard-categories', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ name }),
  })
}

/** 修改隐患类别名称（需 safety:hazard-category:manage） */
export async function updateHazardCategory(id: string, name: string, authHeaders?: Record<string, string>) {
  return apiFetch<HazardCategoryApiResponse>(`/api/v1/safety/hazard-categories/${id}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify({ name }),
  })
}

/** 删除隐患类别（软删除，需 safety:hazard-category:manage） */
export async function deleteHazardCategory(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<HazardCategoryApiResponse>(`/api/v1/safety/hazard-categories/${id}`, {
    method: 'DELETE',
    headers: authHeaders,
  })
}

export async function updateHazard(id: string, data: Schemas['HazardReportUpdate'], authHeaders?: Record<string, string>) {
  return apiFetch<HazardApiResponse>(`/api/v1/safety/hazards/${id}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function startRectification(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<HazardApiResponse>(`/api/v1/safety/hazards/${id}/rectification/start`, {
    method: 'POST',
    headers: authHeaders,
  })
}

export async function replyRectification(id: string, data: Schemas['RectificationReplyRequest'], authHeaders?: Record<string, string>) {
  return apiFetch<HazardApiResponse>(`/api/v1/safety/hazards/${id}/rectification/reply`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function verifyLevel(id: string, data: Schemas['VerifyLevelRequest'], authHeaders?: Record<string, string>) {
  return apiFetch<HazardApiResponse>(`/api/v1/safety/hazards/${id}/rectification/verify-level`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function notifyReviewer(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<HazardVerifyNotifyApiResponse>(`/api/v1/safety/hazards/${id}/rectification/notify-reviewer`, {
    method: 'POST',
    headers: authHeaders,
  })
}

export async function notifyRectification(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<HazardRectificationNotifyApiResponse>(`/api/v1/safety/hazards/${id}/rectification/notify-rectification`, {
    method: 'POST',
    headers: authHeaders,
  })
}

export async function triggerRectificationReview(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<HazardApiResponse>(`/api/v1/safety/hazards/${id}/rectification/review`, {
    method: 'POST',
    headers: authHeaders,
  })
}

export async function reworkRectification(id: string, data: Schemas['RectificationReplyRequest'], authHeaders?: Record<string, string>) {
  return apiFetch<HazardApiResponse>(`/api/v1/safety/hazards/${id}/rectification/rework`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function deleteHazard(id: string, authHeaders?: Record<string, string>) {
  return safeApiFetch<null>(`/api/v1/safety/hazards/${id}`, {
    method: 'DELETE',
    headers: authHeaders,
  })
}

export async function uploadHazardPhoto(endpoint: string, file: File, authHeaders?: Record<string, string>) {
  const formData = new FormData()
  formData.append('file', file)
  return uploadFetch(endpoint, formData, authHeaders)
}

export async function runHazardAI(hazardId: string, scriptNumber: number, authHeaders?: Record<string, string>) {
  return apiFetch<HazardAiRunApiResponse>(`/api/v1/safety/hazards/${hazardId}/ai/run/${scriptNumber}`, {
    method: 'POST',
    headers: authHeaders,
    body: '{}',
  })
}

// ============ Accident ============

export async function getAccidents(params: QueryOf<'/api/v1/safety/accidents', 'get'> = {}, authHeaders?: Record<string, string>) {
  return apiFetch<AccidentListApiResponse>(`/api/v1/safety/accidents${buildQueryString(params)}`, { headers: authHeaders })
}

export async function getAccident(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<AccidentApiResponse>(`/api/v1/safety/accidents/${id}`, { headers: authHeaders })
}

export async function createAccident(data: Schemas['AccidentCreate'], authHeaders?: Record<string, string>) {
  return apiFetch<AccidentApiResponse>('/api/v1/safety/accidents', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function updateAccident(id: string, data: Schemas['AccidentUpdate'], authHeaders?: Record<string, string>) {
  return apiFetch<AccidentApiResponse>(`/api/v1/safety/accidents/${id}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function investigateAccident(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<AccidentApiResponse>(`/api/v1/safety/accidents/${id}/investigate`, {
    method: 'POST',
    headers: authHeaders,
  })
}

export async function resolveAccident(id: string, params: string, authHeaders?: Record<string, string>) {
  return apiFetch<AccidentApiResponse>(`/api/v1/safety/accidents/${id}/resolve?${params}`, {
    method: 'POST',
    headers: authHeaders,
  })
}

export async function startCapa(id: string, params: string, authHeaders?: Record<string, string>) {
  return apiFetch<AccidentApiResponse>(`/api/v1/safety/accidents/${id}/start-capa?${params}`, {
    method: 'POST',
    headers: authHeaders,
  })
}

export async function verifyCapa(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<AccidentApiResponse>(`/api/v1/safety/accidents/${id}/verify-capa`, {
    method: 'POST',
    headers: authHeaders,
  })
}

export async function closeAccident(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<AccidentApiResponse>(`/api/v1/safety/accidents/${id}/close`, {
    method: 'POST',
    headers: authHeaders,
  })
}

export async function deleteAccident(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<AccidentApiResponse>(`/api/v1/safety/accidents/${id}`, {
    method: 'DELETE',
    headers: authHeaders,
  })
}

// ============ Contractor ============

export async function getContractors(params: QueryOf<'/api/v1/safety/contractors', 'get'> = {}, authHeaders?: Record<string, string>) {
  return apiFetch<ContractorListApiResponse>(`/api/v1/safety/contractors${buildQueryString(params)}`, { headers: authHeaders })
}

export async function getContractor(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<ContractorApiResponse>(`/api/v1/safety/contractors/${id}`, { headers: authHeaders })
}

export async function createContractor(data: Schemas['ContractorCreate'], authHeaders?: Record<string, string>) {
  return apiFetch<ContractorApiResponse>('/api/v1/safety/contractors', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function updateContractor(id: string, data: Schemas['ContractorUpdate'], authHeaders?: Record<string, string>) {
  return apiFetch<ContractorApiResponse>(`/api/v1/safety/contractors/${id}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function deleteContractor(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<ContractorApiResponse>(`/api/v1/safety/contractors/${id}`, {
    method: 'DELETE',
    headers: authHeaders,
  })
}

export async function blacklistContractor(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<ContractorApiResponse>(`/api/v1/safety/contractors/${id}/blacklist`, {
    method: 'POST',
    headers: authHeaders,
  })
}

export async function activateContractor(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<ContractorApiResponse>(`/api/v1/safety/contractors/${id}/activate`, {
    method: 'POST',
    headers: authHeaders,
  })
}

export async function updateContractorTraining(id: string, params: string, authHeaders?: Record<string, string>) {
  return apiFetch<ContractorApiResponse>(`/api/v1/safety/contractors/${id}/update-training?${params}`, {
    method: 'POST',
    headers: authHeaders,
  })
}

export async function getWorkRecords(contractorId: string, authHeaders?: Record<string, string>) {
  return apiFetch<ContractorWorkRecordListApiResponse>(`/api/v1/safety/contractors/${contractorId}/work-records`, { headers: authHeaders })
}

export async function createWorkRecord(contractorId: string, data: Schemas['ContractorWorkRecordCreate'], authHeaders?: Record<string, string>) {
  return apiFetch<ContractorWorkRecordApiResponse>(`/api/v1/safety/contractors/${contractorId}/work-records`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function updateWorkRecord(contractorId: string, recordId: string, data: Schemas['ContractorWorkRecordUpdate'], authHeaders?: Record<string, string>) {
  return apiFetch<ContractorWorkRecordApiResponse>(`/api/v1/safety/contractors/${contractorId}/work-records/${recordId}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function deleteWorkRecord(contractorId: string, recordId: string, authHeaders?: Record<string, string>) {
  return apiFetch<ContractorWorkRecordApiResponse>(`/api/v1/safety/contractors/${contractorId}/work-records/${recordId}`, {
    method: 'DELETE',
    headers: authHeaders,
  })
}

export async function evaluateWorkRecord(contractorId: string, recordId: string, data: Schemas['EvaluateWorkRecordRequest'], authHeaders?: Record<string, string>) {
  return apiFetch<ContractorWorkRecordApiResponse>(`/api/v1/safety/contractors/${contractorId}/work-records/${recordId}/evaluate`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

// ============ SafetyTraining ============

export async function getTrainings(params: QueryOf<'/api/v1/safety/trainings', 'get'> = {}, authHeaders?: Record<string, string>) {
  return apiFetch<SafetyTrainingListApiResponse>(`/api/v1/safety/trainings${buildQueryString(params)}`, { headers: authHeaders })
}

export async function getTraining(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<SafetyTrainingApiResponse>(`/api/v1/safety/trainings/${id}`, { headers: authHeaders })
}

export async function createTraining(data: Schemas['SafetyTrainingCreate'], authHeaders?: Record<string, string>) {
  return apiFetch<SafetyTrainingApiResponse>('/api/v1/safety/trainings', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function updateTraining(id: string, data: Schemas['SafetyTrainingUpdate'], authHeaders?: Record<string, string>) {
  return apiFetch<SafetyTrainingApiResponse>(`/api/v1/safety/trainings/${id}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function startTraining(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<SafetyTrainingApiResponse>(`/api/v1/safety/trainings/${id}/start`, {
    method: 'POST',
    headers: authHeaders,
  })
}

export async function completeTraining(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<SafetyTrainingApiResponse>(`/api/v1/safety/trainings/${id}/complete`, {
    method: 'POST',
    headers: authHeaders,
  })
}

export async function deleteTraining(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<SafetyTrainingApiResponse>(`/api/v1/safety/trainings/${id}`, {
    method: 'DELETE',
    headers: authHeaders,
  })
}

// ============ TrainingRecord ============

export async function getTrainingRecords(trainingId: string, authHeaders?: Record<string, string>) {
  return apiFetch<TrainingRecordListApiResponse>(`/api/v1/safety/trainings/${trainingId}/records`, { headers: authHeaders })
}

export async function createTrainingRecord(trainingId: string, data: Schemas['TrainingRecordCreate'], authHeaders?: Record<string, string>) {
  return apiFetch<TrainingRecordApiResponse>(`/api/v1/safety/trainings/${trainingId}/records`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function updateTrainingRecord(recordId: string, data: Schemas['TrainingRecordUpdate'], authHeaders?: Record<string, string>) {
  return apiFetch<TrainingRecordApiResponse>(`/api/v1/safety/training-records/${recordId}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function deleteTrainingRecord(recordId: string, authHeaders?: Record<string, string>) {
  return apiFetch<TrainingRecordApiResponse>(`/api/v1/safety/training-records/${recordId}`, {
    method: 'DELETE',
    headers: authHeaders,
  })
}

// ============ TrainingCertificate ============

export async function getTrainingCertificates(params: QueryOf<'/api/v1/safety/training-certificates', 'get'> = {}, authHeaders?: Record<string, string>) {
  return apiFetch<TrainingRecordListApiResponse>(`/api/v1/safety/training-certificates${buildQueryString(params)}`, { headers: authHeaders })
}

export async function getExpiringCertificates(authHeaders?: Record<string, string>) {
  return apiFetch<TrainingRecordListApiResponse>('/api/v1/safety/training-certificates/expiring', { headers: authHeaders })
}

// ============ HazardIdentification ============

export async function getHazardIdentifications(params: QueryOf<'/api/v1/safety/hazard-identifications', 'get'> = {}, authHeaders?: Record<string, string>) {
  return safeApiFetch<HazardIdentificationResponse[]>(`/api/v1/safety/hazard-identifications${buildQueryString(params)}`, { headers: authHeaders })
}

export async function getHIStats(authHeaders?: Record<string, string>) {
  return apiFetch<HazardIdentificationStatsApiResponse>('/api/v1/safety/hazard-identifications/stats', { headers: authHeaders })
}

export async function getHILedgerStats(params: QueryOf<'/api/v1/safety/hazard-identifications/ledger-stats', 'get'> = {}, authHeaders?: Record<string, string>) {
  return apiFetch<HazardIdentificationLedgerStatsApiResponse>(`/api/v1/safety/hazard-identifications/ledger-stats${buildQueryString(params)}`, { headers: authHeaders })
}

export async function getHazardIdentification(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<HazardIdentificationApiResponse>(`/api/v1/safety/hazard-identifications/${id}`, { headers: authHeaders })
}

export async function createHazardIdentification(data: Schemas['HazardIdentificationCreate'], authHeaders?: Record<string, string>) {
  return apiFetch<HazardIdentificationApiResponse>('/api/v1/safety/hazard-identifications', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function getRegulationStages(regulationId: string, authHeaders?: Record<string, string>) {
  return apiFetch<RegulationStagesApiResponse>(`/api/v1/safety/regulations/${regulationId}/stages`, { headers: authHeaders })
}

export async function createHazardIdentificationBatch(data: Schemas['HazardIdentificationBatchCreate'], authHeaders?: Record<string, string>) {
  return apiFetch<HazardIdentificationBatchApiResponse>('/api/v1/safety/hazard-identifications/batch', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function updateHazardIdentification(id: string, data: Schemas['HazardIdentificationUpdate'], authHeaders?: Record<string, string>) {
  return apiFetch<HazardIdentificationApiResponse>(`/api/v1/safety/hazard-identifications/${id}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function submitHazardIdentification(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<HazardIdentificationApiResponse>(`/api/v1/safety/hazard-identifications/${id}/submit`, {
    method: 'POST',
    headers: authHeaders,
  })
}

export async function runHazardScript(id: string, body: Schemas['HazardIdentificationRunScript'], authHeaders?: Record<string, string>) {
  return apiFetch<HazardIdentificationApiResponse>(`/api/v1/safety/hazard-identifications/${id}/run-script`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(body),
  })
}

export async function reviewHazardScript(id: string, body: Schemas['HazardIdentificationReview'], authHeaders?: Record<string, string>) {
  return apiFetch<HazardIdentificationApiResponse>(`/api/v1/safety/hazard-identifications/${id}/review`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(body),
  })
}

export async function uploadHazardAttachment(id: string, formData: FormData, authHeaders?: Record<string, string>) {
  return uploadFetch(`/api/v1/safety/hazard-identifications/${id}/upload`, formData, authHeaders)
}

export async function deleteHazardIdentification(id: string, authHeaders?: Record<string, string>) {
  return safeApiFetch<null>(`/api/v1/safety/hazard-identifications/${id}`, {
    method: 'DELETE',
    headers: authHeaders,
  })
}

export async function parseHazardExportQuery(naturalQuery: string, authHeaders?: Record<string, string>) {
  return apiFetch<HazardIdentificationApiResponse>('/api/v1/safety/hazard-identifications/parse-query', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ natural_query: naturalQuery }),
  })
}

export async function submitHazardLedgerExportJob(data: Schemas['HazardLedgerExportRequest']): Promise<string> {
  const accepted = await apiFetchData<AsyncJobAccepted>('/api/v1/safety/hazard-identifications/export-jobs', {
    method: 'POST',
    body: JSON.stringify(data),
  })
  return accepted.job_id
}

export async function getHazardLedgerExportJob(jobId: string): Promise<AsyncJobState> {
  return apiFetchData<AsyncJobState>(`/api/v1/safety/hazard-identifications/export-jobs/${jobId}`)
}

export async function downloadHazardLedgerExportJob(jobId: string): Promise<{ blob: Blob; filename: string }> {
  return downloadExportArtifact(`/api/v1/safety/hazard-identifications/export-jobs/${jobId}/download`, '危险源辨识台账.pdf')
}

export async function getSafetyEnums(authHeaders?: Record<string, string>) {
  return apiFetch<SafetyEnumsApiResponse>('/api/v1/safety/enums', { headers: authHeaders })
}

// ============ OperationRegulation ============

export async function getRegulations(params: QueryOf<'/api/v1/safety/regulations', 'get'> = {}, authHeaders?: Record<string, string>) {
  return safeApiFetch<OperationRegulationResponse[]>(`/api/v1/safety/regulations${buildQueryString(params)}`, { headers: authHeaders })
}

export async function getRegulation(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<OperationRegulationApiResponse>(`/api/v1/safety/regulations/${id}`, { headers: authHeaders })
}

export async function createRegulation(data: Schemas['OperationRegulationCreate'], authHeaders?: Record<string, string>) {
  return apiFetch<OperationRegulationApiResponse>('/api/v1/safety/regulations', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function updateRegulation(id: string, data: Schemas['OperationRegulationUpdate'], authHeaders?: Record<string, string>) {
  return apiFetch<OperationRegulationApiResponse>(`/api/v1/safety/regulations/${id}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function deleteRegulation(id: string, authHeaders?: Record<string, string>) {
  return safeApiFetch<null>(`/api/v1/safety/regulations/${id}`, {
    method: 'DELETE',
    headers: authHeaders,
  })
}

export async function uploadRegulationDocument(id: string, formData: FormData, authHeaders?: Record<string, string>) {
  return uploadFetch(`/api/v1/safety/regulations/${id}/upload`, formData, authHeaders)
}

export async function generateSop(formData: FormData, authHeaders?: Record<string, string>) {
  return uploadFetch('/api/v1/safety/regulations/generate', formData, authHeaders)
}

export async function updateSopContent(regulationId: string, data: Schemas['SopContentUpdate'], authHeaders?: Record<string, string>) {
  return apiFetch<RegulationContentUpdateApiResponse>(`/api/v1/safety/regulations/${regulationId}/content`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

// 后端返回二进制 PDF 流，在此转为 base64 并沿用 ApiResponse 信封形态以兼容未改动的 actions/safety/index.ts（待 follow-up 迁至 action 层）
export async function exportRegulationPdfBase64(
  regulationId: string,
  authHeaders?: Record<string, string>,
): Promise<Schemas['ApiResponse']> {
  const response = await apiFetchRaw(`/api/v1/safety/regulations/${regulationId}/export`, {
    method: 'POST',
    headers: authHeaders,
  })
  const arrayBuffer = await response.arrayBuffer()
  const base64 = Buffer.from(arrayBuffer).toString('base64')
  return { code: 200, message: 'ok', data: base64 }
}

export async function reviseRegulation(regulationId: string, data: Schemas['RegulationReviseRequest'], authHeaders?: Record<string, string>) {
  return apiFetch<RegulationRevisionApiResponse>(`/api/v1/safety/regulations/${regulationId}/revise`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

// ============ RegulationRevision ============

export async function getRevisions(params: QueryOf<'/api/v1/safety/revisions', 'get'> = {}, authHeaders?: Record<string, string>) {
  return safeApiFetch<RegulationRevisionResponse[]>(`/api/v1/safety/revisions${buildQueryString(params)}`, { headers: authHeaders })
}

export async function getRevision(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<RegulationRevisionApiResponse>(`/api/v1/safety/revisions/${id}`, { headers: authHeaders })
}

export async function createRevision(data: Schemas['RegulationRevisionCreate'], authHeaders?: Record<string, string>) {
  return apiFetch<RegulationRevisionApiResponse>('/api/v1/safety/revisions', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function updateRevision(id: string, data: Schemas['RegulationRevisionUpdate'], authHeaders?: Record<string, string>) {
  return apiFetch<RegulationRevisionApiResponse>(`/api/v1/safety/revisions/${id}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function deleteRevision(id: string, authHeaders?: Record<string, string>) {
  return safeApiFetch<null>(`/api/v1/safety/revisions/${id}`, {
    method: 'DELETE',
    headers: authHeaders,
  })
}

export async function manualRevisionComplete(revisionId: string, formData: FormData, authHeaders?: Record<string, string>) {
  return uploadFetch(`/api/v1/safety/revisions/${revisionId}/manual-complete`, formData, authHeaders)
}

export async function aiRevisionGenerate(revisionId: string, authHeaders?: Record<string, string>) {
  return apiFetch<RegulationRevisionApiResponse>(`/api/v1/safety/revisions/${revisionId}/ai-generate`, {
    method: 'POST',
    headers: authHeaders,
  })
}

export async function aiRevisionConfirm(revisionId: string, params: string, authHeaders?: Record<string, string>) {
  return apiFetch<RegulationRevisionApiResponse>(`/api/v1/safety/revisions/${revisionId}/ai-confirm?${params}`, {
    method: 'POST',
    headers: authHeaders,
  })
}

export async function identifyRevisionScope(revisionId: string, authHeaders?: Record<string, string>) {
  return apiFetch<RegulationRevisionApiResponse>(`/api/v1/safety/revisions/${revisionId}/identify-scope`, {
    method: 'POST',
    headers: authHeaders,
  })
}

// ============ SpecialOperationPersonnel ============

export async function getPersonnelList(params: QueryOf<'/api/v1/safety/special-operation-personnel', 'get'> = {}, authHeaders?: Record<string, string>) {
  return apiFetch<SpecialOperationPersonnelListApiResponse>(`/api/v1/safety/special-operation-personnel${buildQueryString(params)}`, { headers: authHeaders })
}

export async function getPersonnel(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<SpecialOperationPersonnelApiResponse>(`/api/v1/safety/special-operation-personnel/${id}`, { headers: authHeaders })
}

export async function createPersonnel(data: Schemas['SpecialOperationPersonnelCreate'], authHeaders?: Record<string, string>) {
  return apiFetch<SpecialOperationPersonnelApiResponse>('/api/v1/safety/special-operation-personnel', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function updatePersonnel(id: string, data: Schemas['SpecialOperationPersonnelUpdate'], authHeaders?: Record<string, string>) {
  return apiFetch<SpecialOperationPersonnelApiResponse>(`/api/v1/safety/special-operation-personnel/${id}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function deletePersonnel(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<SpecialOperationPersonnelApiResponse>(`/api/v1/safety/special-operation-personnel/${id}`, {
    method: 'DELETE',
    headers: authHeaders,
  })
}

// ============ SpecialOperationPermit ============

export async function getPermitList(params: QueryOf<'/api/v1/safety/special-operation-permits', 'get'> = {}, authHeaders?: Record<string, string>) {
  return apiFetch<SpecialOperationPermitListApiResponse>(`/api/v1/safety/special-operation-permits${buildQueryString(params)}`, { headers: authHeaders })
}

export async function getPermit(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<SpecialOperationPermitApiResponse>(`/api/v1/safety/special-operation-permits/${id}`, { headers: authHeaders })
}

export async function createPermit(data: Schemas['SpecialOperationPermitCreate'], authHeaders?: Record<string, string>) {
  return apiFetch<SpecialOperationPermitApiResponse>('/api/v1/safety/special-operation-permits', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function updatePermit(id: string, data: Schemas['SpecialOperationPermitUpdate'], authHeaders?: Record<string, string>) {
  return apiFetch<SpecialOperationPermitApiResponse>(`/api/v1/safety/special-operation-permits/${id}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function deletePermit(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<SpecialOperationPermitApiResponse>(`/api/v1/safety/special-operation-permits/${id}`, {
    method: 'DELETE',
    headers: authHeaders,
  })
}

export async function submitPermit(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<SpecialOperationPermitApiResponse>(`/api/v1/safety/special-operation-permits/${id}/submit`, {
    method: 'POST',
    headers: authHeaders,
  })
}

export async function approvePermit(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<SpecialOperationPermitApiResponse>(`/api/v1/safety/special-operation-permits/${id}/approve`, {
    method: 'POST',
    headers: authHeaders,
  })
}

export async function rejectPermit(id: string, reason: string, authHeaders?: Record<string, string>) {
  return apiFetch<SpecialOperationPermitApiResponse>(`/api/v1/safety/special-operation-permits/${id}/reject?reason=${encodeURIComponent(reason)}`, {
    method: 'POST',
    headers: authHeaders,
  })
}

export async function startPermit(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<SpecialOperationPermitApiResponse>(`/api/v1/safety/special-operation-permits/${id}/start`, {
    method: 'POST',
    headers: authHeaders,
  })
}

export async function completePermit(id: string, method: string, authHeaders?: Record<string, string>) {
  return apiFetch<SpecialOperationPermitApiResponse>(`/api/v1/safety/special-operation-permits/${id}/complete?method=${encodeURIComponent(method)}`, {
    method: 'POST',
    headers: authHeaders,
  })
}

export async function archivePermit(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<SpecialOperationPermitApiResponse>(`/api/v1/safety/special-operation-permits/${id}/archive`, {
    method: 'POST',
    headers: authHeaders,
  })
}

// ============ SafetyKnowledgeArticle ============

export async function getKnowledgeArticles(params: QueryOf<'/api/v1/safety/knowledge-articles', 'get'> = {}, authHeaders?: Record<string, string>) {
  return safeApiFetch<SafetyKnowledgeArticleResponse[]>(`/api/v1/safety/knowledge-articles${buildQueryString(params)}`, { headers: authHeaders })
}

export async function getKnowledgeArticle(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<SafetyKnowledgeArticleApiResponse>(`/api/v1/safety/knowledge-articles/${id}`, { headers: authHeaders })
}

export async function createKnowledgeArticle(data: Schemas['SafetyKnowledgeArticleCreate'], authHeaders?: Record<string, string>) {
  return apiFetch<SafetyKnowledgeArticleApiResponse>('/api/v1/safety/knowledge-articles', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function updateKnowledgeArticle(id: string, data: Schemas['SafetyKnowledgeArticleUpdate'], authHeaders?: Record<string, string>) {
  return apiFetch<SafetyKnowledgeArticleApiResponse>(`/api/v1/safety/knowledge-articles/${id}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function deleteKnowledgeArticle(id: string, authHeaders?: Record<string, string>) {
  return safeApiFetch<null>(`/api/v1/safety/knowledge-articles/${id}`, {
    method: 'DELETE',
    headers: authHeaders,
  })
}

export async function publishKnowledgeArticle(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<SafetyKnowledgeArticleApiResponse>(`/api/v1/safety/knowledge-articles/${id}/publish`, {
    method: 'POST',
    headers: authHeaders,
  })
}

export async function archiveKnowledgeArticle(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<SafetyKnowledgeArticleApiResponse>(`/api/v1/safety/knowledge-articles/${id}/archive`, {
    method: 'POST',
    headers: authHeaders,
  })
}



export async function uploadKnowledgeAttachment(articleId: string, file: File, authHeaders?: Record<string, string>) {
  const formData = new FormData()
  formData.append('file', file)
  return uploadFetch(`/api/v1/safety/knowledge-articles/${articleId}/upload`, formData, authHeaders)
}





export async function submitPptGeneration(articleId: string, data: PptGenerateRequest, authHeaders?: Record<string, string>) {
  const accepted = await apiFetchData<AsyncJobAccepted>(`/api/v1/safety/knowledge-articles/${articleId}/generate-ppt`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
  return accepted.job_id
}

export async function getPptGenerationJob(jobId: string, authHeaders?: Record<string, string>) {
  return apiFetchData<AsyncJobState>(`/api/v1/safety/knowledge-articles/ppt-jobs/${jobId}`, {
    method: 'GET',
    headers: authHeaders,
  })
}

export async function getPptHistory(articleId: string, authHeaders?: Record<string, string>) {
  return apiFetch<SafetyKnowledgePptHistoryApiResponse>(`/api/v1/safety/knowledge-articles/${articleId}/ppt-history`, { headers: authHeaders })
}

export async function generateSummary(articleId: string, authHeaders?: Record<string, string>) {
  return apiFetch<SafetyKnowledgeGenerateSummaryApiResponse>(`/api/v1/safety/knowledge-articles/${articleId}/generate-summary`, {
    method: 'POST',
    headers: authHeaders,
  })
}


export async function batchImportKnowledgeArticles(formData: FormData, authHeaders?: Record<string, string>) {
  return uploadFetch("/api/v1/safety/knowledge-articles/batch-import", formData, authHeaders)
}

// ============ SpecialOperationReport ============

export async function getSpecialOperationReports(params: QueryOf<'/api/v1/safety/special-operation-reports', 'get'> = {}, authHeaders?: Record<string, string>) {
  return apiFetch<SpecialOperationReportListApiResponse>(`/api/v1/safety/special-operation-reports${buildQueryString(params)}`, { headers: authHeaders })
}

export async function getSpecialOperationReport(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<SpecialOperationReportApiResponse>(`/api/v1/safety/special-operation-reports/${id}`, { headers: authHeaders })
}

export async function createSpecialOperationReport(data: Schemas['SpecialOperationReportCreate'], authHeaders?: Record<string, string>) {
  return apiFetch<SpecialOperationReportApiResponse>('/api/v1/safety/special-operation-reports', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function updateSpecialOperationReport(id: string, data: Schemas['SpecialOperationReportUpdate'], authHeaders?: Record<string, string>) {
  return apiFetch<SpecialOperationReportApiResponse>(`/api/v1/safety/special-operation-reports/${id}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function deleteSpecialOperationReport(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<SpecialOperationReportApiResponse>(`/api/v1/safety/special-operation-reports/${id}`, {
    method: 'DELETE',
    headers: authHeaders,
  })
}

export async function submitSpecialOperationReport(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<SpecialOperationReportApiResponse>(`/api/v1/safety/special-operation-reports/${id}/submit`, {
    method: 'POST',
    headers: authHeaders,
  })
}

export async function approveSpecialOperationReport(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<SpecialOperationReportApiResponse>(`/api/v1/safety/special-operation-reports/${id}/approve`, {
    method: 'POST',
    headers: authHeaders,
  })
}

export async function rejectSpecialOperationReport(id: string, reason: string, authHeaders?: Record<string, string>) {
  const body: RejectSpecialOperationReportRequest = { reason }
  return apiFetch<SpecialOperationReportApiResponse>(`/api/v1/safety/special-operation-reports/${id}/reject`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(body),
  })
}

export async function setSpecialOperationReportCritical(id: string, data: Schemas['SetCriticalRequest'], authHeaders?: Record<string, string>) {
  return apiFetch<SpecialOperationReportApiResponse>(`/api/v1/safety/special-operation-reports/${id}/critical`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

// ============ SpecialOperationLedger ============

export async function getSpecialOperationLedger(params: QueryOf<'/api/v1/safety/special-operation-ledger', 'get'> = {}, authHeaders?: Record<string, string>) {
  return apiFetch<SpecialOperationReportListApiResponse>(`/api/v1/safety/special-operation-ledger${buildQueryString(params)}`, { headers: authHeaders })
}

export async function getSpecialOperationLedgerStats(authHeaders?: Record<string, string>) {
  return apiFetch<SpecialOperationLedgerStatsApiResponse>('/api/v1/safety/special-operation-ledger/stats', { headers: authHeaders })
}

// ============ DailyRiskReport ============

export async function getDailyRiskReports(params: QueryOf<'/api/v1/safety/daily-risk-reports', 'get'> = {}, authHeaders?: Record<string, string>) {
  return safeApiFetch<DailyRiskReportResponse[]>(`/api/v1/safety/daily-risk-reports${buildQueryString(params)}`, { headers: authHeaders })
}

export async function getDailyRiskReport(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<DailyRiskReportApiResponse>(`/api/v1/safety/daily-risk-reports/${id}`, { headers: authHeaders })
}

export async function createDailyRiskReport(data: Schemas['DailyRiskReportCreate'], authHeaders?: Record<string, string>) {
  return apiFetch<DailyRiskReportApiResponse>('/api/v1/safety/daily-risk-reports', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function updateDailyRiskReport(id: string, data: Schemas['DailyRiskReportUpdate'], authHeaders?: Record<string, string>) {
  return apiFetch<DailyRiskReportApiResponse>(`/api/v1/safety/daily-risk-reports/${id}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function deleteDailyRiskReport(id: string, authHeaders?: Record<string, string>) {
  return safeApiFetch<null>(`/api/v1/safety/daily-risk-reports/${id}`, {
    method: 'DELETE',
    headers: authHeaders,
  })
}

export async function submitDailyRiskReport(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<DailyRiskReportApiResponse>(`/api/v1/safety/daily-risk-reports/${id}/submit`, {
    method: 'POST',
    headers: authHeaders,
  })
}

export async function approveDailyRiskReport(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<DailyRiskReportApiResponse>(`/api/v1/safety/daily-risk-reports/${id}/approve`, {
    method: 'POST',
    headers: authHeaders,
  })
}

export async function rejectDailyRiskReport(id: string, reason: string, authHeaders?: Record<string, string>) {
  return apiFetch<DailyRiskReportApiResponse>(`/api/v1/safety/daily-risk-reports/${id}/reject?reason=${encodeURIComponent(reason)}`, {
    method: 'POST',
    headers: authHeaders,
  })
}

export async function getHazardRiskOptions(params: QueryOf<'/api/v1/safety/hazard-identifications/risk-options', 'get'> = {}, authHeaders?: Record<string, string>) {
  return safeApiFetch<HazardRiskOption[]>(`/api/v1/safety/hazard-identifications/risk-options${buildQueryString(params)}`, { headers: authHeaders })
}

// ============ EhsChange ============

export async function getEhsChanges(params: QueryOf<'/api/v1/safety/ehs-changes', 'get'> = {}, authHeaders?: Record<string, string>) {
  return safeApiFetch<EhsChangeResponse[]>(`/api/v1/safety/ehs-changes${buildQueryString(params)}`, { headers: authHeaders })
}

export async function getEhsChange(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<EhsChangeApiResponse>(`/api/v1/safety/ehs-changes/${id}`, { headers: authHeaders })
}

export async function createEhsChange(data: Schemas['EhsChangeCreate'], authHeaders?: Record<string, string>) {
  return apiFetch<EhsChangeApiResponse>('/api/v1/safety/ehs-changes', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function updateEhsChange(id: string, data: Schemas['EhsChangeUpdate'], authHeaders?: Record<string, string>) {
  return apiFetch<EhsChangeApiResponse>(`/api/v1/safety/ehs-changes/${id}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function deleteEhsChange(id: string, authHeaders?: Record<string, string>) {
  return safeApiFetch<null>(`/api/v1/safety/ehs-changes/${id}`, {
    method: 'DELETE',
    headers: authHeaders,
  })
}

export async function submitEhsChange(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<EhsChangeApiResponse>(`/api/v1/safety/ehs-changes/${id}/submit`, {
    method: 'POST',
    headers: authHeaders,
  })
}

export async function approveEhsChange(id: string, data: Schemas['ApproveEhsChangeRequest'], authHeaders?: Record<string, string>) {
  return apiFetch<EhsChangeApiResponse>(`/api/v1/safety/ehs-changes/${id}/approve`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function rejectEhsChange(id: string, comments?: string, authHeaders?: Record<string, string>) {
  const body: RejectEhsChangeRequest = { comments: comments ?? null }
  return apiFetch<EhsChangeApiResponse>(`/api/v1/safety/ehs-changes/${id}/reject`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(body),
  })
}

export async function startImplementationEhsChange(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<EhsChangeApiResponse>(`/api/v1/safety/ehs-changes/${id}/start-implementation`, {
    method: 'POST',
    headers: authHeaders,
  })
}

export async function commissionEhsChange(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<EhsChangeApiResponse>(`/api/v1/safety/ehs-changes/${id}/commission`, {
    method: 'POST',
    headers: authHeaders,
  })
}

export async function closeEhsChange(id: string, data: Schemas['CloseEhsChangeRequest'], authHeaders?: Record<string, string>) {
  return apiFetch<EhsChangeApiResponse>(`/api/v1/safety/ehs-changes/${id}/close`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function cancelEhsChange(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<EhsChangeApiResponse>(`/api/v1/safety/ehs-changes/${id}/cancel`, {
    method: 'POST',
    headers: authHeaders,
  })
}

export async function addRiskAssessment(id: string, data: Schemas['RiskAssessmentItem'], authHeaders?: Record<string, string>) {
  return apiFetch<EhsChangeApiResponse>(`/api/v1/safety/ehs-changes/${id}/risk-assessments`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function updateActionItem(id: string, index: number, status: UpdateActionItemStatusRequest['status'], authHeaders?: Record<string, string>) {
  const body: UpdateActionItemStatusRequest = { status }
  return apiFetch<EhsChangeApiResponse>(`/api/v1/safety/ehs-changes/${id}/action-items/${index}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify(body),
  })
}

export async function updatePSSRChecklist(id: string, data: Schemas['PSSRChecklistItem'][], authHeaders?: Record<string, string>) {
  return apiFetch<EhsChangeApiResponse>(`/api/v1/safety/ehs-changes/${id}/pssr-checklist`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function submitVerification(id: string, data: Schemas['SubmitVerificationRequest'], authHeaders?: Record<string, string>) {
  return apiFetch<EhsChangeApiResponse>(`/api/v1/safety/ehs-changes/${id}/verification`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

// ============ OhHazardMonitor ============

export async function getOhHazardMonitors(params: QueryOf<'/api/v1/safety/oh-hazard-monitors', 'get'> = {}, authHeaders?: Record<string, string>) {
  return safeApiFetch<OhHazardMonitorResponse[]>(`/api/v1/safety/oh-hazard-monitors${buildQueryString(params)}`, { headers: authHeaders })
}

export async function getOhHazardMonitor(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<OhHazardMonitorApiResponse>(`/api/v1/safety/oh-hazard-monitors/${id}`, { headers: authHeaders })
}

export async function createOhHazardMonitor(data: Schemas['OhHazardMonitorCreate'], authHeaders?: Record<string, string>) {
  return apiFetch<OhHazardMonitorApiResponse>('/api/v1/safety/oh-hazard-monitors', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function updateOhHazardMonitor(id: string, data: Schemas['OhHazardMonitorUpdate'], authHeaders?: Record<string, string>) {
  return apiFetch<OhHazardMonitorApiResponse>(`/api/v1/safety/oh-hazard-monitors/${id}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function deleteOhHazardMonitor(id: string, authHeaders?: Record<string, string>) {
  return safeApiFetch<null>(`/api/v1/safety/oh-hazard-monitors/${id}`, {
    method: 'DELETE',
    headers: authHeaders,
  })
}

export async function startMonitor(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<OhHazardMonitorApiResponse>(`/api/v1/safety/oh-hazard-monitors/${id}/start`, {
    method: 'POST',
    headers: authHeaders,
  })
}

export async function completeMonitor(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<OhHazardMonitorApiResponse>(`/api/v1/safety/oh-hazard-monitors/${id}/complete`, {
    method: 'POST',
    headers: authHeaders,
  })
}

export async function verifyMonitor(id: string, data: Schemas['VerifyMonitorRequest'], authHeaders?: Record<string, string>) {
  return apiFetch<OhHazardMonitorApiResponse>(`/api/v1/safety/oh-hazard-monitors/${id}/verify`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function addDetectionResult(id: string, data: Schemas['DetectionResultItem'], authHeaders?: Record<string, string>) {
  return apiFetch<OhHazardMonitorApiResponse>(`/api/v1/safety/oh-hazard-monitors/${id}/detection-results`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function updateDetectionResult(id: string, index: number, data: Schemas['DetectionResultItem'], authHeaders?: Record<string, string>) {
  return apiFetch<OhHazardMonitorApiResponse>(`/api/v1/safety/oh-hazard-monitors/${id}/detection-results/${index}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function deleteDetectionResult(id: string, index: number, authHeaders?: Record<string, string>) {
  return safeApiFetch<null>(`/api/v1/safety/oh-hazard-monitors/${id}/detection-results/${index}`, {
    method: 'DELETE',
    headers: authHeaders,
  })
}

export async function addMonitorAbnormality(id: string, data: Schemas['AbnormalityRecordItem'], authHeaders?: Record<string, string>) {
  return apiFetch<OhHazardMonitorApiResponse>(`/api/v1/safety/oh-hazard-monitors/${id}/abnormality-records`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function updateMonitorAbnormalityStatus(id: string, index: number, status: UpdateAbnormalityStatusRequest['status'], authHeaders?: Record<string, string>) {
  const body: UpdateAbnormalityStatusRequest = { status }
  return apiFetch<OhHazardMonitorApiResponse>(`/api/v1/safety/oh-hazard-monitors/${id}/abnormality-records/${index}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify(body),
  })
}

// ============ OhHealthExam ============

export async function getOhHealthExams(params: QueryOf<'/api/v1/safety/oh-health-exams', 'get'> = {}, authHeaders?: Record<string, string>) {
  return safeApiFetch<OhHealthExamResponse[]>(`/api/v1/safety/oh-health-exams${buildQueryString(params)}`, { headers: authHeaders })
}

export async function getOhHealthExam(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<OhHealthExamApiResponse>(`/api/v1/safety/oh-health-exams/${id}`, { headers: authHeaders })
}

export async function createOhHealthExam(data: Schemas['OhHealthExamCreate'], authHeaders?: Record<string, string>) {
  return apiFetch<OhHealthExamApiResponse>('/api/v1/safety/oh-health-exams', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function updateOhHealthExam(id: string, data: Schemas['OhHealthExamUpdate'], authHeaders?: Record<string, string>) {
  return apiFetch<OhHealthExamApiResponse>(`/api/v1/safety/oh-health-exams/${id}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function deleteOhHealthExam(id: string, authHeaders?: Record<string, string>) {
  return safeApiFetch<null>(`/api/v1/safety/oh-health-exams/${id}`, {
    method: 'DELETE',
    headers: authHeaders,
  })
}

export async function startExam(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<OhHealthExamApiResponse>(`/api/v1/safety/oh-health-exams/${id}/start`, {
    method: 'POST',
    headers: authHeaders,
  })
}

export async function completeExam(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<OhHealthExamApiResponse>(`/api/v1/safety/oh-health-exams/${id}/complete`, {
    method: 'POST',
    headers: authHeaders,
  })
}

export async function archiveExam(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<OhHealthExamApiResponse>(`/api/v1/safety/oh-health-exams/${id}/archive`, {
    method: 'POST',
    headers: authHeaders,
  })
}

export async function addExamItem(id: string, data: Schemas['ExamResultItem'], authHeaders?: Record<string, string>) {
  return apiFetch<OhHealthExamApiResponse>(`/api/v1/safety/oh-health-exams/${id}/exam-items`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function updateExamItem(id: string, index: number, data: Schemas['ExamResultItem'], authHeaders?: Record<string, string>) {
  return apiFetch<OhHealthExamApiResponse>(`/api/v1/safety/oh-health-exams/${id}/exam-items/${index}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function deleteExamItem(id: string, index: number, authHeaders?: Record<string, string>) {
  return safeApiFetch<null>(`/api/v1/safety/oh-health-exams/${id}/exam-items/${index}`, {
    method: 'DELETE',
    headers: authHeaders,
  })
}

export async function setExamConclusion(id: string, data: Schemas['SetExamConclusionRequest'], authHeaders?: Record<string, string>) {
  return apiFetch<OhHealthExamApiResponse>(`/api/v1/safety/oh-health-exams/${id}/conclusion`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function addExamAbnormality(id: string, data: Schemas['AbnormalityRecordItem'], authHeaders?: Record<string, string>) {
  return apiFetch<OhHealthExamApiResponse>(`/api/v1/safety/oh-health-exams/${id}/abnormality-records`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(data),
  })
}

export async function updateExamAbnormalityStatus(id: string, index: number, status: UpdateAbnormalityStatusRequest['status'], authHeaders?: Record<string, string>) {
  const body: UpdateAbnormalityStatusRequest = { status }
  return apiFetch<OhHealthExamApiResponse>(`/api/v1/safety/oh-health-exams/${id}/abnormality-records/${index}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify(body),
  })
}

// ============ SpecialOps ============

export async function parseSpecialOpsExportQuery(query: string, authHeaders?: Record<string, string>) {
  return apiFetch<LedgerQueryParseApiResponse>('/api/v1/safety/special-operation-ledger/parse-query', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ natural_query: query }),
  })
}

export async function submitSpecialOpsExportJob(data: Schemas['LedgerExportRequest']): Promise<string> {
  const accepted = await apiFetchData<AsyncJobAccepted>('/api/v1/safety/special-operation-ledger/export-jobs', {
    method: 'POST',
    body: JSON.stringify(data),
  })
  return accepted.job_id
}

export async function getSpecialOpsExportJob(jobId: string): Promise<AsyncJobState> {
  return apiFetchData<AsyncJobState>(`/api/v1/safety/special-operation-ledger/export-jobs/${jobId}`)
}

export async function downloadSpecialOpsExportJob(jobId: string): Promise<{ blob: Blob; filename: string }> {
  return downloadExportArtifact(`/api/v1/safety/special-operation-ledger/export-jobs/${jobId}/download`, '特殊作业台账.xlsx')
}

async function downloadExportArtifact(path: string, fallbackFilename: string): Promise<{ blob: Blob; filename: string }> {
  const response = await apiFetchRaw(path, { method: 'GET' })
  const disposition = response.headers.get('Content-Disposition') ?? ''
  const encodedMatch = disposition.match(/filename\*=UTF-8''([^;]+)/i)
  const filename = encodedMatch?.[1] ? decodeURIComponent(encodedMatch[1]) : fallbackFilename
  return { blob: await response.blob(), filename }
}

// ============ AI Workflow Config APIs ============

export async function getAIWorkflowConfigs(params: QueryOf<'/api/v1/safety/ai-workflow-configs', 'get'>, authHeaders?: Record<string, string>) {
  return safeApiFetch<AIWorkflowConfigResponse[]>(`/api/v1/safety/ai-workflow-configs${buildQueryString(params)}`, {
    method: 'GET',
    headers: authHeaders,
  })
}

export async function createAIWorkflowConfig(data: Schemas['AIWorkflowConfigCreate'], authHeaders?: Record<string, string>) {
  return apiFetch<AIWorkflowConfigApiResponse>('/api/v1/safety/ai-workflow-configs', {
    method: 'POST',
    headers: { ...authHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
}

export async function updateAIWorkflowConfig(id: string, data: Schemas['AIWorkflowConfigUpdate'], authHeaders?: Record<string, string>) {
  return apiFetch<AIWorkflowConfigApiResponse>(`/api/v1/safety/ai-workflow-configs/${id}`, {
    method: 'PUT',
    headers: { ...authHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
}

export async function deleteAIWorkflowConfig(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<AIWorkflowConfigApiResponse>(`/api/v1/safety/ai-workflow-configs/${id}`, {
    method: 'DELETE',
    headers: authHeaders,
  })
}

// ============ Scheduled Task APIs ============

export async function getScheduledTasks(params: QueryOf<'/api/v1/safety/scheduled-tasks', 'get'>, authHeaders?: Record<string, string>) {
  return safeApiFetch<ScheduledTaskResponse[]>(`/api/v1/safety/scheduled-tasks${buildQueryString(params)}`, {
    method: 'GET',
    headers: authHeaders,
  })
}

export async function getScheduledTask(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<ScheduledTaskApiResponse>(`/api/v1/safety/scheduled-tasks/${id}`, {
    method: 'GET',
    headers: authHeaders,
  })
}

export async function createScheduledTask(data: Schemas['ScheduledTaskCreate'], authHeaders?: Record<string, string>) {
  return apiFetch<ScheduledTaskApiResponse>('/api/v1/safety/scheduled-tasks', {
    method: 'POST',
    headers: { ...authHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
}

export async function updateScheduledTask(id: string, data: Schemas['ScheduledTaskUpdate'], authHeaders?: Record<string, string>) {
  return apiFetch<ScheduledTaskApiResponse>(`/api/v1/safety/scheduled-tasks/${id}`, {
    method: 'PUT',
    headers: { ...authHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
}

export async function deleteScheduledTask(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<ScheduledTaskApiResponse>(`/api/v1/safety/scheduled-tasks/${id}`, {
    method: 'DELETE',
    headers: authHeaders,
  })
}

export async function toggleScheduledTask(id: string, enabled: boolean, authHeaders?: Record<string, string>) {
  const body: ToggleScheduledTaskRequest = { enabled }
  return apiFetch<ScheduledTaskApiResponse>(`/api/v1/safety/scheduled-tasks/${id}/toggle`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(body),
  })
}

export async function runScheduledTaskNow(id: string, authHeaders?: Record<string, string>) {
  return apiFetch<ScheduledTaskLogApiResponse>(`/api/v1/safety/scheduled-tasks/${id}/run`, {
    method: 'POST',
    headers: authHeaders,
  })
}

export async function getScheduledTaskLogs(taskId: string, authHeaders?: Record<string, string>) {
  return apiFetch<ScheduledTaskLogListApiResponse>(`/api/v1/safety/scheduled-tasks/${taskId}/logs`, {
    method: 'GET',
    headers: authHeaders,
  })
}

export async function getDataSourceOptions(authHeaders?: Record<string, string>) {
  return apiFetch<DataSourceOptionListApiResponse>('/api/v1/safety/scheduled-tasks/data-source-options', {
    method: 'GET',
    headers: authHeaders,
  })
}

export async function getFeishuChats(authHeaders?: Record<string, string>) {
  return apiFetch<FeishuChatListApiResponse>('/api/v1/safety/scheduled-tasks/feishu-chats', {
    method: 'GET',
    headers: authHeaders,
  })
}

export async function previewCard(data: Schemas['CardPreviewRequest'], authHeaders?: Record<string, string>) {
  return apiFetch<CardPreviewApiResponse>('/api/v1/safety/scheduled-tasks/preview-card', {
    method: 'POST',
    headers: { ...authHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
}

// ============ Hazard Revision APIs ============

