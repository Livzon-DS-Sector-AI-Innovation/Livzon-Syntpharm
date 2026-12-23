/**
 * User TypeScript types
 *
 * This is a UI/display type representing the current authenticated user profile.
 * Per AGENTS.md: "允许手写前端 UI 类型，例如表单状态、筛选条件、表格状态、下拉选项、ViewModel/display 类型"
 *
 * The backend doesn't export this via OpenAPI because it's part of the auth system,
 * not a business API resource.
 */

export interface User {
  id: string
  name: string
  username: string | null
  /** 账号状态：`/me`（UserResponse）不返回，只有用户管理列表才有；缺省时界面不显示状态 */
  status?: 'active' | 'disabled'
  auth_source: 'local' | 'feishu'
  email: string | null
  mobile: string | null
  avatar_url: string | null
  employee_no: string | null
  department: string | null
  position: string | null
  /** 是否被要求强制修改密码（管理员重置密码后为 true） */
  must_change_password?: boolean
}

// Impersonation UI status type
export interface ImpersonationStatusExtended {
  is_impersonating: boolean
  original_user?: {
    id: string
    name: string
    employee_no?: string
    department?: string
  }
  impersonated_user?: {
    id: string
    name: string
    employee_no?: string
    department?: string
  }
  target_user?: {
    id: string
    name: string
    employee_no?: string
    department?: string
  }
  expires_at?: string
  real_user?: {
    id: string
    name: string
    employee_no?: string
    department?: string
  }
}