import type { HttpHandler } from 'msw'
import type { components } from '@/types/generated/schema'
import { mockTypedGet, type RequestRecorder } from '../../utils/typed-msw'

export type UserSchema = components['schemas']['UserResponse']
export type ModuleSettingSchema = components['schemas']['ModuleSettingItemResponse']
export type LLMCatalogItemSchema = components['schemas']['LLMCatalogItemResponse']
export type RoleDetailSchema = components['schemas']['RoleDetailResponse']
export type GrantSchema = components['schemas']['GrantResponse']
export type PermissionTreeNodeSchema = components['schemas']['PermissionTreeNode']

export function buildUser(overrides?: Partial<UserSchema>): UserSchema {
  return {
    id: 'user-energy-admin',
    name: '能源管理员',
    username: 'energy_admin',
    auth_source: 'local',
    email: 'energy@example.com',
    department: '动力车间',
    position: '能源主管',
    must_change_password: false,
    ...overrides,
  }
}

export function buildModuleSetting(overrides?: Partial<ModuleSettingSchema>): ModuleSettingSchema {
  return {
    id: 'setting-energy-1',
    module: 'energy',
    key: 'ENERGY_DAILY_SYNC_HOUR',
    label: '每日同步小时数',
    group_name: '采集与同步',
    value: '17',
    value_masked: null,
    has_value: true,
    value_type: 'int',
    value_hint: null,
    description: '每日自动同步能耗数据的小时数',
    is_secret: false,
    updated_by: null,
    updated_by_name: '系统管理员',
    manually_adjusted: false,
    model_status: null,
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-10T08:00:00Z',
    ...overrides,
  }
}

export function buildRole(overrides?: Partial<RoleDetailSchema>): RoleDetailSchema {
  return {
    id: 'role-energy-viewer',
    code: 'energy:viewer',
    name: '能源查看员',
    category: 'module',
    role_type: 'job',
    module_code: 'energy',
    description: '查看能耗报表与设备列表',
    is_builtin: false,
    is_superuser: false,
    status: 'active',
    sync_locked: false,
    permission_codes: ['energy:overview:read'],
    ...overrides,
  }
}

export function buildGrant(overrides?: Partial<GrantSchema>): GrantSchema {
  return {
    id: 'grant-energy-1',
    user_id: 'user-energy-admin',
    role_id: 'role-energy-viewer',
    scope_type: 'all',
    status: 'active',
    version: 1,
    role_code: 'energy:viewer',
    role_name: '能源查看员',
    user_name: '张工',
    username: 'zhanggong',
    department_name: '动力车间',
    position_name: '工程师',
    created_at: '2026-12-05T09:00:00Z',
    ...overrides,
  }
}

export interface SharedAuthOptions {
  user?: Partial<UserSchema>
  permissions?: string[]
  isSuperuser?: boolean
  moduleContacts?: {
    module_code: string
    module_name: string
    delegates?: components['schemas']['ModuleContactItem'][]
    owners?: components['schemas']['ModuleContactItem'][]
  }
  moduleSettings?: ModuleSettingSchema[]
  llmCatalog?: LLMCatalogItemSchema[]
  roles?: RoleDetailSchema[]
  grants?: GrantSchema[]
  permissionTree?: PermissionTreeNodeSchema[]
}

const MODULE_SETTINGS_PATHS = [
  '/api/v1/production/settings',
  '/api/v1/equipment/settings',
  '/api/v1/safety/settings',
  '/api/v1/environment/settings',
  '/api/v1/energy/settings',
  '/api/v1/warehouse/settings',
  '/api/v1/procurement/settings',
  '/api/v1/administration/settings',
  '/api/v1/hr/settings',
  '/api/v1/research/settings',
  '/api/v1/registration/settings',
  '/api/v1/quality/settings',
  '/api/v1/agent/settings',
] as const

const MODULE_CATALOG_PATHS = [
  '/api/v1/production/settings/llm-catalog',
  '/api/v1/equipment/settings/llm-catalog',
  '/api/v1/safety/settings/llm-catalog',
  '/api/v1/environment/settings/llm-catalog',
  '/api/v1/energy/settings/llm-catalog',
  '/api/v1/warehouse/settings/llm-catalog',
  '/api/v1/procurement/settings/llm-catalog',
  '/api/v1/administration/settings/llm-catalog',
  '/api/v1/hr/settings/llm-catalog',
  '/api/v1/research/settings/llm-catalog',
  '/api/v1/registration/settings/llm-catalog',
  '/api/v1/quality/settings/llm-catalog',
  '/api/v1/agent/settings/llm-catalog',
] as const

/** 跨模块身份/权限/菜单/模块配置页复用的类型化 MSW handlers。 */
export function createSharedAuthHandlers(
  recorder?: RequestRecorder,
  options: SharedAuthOptions = {},
): HttpHandler[] {
  const user = buildUser(options.user)
  const roles = options.roles ?? [buildRole()]
  const grants = options.grants ?? [buildGrant()]
  const moduleSettings = options.moduleSettings ?? [buildModuleSetting()]
  const llmCatalog = options.llmCatalog ?? []
  const tree = options.permissionTree ?? []

  return [
    mockTypedGet(
      '/api/v1/identity/me',
      () => ({
        code: 200,
        message: 'success',
        data: user,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/permission/my-permissions',
      () => ({
        code: 200,
        message: 'success',
        data: {
          permissions: options.permissions ?? ['energy:admin:read', 'energy:setting:read', 'energy:setting:update'],
          is_superuser: options.isSuperuser ?? true,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/system/menus/config',
      () => ({
        code: 200,
        message: 'success',
        data: {
          items: {},
          custom: [],
          hide_enabled: true,
          updated_at: null,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/permission/module-contacts/{module_code}',
      ({ params }) => ({
        code: 200,
        message: 'success',
        data: options.moduleContacts ?? {
          module_code: String(params.module_code ?? 'energy'),
          module_name: '能源管理',
          delegates: [],
          owners: [],
        },
      }),
      recorder,
    ),
    ...MODULE_SETTINGS_PATHS.map((path) =>
      mockTypedGet(
        path,
        () => ({
          code: 200,
          message: 'success',
          data: moduleSettings,
        }),
        recorder,
      ),
    ),
    ...MODULE_CATALOG_PATHS.map((path) =>
      mockTypedGet(
        path,
        () => ({
          code: 200,
          message: 'success',
          data: llmCatalog,
        }),
        recorder,
      ),
    ),
    mockTypedGet(
      '/api/v1/permission/roles',
      () => ({
        code: 200,
        message: 'success',
        data: roles,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/permission/grants',
      () => ({
        code: 200,
        message: 'success',
        data: grants,
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/permission/tree',
      () => ({
        code: 200,
        message: 'success',
        data: {
          tree,
          total_permissions: tree.length,
          total_modules: tree.length > 0 ? 1 : 0,
        },
      }),
      recorder,
    ),
  ]
}
