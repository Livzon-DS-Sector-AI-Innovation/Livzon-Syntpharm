import type { HttpHandler } from 'msw'
import type { components } from '@/types/generated/schema'
import { mockTypedGet, type RequestRecorder } from '../../utils/typed-msw'

export type WorkbenchOverviewSchema = components['schemas']['WorkbenchOverviewData']
export type ProjectSummarySchema = components['schemas']['ProjectSummary']
export type ProjectDetailSchema = components['schemas']['ProjectDetail']
export type VoiceOptionSchema = components['schemas']['VoiceOption']
export type AiConfigListSchema = components['schemas']['AiConfigListResponse']

export function buildWorkbenchOverview(
  overrides?: Partial<WorkbenchOverviewSchema>,
): WorkbenchOverviewSchema {
  return {
    generated_at: '2026-12-22T09:00:00Z',
    degraded_sources: [],
    todos: {
      total: 2,
      unread_total: 1,
      has_more: false,
      person_total: 2,
      role_total: 0,
      groups: [
        {
          module_key: 'quality',
          module_label: '质量管理',
          count: 2,
          has_more: false,
          items: [
            {
              id: 'todo-1',
              source: 'deviation',
              module_key: 'quality',
              module_label: '质量管理',
              doc_type_label: '偏差审批',
              title: 'DEV-2026-088 反应温度偏离审批',
              doc_no: 'DEV-2026-088',
              status: 'pending',
              status_label: '待审核',
              step_label: 'QA复核',
              match_kind: 'person',
              match_kind_label: '指派给我',
              age_days: 1,
              overdue: false,
              path: '/quality/deviation',
              my_roles: ['reviewer'],
              is_read: false,
              fingerprint: 'fp-todo-1',
            },
          ],
        },
      ],
    },
    processes: {
      total: 1,
      has_more: false,
      groups: [
        {
          module_key: 'procurement',
          module_label: '采购管理',
          count: 1,
          has_more: false,
          items: [
            {
              id: 'proc-1',
              source: 'purchase_request',
              module_key: 'procurement',
              module_label: '采购管理',
              doc_type_label: '请购单',
              title: 'PR-2026-019 实验室耗材申购',
              doc_no: 'PR-2026-019',
              status: 'approving',
              status_label: '审批中',
              step_label: '部门审核',
              match_kind: 'person',
              match_kind_label: '我发起的',
              age_days: 2,
              overdue: false,
              path: '/procurement/order',
              my_roles: ['initiator'],
              is_read: true,
              fingerprint: 'fp-proc-1',
            },
          ],
        },
      ],
    },
    ...overrides,
  }
}

export function buildVoiceOption(overrides?: Partial<VoiceOptionSchema>): VoiceOptionSchema {
  return {
    voice_id: 'zf_xiaobei',
    language: 'zh',
    display_name: '小贝（中文女声）',
    gender: 'female',
    description: '标准普通话女声',
    license: 'Apache-2.0',
    version: '1.1',
    source: 'kokoro',
    ...overrides,
  }
}

export function buildProjectSummary(overrides?: Partial<ProjectSummarySchema>): ProjectSummarySchema {
  return {
    id: 'proj-ppt-1',
    name: 'GMP 年度培训课件',
    source_filename: 'gmp-2026.pptx',
    slide_count: 12,
    default_language: 'zh',
    default_voice_id: 'zf_xiaobei',
    speed: 1.0,
    status: 'ready',
    version_count: 2,
    latest_version_id: 'ver-2',
    preview_url: '/api/v1/agent/ppt-videos/versions/ver-2/video',
    latest_error: null,
    thumbnail_url: null,
    updated_at: '2026-12-21T10:00:00Z',
    ...overrides,
  }
}

export function buildProjectDetail(overrides?: Partial<ProjectDetailSchema>): ProjectDetailSchema {
  return {
    id: 'proj-ppt-1',
    name: 'GMP 年度培训课件',
    source_filename: 'gmp-2026.pptx',
    slide_count: 1,
    default_language: 'zh',
    default_voice_id: 'zf_xiaobei',
    speed: 1.0,
    status: 'draft',
    head_key: 'head-1',
    body_key: 'body-1',
    current_body_key: 'body-1',
    body_stale: false,
    coverage_min_score: 0.8,
    slides: [
      {
        slide_no: 1,
        slide_uid: 'slide-1',
        script_text: '欢迎参加 2026 年 GMP 质量培训。',
        script_source: 'manual',
        script_stale: false,
        has_page_text: true,
        language: 'zh',
        voice_id: 'zf_xiaobei',
        speed: 1.0,
        highlight_style: null,
        highlight_color: null,
        highlight_override_enabled: false,
        highlight_regions: null,
        page_text: 'GMP 质量规范',
        page_notes: null,
        image_url: null,
        thumb_url: null,
        audio_url: null,
        audio_sha256: null,
        duration_ms: 4200,
        has_audio: false,
        coverage_score: 0.95,
        coverage_missing: [],
        coverage_ok: true,
      },
    ],
    versions: [],
    latest_job: null,
    source_version: 1,
    source_download_url: '/api/v1/agent/ppt-videos/proj-ppt-1/source',
    script_guide: '',
    llm_config_id: null,
    llm_model_name: null,
    highlight_style: null,
    highlight_color: null,
    highlight_override_enabled: false,
    module_highlight_style: 'box',
    module_highlight_color: '#0E7490',
    ...overrides,
  }
}

export function buildAiConfigList(overrides?: Partial<AiConfigListSchema>): AiConfigListSchema {
  return {
    items: [],
    global_default_id: null,
    global_default_model: 'deepseek-chat',
    can_manage_global: true,
    global_guide: '',
    script_guide_max_chars: 2000,
    ...overrides,
  }
}

export function createEnvironmentHandlers(
  recorder?: RequestRecorder,
  info: Record<string, string> = { code: 'environment', name: '环保管理', description: '三废排放与环保监测台账' },
): HttpHandler[] {
  return [mockTypedGet('/api/v1/environment/', () => info, recorder)]
}

export function createMobileReagentHandlers(
  recorder?: RequestRecorder,
  nextLotNo = 'RG-20261222-001',
): HttpHandler[] {
  return [
    mockTypedGet(
      '/api/v1/quality/reagent/next-lot-no',
      () => ({
        code: 200,
        message: 'success',
        data: { incoming_lot_no: nextLotNo },
      }),
      recorder,
    ),
  ]
}

export function createPlatformHandlers(
  recorder?: RequestRecorder,
  fixtures: {
    workbench?: WorkbenchOverviewSchema
    projects?: ProjectSummarySchema[]
    projectDetail?: ProjectDetailSchema
    voices?: VoiceOptionSchema[]
    aiConfigs?: AiConfigListSchema
  } = {},
): HttpHandler[] {
  const workbench = fixtures.workbench ?? buildWorkbenchOverview()
  const projects = fixtures.projects ?? [buildProjectSummary()]
  const projectDetail = fixtures.projectDetail ?? buildProjectDetail()
  const voices = fixtures.voices ?? [buildVoiceOption()]
  const aiConfigs = fixtures.aiConfigs ?? buildAiConfigList()

  return [
    mockTypedGet(
      '/api/v1/workbench/overview',
      () => ({
        code: 200,
        message: 'success',
        data: workbench,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/agent/ppt-videos',
      () => ({
        code: 200,
        message: 'success',
        data: { items: projects },
        meta: { page: 1, page_size: 20, total: projects.length },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/agent/ppt-videos/{project_id}',
      () => ({
        code: 200,
        message: 'success',
        data: projectDetail,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/agent/voices',
      () => ({
        code: 200,
        message: 'success',
        data: { items: voices },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/agent/ai-configs',
      () => ({
        code: 200,
        message: 'success',
        data: aiConfigs,
      }),
      recorder,
    ),
  ]
}
