import type { components } from '@/types/generated/schema'
import { apiFetch, apiFetchData } from '@/lib/api/server/base'
import type {
  Instrument,
  InstrumentListResponse,
  InstrumentCreate,
  InstrumentUpdate,
  InstrumentFilter,
  CalibrationRule,
  CalibrationRuleCreate,
  CalibrationRuleUpdate,
  CalibrationRecord,
  CalibrationRecordListResponse,
  CalibrationRecordCreate,
  CalibrationRecordUpdate,
  CalibrationRecordFilter,
  UpcomingCalibrationPlanItem,
  UpcomingCalibrationResponse,
  ReminderResponse,
  RecordsForReminderResponse,
  ReminderConfig,
  ReminderConfigListResponse,
  ReminderConfigCreate,
  ReminderConfigUpdate,
  FeishuResolveUserData,
} from '@/types/instrument'

export async function getInstruments(params: InstrumentFilter = {}) {
  const searchParams = new URLSearchParams()
  if (params.page) searchParams.set('page', String(params.page))
  if (params.page_size) searchParams.set('page_size', String(params.page_size))
  if (params.instrument_no) searchParams.set('instrument_no', params.instrument_no)
  if (params.instrument_name) searchParams.set('instrument_name', params.instrument_name)
  if (params.category) searchParams.set('category', params.category)
  if (params.is_active !== undefined) searchParams.set('is_active', String(params.is_active))
  if (params.status) searchParams.set('status', params.status)
  if (params.is_overdue !== undefined) searchParams.set('is_overdue', String(params.is_overdue))
  const queryString = searchParams.toString()
  return apiFetchData<InstrumentListResponse>(`/api/v1/quality/instrument${queryString ? `?${queryString}` : ''}`)
}

export async function getInstrument(id: string) {
  return apiFetchData<Instrument>(`/api/v1/quality/instrument/${id}`)
}

export async function createInstrument(data: InstrumentCreate) {
  return apiFetchData<Instrument>('/api/v1/quality/instrument', {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateInstrument(id: string, data: InstrumentUpdate) {
  return apiFetchData<Instrument>(`/api/v1/quality/instrument/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteInstrument(id: string) {
  return apiFetch<null>(`/api/v1/quality/instrument/${id}`, {
    method: 'DELETE',
  })
}

export async function deactivateInstrument(id: string, reason: string) {
  return apiFetchData<Instrument>(
    `/api/v1/quality/instrument/${id}/deactivate?reason=${encodeURIComponent(reason)}`,
    { method: 'POST' }
  )
}

export async function getUpcomingCalibrations(days: number = 30) {
  return apiFetchData<UpcomingCalibrationPlanItem[]>(`/api/v1/quality/instrument/upcoming?days=${days}`)
}

export async function getCalibrationRules(instrumentId?: string) {
  const endpoint = instrumentId
    ? `/api/v1/quality/instrument/rules?instrument_id=${instrumentId}`
    : '/api/v1/quality/instrument/rules'
  return apiFetchData<CalibrationRule[]>(endpoint)
}

export async function getCalibrationRule(id: string) {
  return apiFetchData<CalibrationRule>(`/api/v1/quality/instrument/rules/${id}`)
}

export async function createCalibrationRule(data: CalibrationRuleCreate) {
  return apiFetchData<CalibrationRule>('/api/v1/quality/instrument/rules', {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateCalibrationRule(id: string, data: CalibrationRuleUpdate) {
  return apiFetchData<CalibrationRule>(`/api/v1/quality/instrument/rules/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteCalibrationRule(id: string) {
  return apiFetch<null>(`/api/v1/quality/instrument/rules/${id}`, {
    method: 'DELETE',
  })
}

export async function getCalibrationRecords(params: CalibrationRecordFilter = {}) {
  const searchParams = new URLSearchParams()
  if (params.page) searchParams.set('page', String(params.page))
  if (params.page_size) searchParams.set('page_size', String(params.page_size))
  if (params.instrument_id) searchParams.set('instrument_id', params.instrument_id)
  if (params.rule_id) searchParams.set('rule_id', params.rule_id)
  if (params.calibration_no) searchParams.set('calibration_no', params.calibration_no)
  if (params.calibration_result) searchParams.set('calibration_result', params.calibration_result)
  if (params.status) searchParams.set('status', params.status)
  if (params.calibration_method) searchParams.set('calibration_method', params.calibration_method)
  if (params.start_date) searchParams.set('start_date', params.start_date)
  if (params.end_date) searchParams.set('end_date', params.end_date)
  const queryString = searchParams.toString()
  return apiFetchData<CalibrationRecordListResponse>(`/api/v1/quality/instrument/records${queryString ? `?${queryString}` : ''}`)
}

export async function getCalibrationRecord(id: string) {
  return apiFetchData<CalibrationRecord>(`/api/v1/quality/instrument/records/${id}`)
}

export async function createCalibrationRecord(data: CalibrationRecordCreate) {
  return apiFetchData<CalibrationRecord>('/api/v1/quality/instrument/records', {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateCalibrationRecord(id: string, data: CalibrationRecordUpdate) {
  return apiFetchData<CalibrationRecord>(`/api/v1/quality/instrument/records/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteCalibrationRecord(id: string) {
  return apiFetch<null>(`/api/v1/quality/instrument/records/${id}`, {
    method: 'DELETE',
  })
}

export async function submitCalibrationRecord(id: string) {
  return apiFetchData<CalibrationRecord>(`/api/v1/quality/instrument/records/${id}/submit`, {
    method: 'POST',
  })
}

export async function approveCalibrationRecordByAdmin(id: string) {
  return apiFetchData<CalibrationRecord>(`/api/v1/quality/instrument/records/${id}/approve?approved=true&approval_type=admin`, {
    method: 'POST',
  })
}

export async function approveCalibrationRecordByQA(id: string) {
  return apiFetchData<CalibrationRecord>(`/api/v1/quality/instrument/records/${id}/approve?approved=true&approval_type=qa`, {
    method: 'POST',
  })
}

export async function rejectCalibrationRecord(id: string, comments: string) {
  return apiFetchData<CalibrationRecord>(
    `/api/v1/quality/instrument/records/${id}/approve?approved=false&comments=${encodeURIComponent(comments)}&approval_type=admin`,
    { method: 'POST' }
  )
}


export async function submitRecognizeInstrumentLabel(
  file: File,
): Promise<components['schemas']['AsyncJobAccepted']> {
  const formData = new FormData()
  formData.append('file', file)
  return apiFetchData<components['schemas']['AsyncJobAccepted']>('/api/v1/quality/instrument/recognize', {
    method: 'POST',
    body: formData,
  })
}

export async function getUpcomingCalibrationRecords(days: number = 30): Promise<UpcomingCalibrationResponse> {
  return apiFetchData<UpcomingCalibrationResponse>(`/api/v1/quality/instrument/record/upcoming?days=${days}`)
}

export async function getRecordsForReminder(days: number = 30): Promise<RecordsForReminderResponse> {
  return apiFetchData<RecordsForReminderResponse>(`/api/v1/quality/instrument/record/for-reminder?days=${days}`)
}

export async function sendCalibrationReminder(
  configId: string,
  days: number = 30
): Promise<ReminderResponse> {
  // Only the config id travels. The credentials are read from the stored config
  // server-side — a secret in a query string lands in access logs and history.
  const params = new URLSearchParams({
    config_id: configId,
    days: String(days),
  })
  const result = await apiFetchData<ReminderResponse>(`/api/v1/quality/instrument/record/remind?${params}`, {
    method: 'POST',
  })
  return result
}

export async function getReminderConfigs(): Promise<ReminderConfigListResponse> {
  return apiFetchData<ReminderConfigListResponse>('/api/v1/quality/instrument/reminder-config')
}

export async function createReminderConfig(data: ReminderConfigCreate): Promise<ReminderConfig> {
  return apiFetchData<ReminderConfig>('/api/v1/quality/instrument/reminder-config', {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateReminderConfig(id: string, data: ReminderConfigUpdate): Promise<ReminderConfig> {
  return apiFetchData<ReminderConfig>(`/api/v1/quality/instrument/reminder-config/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteReminderConfig(id: string): Promise<void> {
  await apiFetch(`/api/v1/quality/instrument/reminder-config/${id}`, {
    method: 'DELETE',
  })
}

export async function autoTriggerReminders(): Promise<components['schemas']['AsyncJobAccepted']> {
  return apiFetchData<components['schemas']['AsyncJobAccepted']>(
    '/api/v1/quality/instrument/reminder/auto-trigger',
    {
      method: 'POST',
    },
  )
}

export async function fetchInstrumentJob(
  jobId: string,
): Promise<components['schemas']['AsyncJobState']> {
  return apiFetchData<components['schemas']['AsyncJobState']>(
    `/api/v1/quality/instrument/jobs/${encodeURIComponent(jobId)}`,
  )
}

export async function resolveFeishuUser(mobile?: string, email?: string): Promise<string | null> {
  const result = await apiFetchData<FeishuResolveUserData>('/api/v1/quality/instrument/feishu-contacts/resolve-user', {
    method: 'POST',
    body: JSON.stringify({ mobile, email }),
  })
  return result.open_id ?? null
}