import type { components } from '@/types/generated/schema'

export type CreateRoleInput = components['schemas']['app__modules__equipment__schemas__personnel__RoleCreate']
export type UpdateRoleInput = components['schemas']['app__modules__equipment__schemas__personnel__RoleUpdate']
export type AddPersonnelInput = components['schemas']['PersonnelAddRequest']
export type AssignRolesInput = components['schemas']['PersonnelRoleAssign']
export type AssignCategoriesInput = components['schemas']['PersonnelCategoryAssign']
export type CategoryAssignItem = components['schemas']['PersonnelCategoryItem']

export type EquipmentRole = components['schemas']['RoleResponse']
export type PersonnelRoleInfo = components['schemas']['PersonnelRoleInfo']
export type PersonnelCategoryInfo = components['schemas']['PersonnelCategoryInfo']
export type Personnel = components['schemas']['PersonnelResponse'] & {
  username?: string | null
}

export interface EquipmentPersonnelListResponse {
  items: Personnel[]
  total: number
  page: number
  page_size: number
}
export type Candidate = components['schemas']['app__modules__equipment__schemas__personnel__CandidateResponse']
