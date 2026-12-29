import type { ModuleInfo } from '@/types/common'
import type { components } from '@/types/generated/schema'

export type { ModuleInfo }

type Schemas = components['schemas']

export type EnvReportType = 'gas' | 'water' | 'ldar'
export type EnvDictType = 'outlet' | 'test_item' | 'waste_name' | 'workshop'
export type EnvMonitoringType = 'gas' | 'water'

export type EnvPaginationMeta = Schemas['PaginationMeta']
export type EnvOverviewData = Schemas['EnvironmentOverviewData']
export type EnvReportDocumentItem = Schemas['ReportDocumentItem']
export type EnvReportBatchItem = Schemas['ReportBatchItem']
export type EnvMonitoringRecordItem = Schemas['MonitoringRecordItem']
export type EnvMonitoringRecordUpdate = Schemas['MonitoringRecordUpdate']
export type EnvBatchConfirmData = Schemas['BatchConfirmData']
export type EnvNmhcDetailPoint = Schemas['NmhcDetailPoint']
export type EnvNmhcMonthPoint = Schemas['NmhcMonthPoint']
export type EnvNmhcSummaryData = Schemas['NmhcSummaryData']
export type EnvLdarRecordItem = Schemas['LdarRecordItem']
export type EnvLdarRecordUpdate = Schemas['LdarRecordUpdate']
export type EnvDictionaryAliasItem = Schemas['DictionaryAliasItem']
export type EnvDictionaryAliasCreate = Schemas['DictionaryAliasCreate']
export type EnvDictionaryAliasUpdate = Schemas['DictionaryAliasUpdate']
export type EnvHazardousWasteItem = Schemas['HazardousWasteItem']
export type EnvHazardousWasteCreate = Schemas['HazardousWasteCreate']
export type EnvHazardousWasteUpdate = Schemas['HazardousWasteUpdate']
export type EnvWasteSyncStatusData = Schemas['WasteSyncStatusData']
export type EnvWasteSyncTriggerResultData = Schemas['WasteSyncTriggerResultData']
export type EnvActivatedCarbonItem = Schemas['ActivatedCarbonItem']
export type EnvActivatedCarbonCreate = Schemas['ActivatedCarbonCreate']
export type EnvActivatedCarbonUpdate = Schemas['ActivatedCarbonUpdate']
export type EnvActivatedCarbonReplaceRequest = Schemas['ActivatedCarbonReplaceRequest']
export type EnvActivatedCarbonHistoryItem = Schemas['ActivatedCarbonHistoryItem']
export type EnvCarbonReminderRunData = Schemas['CarbonReminderRunData']
export type EnvMonitoringPlanMeta = Schemas['MonitoringPlanMeta']
export type EnvMonitoringPlanItemStatus = Schemas['MonitoringPlanItemStatus']
export type EnvMonitoringPlanMatrixData = Schemas['MonitoringPlanMatrixData']
export type EnvFilterMeta = Schemas['EnvironmentFilterMeta']
export type EnvVoidRequest = Schemas['VoidRequest']
export type EnvActionMessageData = Schemas['ActionMessageData']

export interface EnvPaginatedResult<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
}

export interface EnvMonitoringQueryParams {
  status?: string
  outlet_name?: string
  item_name?: string
  year?: number
  start_date?: string
  end_date?: string
  keyword?: string
  page?: number
  page_size?: number
}

export interface EnvLdarQueryParams {
  year?: number
  quarter?: number
  status?: string
  page?: number
  page_size?: number
}

export interface EnvWasteQueryParams {
  status?: string
  sync_status?: string
  workshop_code?: string
  start_date?: string
  end_date?: string
  keyword?: string
  possible_duplicate_only?: boolean
  page?: number
  page_size?: number
}

export interface EnvCarbonQueryParams {
  status?: string
  workshop_code?: string
  keyword?: string
  page?: number
  page_size?: number
}

export interface EnvPlanQueryParams {
  year?: number
  monitoring_type?: EnvMonitoringType
  outlet_name?: string
  month?: number
  pending_only?: boolean
}
