'use server'

import { revalidatePath } from 'next/cache'
import { unwrapResponse } from '@/lib/api/envelope'
import type {
  CheckConfig,
  CheckItemType,
  CheckMain,
  CheckProblem,
  CheckStatus,
  FileType,
  HandleStatus,
  RiskLevel,
  UploadFileRequest,
  StartCheckRequest,
  HandleProblemRequest,
  QueryCheckRecordsRequest,
  UploadFileResponse,
  StartCheckResponse,
  CheckProgressResponse,
  CheckRecordResponse,
  CheckRecordDetailResponse,
  ExportReportResponse,
  HandleProblemResponse,
} from '@/types/doc-check'
import {
  startCheckApi,
  getCheckProgressApi,
  batchCheckApi,
  getCheckRecordsApi,
  getCheckRecordDetailApi,
  handleProblemApi,
  exportCheckReportApi,
  getCheckConfigApi,
  updateCheckConfigApi,
} from '@/lib/api/server/doc-check'

export async function uploadFile(
  request: UploadFileRequest,
): Promise<UploadFileResponse> {
  const file_id = `file_${Date.now()}_${Math.random().toString(36).slice(2)}`

  return {
    file_id,
    file_name: request.file_name,
    file_path: `/uploads/${file_id}`,
    file_size: 0,
    file_ext: request.file_name.split('.').pop() || '',
  }
}

export async function getUploadProgress(
  uploadId: string,
): Promise<{ progress: number; file_id?: string }> {
  return {
    progress: 100,
    file_id: uploadId,
  }
}

export async function startCheck(
  request: StartCheckRequest,
): Promise<StartCheckResponse> {
  const response = await startCheckApi({
    file_path: request.file_id,
    file_name: request.file_name || 'unknown',
    check_type: 'duplicate_check',
    operator: request.operator ?? null,
  })

  revalidatePath('/quality/doc-check')

  const data = unwrapResponse(response)

  return {
    task_id: data?.task_id || request.file_id,
    status: (data?.status as CheckStatus) || 'pending',
    message: data?.message ?? response.message,
  }
}

export async function getCheckProgress(
  taskId: string,
): Promise<CheckProgressResponse> {
  try {
    const data = unwrapResponse(await getCheckProgressApi(taskId))
    const status = (data?.status as CheckStatus) || 'pending'

    return {
      task_id: taskId,
      status,
      progress: status === 'completed' ? 100 : 50,
      current_step: status === 'completed' ? '完成' : '校验中',
      message: data?.result_summary ?? undefined,
    }
  } catch {
    return {
      task_id: taskId,
      status: 'pending',
      progress: 0,
      current_step: '等待处理',
    }
  }
}

export async function batchCheck(
  fileIds: string[],
  _checkConfig: CheckConfig,
  operator?: string,
): Promise<{ task_id: string; status: string }> {
  const data = unwrapResponse(
    await batchCheckApi({
      file_paths: fileIds,
      check_type: 'duplicate_check',
      operator: operator ?? null,
    }),
  )
  revalidatePath('/quality/doc-check')
  return {
    task_id: data?.task_id || fileIds[0],
    status: data?.status || 'pending',
  }
}

export async function getCheckRecords(
  filter?: QueryCheckRecordsRequest,
): Promise<CheckRecordResponse> {
  const data = unwrapResponse(
    await getCheckRecordsApi({
      status: filter?.status ?? null,
      file_code: filter?.file_no ?? null,
      start_date: filter?.start_date ?? null,
      end_date: filter?.end_date ?? null,
      page: filter?.page,
      page_size: filter?.page_size,
    }),
  )

  const items: CheckMain[] = (data?.items ?? []).map((item) => ({
    id: item.id,
    file_name: item.file_name || '',
    file_no: item.file_code || item.file_name || undefined,
    file_type: (item.file_type as FileType | null) ?? undefined,
    preparer: item.operator ?? undefined,
    prepare_date: item.created_at ?? undefined,
    status: (item.status as CheckStatus) || 'pending',
    total_problems: item.total_problems || 0,
    risk_high: item.risk_high || 0,
    risk_medium: item.risk_medium || 0,
    risk_low: item.risk_low || 0,
    operator: item.operator ?? undefined,
    created_at: item.created_at || '',
    updated_at: item.updated_at || '',
  }))

  return {
    items,
    total: data?.total ?? 0,
    page: data?.page ?? 1,
    page_size: data?.page_size ?? 20,
  }
}

export async function getCheckRecordDetail(
  id: string,
): Promise<CheckRecordDetailResponse> {
  const data = unwrapResponse(await getCheckRecordDetailApi(id))

  const problems: CheckProblem[] = (data?.problems ?? []).map((p) => ({
    id: p.id,
    main_id: id,
    problem_type: (p.problem_type as CheckItemType | null) || 'duplicate',
    risk_level: (p.risk_level as RiskLevel | null) || 'medium',
    location: p.location ?? undefined,
    description: p.description || '',
    suggestion: p.suggestion ?? undefined,
    handle_status: (p.handle_status as HandleStatus | null) || 'pending',
    ignore_reason: p.ignore_reason ?? undefined,
    created_at: p.created_at || '',
    updated_at: p.created_at || '',
  }))

  return {
    id: data?.id || '',
    file_name: data?.file_name || '',
    file_no: data?.file_code || data?.file_name || '',
    file_version: '',
    file_type: (data?.file_type as FileType | null) || 'sop',
    preparer: data?.operator || '',
    prepare_date: data?.created_at || '',
    status: (data?.status as CheckStatus) || 'pending',
    total_problems: data?.total_problems || 0,
    risk_high: data?.risk_high || 0,
    risk_medium: data?.risk_medium || 0,
    risk_low: data?.risk_low || 0,
    operator: data?.operator || '',
    created_at: data?.created_at || '',
    updated_at: data?.updated_at || '',
    problems,
  }
}

export async function handleProblem(
  problemId: string,
  request: HandleProblemRequest,
): Promise<HandleProblemResponse> {
  const data = unwrapResponse(
    await handleProblemApi(problemId, {
      handle_status: request.handle_status,
      ignore_reason: request.ignore_reason ?? null,
      operator: request.operator ?? null,
    }),
  )

  revalidatePath('/quality/doc-check')

  return {
    id: data?.id || problemId,
    handle_status: (data?.handle_status as HandleStatus) || request.handle_status,
    ignore_reason: data?.ignore_reason ?? undefined,
  }
}

export async function batchHandleProblems(
  problemIds: string[],
  request: HandleProblemRequest,
): Promise<{ success_count: number }> {
  let success_count = 0

  for (const problemId of problemIds) {
    try {
      await handleProblem(problemId, request)
      success_count++
    } catch {
      // 跳过失败的问题
    }
  }

  revalidatePath('/quality/doc-check')
  return { success_count }
}

export async function exportCheckReport(
  id: string,
  format: 'pdf' | 'excel' = 'pdf',
): Promise<ExportReportResponse> {
  const data = unwrapResponse(await exportCheckReportApi(id, format))

  return {
    download_url: data?.download_url || '',
    file_name: `校验报告_${id}.${format}`,
  }
}

export async function confirmCheck(
  _id: string,
  _operator?: string,
): Promise<{ success: boolean }> {
  revalidatePath('/quality/doc-check')
  return { success: true }
}

export async function cancelCheck(
  _taskId: string,
  _operator?: string,
): Promise<{ success: boolean }> {
  revalidatePath('/quality/doc-check')
  return { success: true }
}

export async function getCheckConfig(): Promise<CheckConfig> {
  try {
    const configs = unwrapResponse(await getCheckConfigApi()) ?? []

    const configMap: Record<string, string> = {}
    for (const c of configs) {
      configMap[c.config_key] = c.config_value
    }

    return {
      enable_duplicate_check: configMap.enable_duplicate_check !== 'false',
      enable_conflict_check: configMap.enable_conflict_check !== 'false',
      enable_regulation_check: configMap.enable_regulation_check !== 'false',
      enable_internal_control_check: configMap.enable_internal_control_check !== 'false',
      severe_duplicate_threshold: Number(configMap.severe_duplicate_threshold) || 85,
      suspected_duplicate_threshold: Number(configMap.suspected_duplicate_threshold) || 70,
    }
  } catch {
    return {
      enable_duplicate_check: true,
      enable_conflict_check: true,
      enable_regulation_check: true,
      enable_internal_control_check: false,
      severe_duplicate_threshold: 85,
      suspected_duplicate_threshold: 70,
    }
  }
}

export async function updateCheckConfig(
  config: CheckConfig,
  operator?: string,
): Promise<CheckConfig> {
  const configKeys: Array<keyof CheckConfig> = [
    'enable_duplicate_check',
    'enable_conflict_check',
    'enable_regulation_check',
    'enable_internal_control_check',
    'severe_duplicate_threshold',
    'suspected_duplicate_threshold',
  ]

  for (const key of configKeys) {
    const value = config[key]
    if (value !== undefined) {
      try {
        await updateCheckConfigApi(key, {
          config_value: String(value),
          operator: operator ?? null,
        })
      } catch {
        // 跳过失败
      }
    }
  }

  revalidatePath('/quality/doc-check')
  return config
}
