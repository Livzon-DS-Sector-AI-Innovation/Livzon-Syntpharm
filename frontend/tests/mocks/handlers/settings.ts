import type { HttpHandler } from 'msw'
import type { components } from '@/types/generated/schema'
import { mockTypedGet, mockTypedPost, type RequestRecorder } from '../../utils/typed-msw'

export type UserManagementItemSchema = components['schemas']['UserManagementItem']
export type AuditLogItemSchema = components['schemas']['AuditLogItem']
export type AccessEventItemSchema = components['schemas']['AccessEventItem']
export type LoginLogSchema = components['schemas']['LoginLogResponse']
export type ComponentHealthSchema = components['schemas']['ComponentHealth']
export type SystemInfoDataSchema = components['schemas']['SystemInfoData']
export type LLMConfigSchema = components['schemas']['LLMConfigResponse']
export type LLMConfigCreateSchema = components['schemas']['LLMConfigCreate']
export type FeishuConfigSchema = components['schemas']['FeishuConfigResponse']
export type PermissionItemSchema = components['schemas']['PermissionResponse']

export function buildUserManagementItem(
  overrides?: Partial<UserManagementItemSchema>,
): UserManagementItemSchema {
  return {
    id: 'user-101',
    name: '陈质量',
    username: 'chen_qa',
    auth_source: 'local',
    en_name: null,
    email: 'chen_qa@example.com',
    enterprise_email: null,
    mobile: '13800138001',
    avatar_url: null,
    avatar_thumb: null,
    avatar_middle: null,
    avatar_big: null,
    employee_no: 'EMP-1001',
    department: '质量保证部',
    position: 'QA主管',
    feishu_user_id: null,
    feishu_open_id: null,
    feishu_union_id: null,
    tenant_key: null,
    must_change_password: false,
    status: 'active',
    last_login_at: '2026-12-20T09:00:00Z',
    password_updated_at: '2026-11-01T09:00:00Z',
    created_at: '2026-01-01T00:00:00Z',
    roles: ['quality:viewer'],
    role_details: [],
    is_superuser: false,
    has_profile: true,
    employment_status: 'active',
    employment_label: '在职',
    ...overrides,
  }
}

export function buildAuditLogItem(overrides?: Partial<AuditLogItemSchema>): AuditLogItemSchema {
  return {
    id: 'audit-1',
    user_id: 'user-admin',
    user_name: '系统管理员',
    username: 'admin',
    avatar_url: null,
    action: 'role.update',
    resource_type: 'role',
    resource_id: 'role-1',
    old_value: { name: '旧角色名' },
    new_value: { name: '设备运维主管' },
    extra: {},
    ip_address: '10.10.1.25',
    client_route: '/settings/permission',
    client_page_label: '系统管理 / 权限管理',
    method: 'PUT',
    path: '/api/v1/permission/roles/role-1',
    created_at: '2026-12-21T10:15:00Z',
    ...overrides,
  }
}

export function buildAccessEventItem(
  overrides?: Partial<AccessEventItemSchema>,
): AccessEventItemSchema {
  return {
    id: 'acc-1',
    event_type: 'download',
    user_id: 'user-101',
    user_name: '陈质量',
    username: 'chen_qa',
    avatar_url: null,
    client_route: '/procurement/order',
    page_label: '采购管理 / 采购订单',
    module_path: '/procurement',
    referrer_route: '/procurement',
    target: '2026年12月采购订单.xlsx',
    method: 'GET',
    api_path: '/api/v1/procurement/purchase-orders/export',
    status_code: 200,
    duration_ms: 420,
    ip_address: '10.10.1.33',
    created_at: '2026-12-21T11:00:00Z',
    ...overrides,
  }
}

export function buildLoginLog(overrides?: Partial<LoginLogSchema>): LoginLogSchema {
  return {
    id: 'login-1',
    user_id: 'user-101',
    user_name: '陈质量',
    avatar_url: null,
    login_type: 'local',
    status: 'success',
    ip_address: '10.10.2.88',
    user_agent: 'Mozilla/5.0 Chrome/131.0',
    error_message: null,
    created_at: '2026-12-21T08:30:00Z',
    ...overrides,
  }
}

export function buildLLMConfig(overrides?: Partial<LLMConfigSchema>): LLMConfigSchema {
  return {
    id: 'llm-1',
    config_name: '默认 DeepSeek 文本模型',
    config_type: 'text',
    api_base_url: 'https://api.deepseek.com/v1',
    api_key_masked: 'sk-****1234',
    available_models: ['deepseek-chat'],
    temperature: 0.2,
    timeout_seconds: 60,
    notes: '平台统一文本模型',
    updated_by: null,
    updated_by_name: '系统管理员',
    created_at: '2026-10-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    ...overrides,
  }
}

export function buildFeishuConfig(overrides?: Partial<FeishuConfigSchema>): FeishuConfigSchema {
  return {
    id: 'fs-cfg-1',
    config_name: 'Livzon 助手飞书设置',
    app_id: 'cli_a1b2c3d4e5',
    app_secret_configured: true,
    app_secret_masked: 'sec-****9999',
    card_callback_verification_token_configured: true,
    card_callback_verification_token_masked: 'tok-****1111',
    card_callback_encrypt_key_configured: false,
    card_callback_encrypt_key_masked: '',
    card_callback_url: 'https://erp.example.com/api/v1/feishu/callback',
    sync_root_department_id: '0',
    sync_member_department_id: '0',
    is_active: true,
    last_sync_status: 'success',
    last_sync_message: '已同步 320 人',
    last_synced_at: '2026-12-21T06:00:00Z',
    last_diagnostic_status: 'ok',
    last_diagnostic_message: '连通正常',
    last_diagnostic_result: null,
    last_diagnosed_at: '2026-12-21T06:05:00Z',
    ...overrides,
  }
}

export interface SettingsMockFixtures {
  users?: UserManagementItemSchema[]
  auditLogs?: AuditLogItemSchema[]
  accessEvents?: AccessEventItemSchema[]
  loginLogs?: LoginLogSchema[]
  health?: ComponentHealthSchema[]
  systemInfo?: SystemInfoDataSchema
  llmConfigs?: LLMConfigSchema[]
  platformSettings?: components['schemas']['PlatformSettingResponse'][]
  feishuConfig?: FeishuConfigSchema
  permissions?: PermissionItemSchema[]
}

/** Settings 系统管理模块可复用类型化 MSW handlers。 */
export function createSettingsHandlers(
  recorder?: RequestRecorder,
  fixtures: SettingsMockFixtures = {},
): HttpHandler[] {
  const users = fixtures.users ?? [buildUserManagementItem()]
  const auditLogs = fixtures.auditLogs ?? [buildAuditLogItem()]
  const accessEvents = fixtures.accessEvents ?? [buildAccessEventItem()]
  const loginLogs = fixtures.loginLogs ?? [buildLoginLog()]
  const health = fixtures.health ?? [
    { name: 'postgres', status: 'healthy', latency_ms: 4.2, uptime_seconds: 86400, detail: 'PG 17' },
    { name: 'redis', status: 'healthy', latency_ms: 1.1, uptime_seconds: 86400, detail: 'Redis 8' },
  ]
  const systemInfo = fixtures.systemInfo ?? {
    app_name: 'Livzon Syntpharm ERP',
    app_env: 'production',
    version: '1.8.0',
    python_version: '3.12.8',
    started_at: '2026-12-20T00:00:00Z',
    uptime_seconds: 93600,
    dependencies: [{ name: 'fastapi', version: '0.115.0' }],
  }
  const llmConfigs = fixtures.llmConfigs ?? [buildLLMConfig()]
  const platformSettings = fixtures.platformSettings ?? [
    {
      id: 'plat-1',
      module: 'identity',
      key: 'LOGIN_MAX_FAILURES',
      label: '登录连续失败锁定阈值',
      group_name: '登录与安全',
      value: '5',
      value_masked: null,
      has_value: true,
      value_type: 'int',
      value_hint: '1-20',
      description: '连续登录失败达到该次数后锁定账号',
      is_secret: false,
      updated_by: null,
      updated_by_name: null,
      manually_adjusted: false,
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
    },
  ]
  const feishuConfig = fixtures.feishuConfig ?? buildFeishuConfig()
  const permissions = fixtures.permissions ?? [
    {
      id: 'perm-1',
      code: 'platform:ops:read',
      name: '系统运维查看',
      module: 'platform',
      resource: 'ops',
      action: 'read',
      description: '查看运维面板',
      status: 'active',
      is_builtin: true,
      module_label: '平台',
      resource_label: '运维',
      action_label: '查看',
    },
  ]

  return [
    mockTypedGet(
      '/api/v1/identity/users',
      () => ({
        code: 200,
        message: 'success',
        data: {
          items: users,
          total: users.length,
          offset: 0,
          limit: 20,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/audit/logs',
      () => ({
        code: 200,
        message: 'success',
        data: {
          items: auditLogs,
          total: auditLogs.length,
          page: 1,
          page_size: 20,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/audit/access-events',
      () => ({
        code: 200,
        message: 'success',
        data: {
          items: accessEvents,
          total: accessEvents.length,
          page: 1,
          page_size: 20,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/identity/login-logs',
      () => ({
        code: 200,
        message: 'success',
        data: {
          items: loginLogs,
          total: loginLogs.length,
          page: 1,
          page_size: 20,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/system/health',
      () => ({
        code: 200,
        message: 'success',
        data: health,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/system/info',
      () => ({
        code: 200,
        message: 'success',
        data: systemInfo,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/llm/configs',
      () => ({
        code: 200,
        message: 'success',
        data: llmConfigs,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/platform-settings',
      () => ({
        code: 200,
        message: 'success',
        data: platformSettings,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/identity/feishu-config',
      () => ({
        code: 200,
        message: 'success',
        data: feishuConfig,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/permission/permissions',
      () => ({
        code: 200,
        message: 'success',
        data: permissions,
      }),
      recorder,
    ),
  ]
}

export function mockCreateLLMConfig(
  onPayload?: (payload: LLMConfigCreateSchema) => void,
  recorder?: RequestRecorder,
): HttpHandler {
  return mockTypedPost(
    '/api/v1/llm/configs',
    async ({ request }) => {
      const payload = (await request.json()) as LLMConfigCreateSchema
      onPayload?.(payload)
      return {
        code: 200,
        message: 'success',
        data: buildLLMConfig({
          id: 'llm-created',
          config_name: payload.config_name,
          config_type: payload.config_type ?? 'text',
          api_base_url: payload.api_base_url,
          available_models: payload.available_models ?? [],
          temperature: payload.temperature ?? 0.1,
          timeout_seconds: payload.timeout_seconds ?? 120,
          notes: payload.notes ?? null,
        }),
      }
    },
    recorder,
    201,
  )
}
