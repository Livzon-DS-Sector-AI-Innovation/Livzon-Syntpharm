/**
 * 兼容入口：角色类型元数据已上移到 `@/lib/permissions/roleMeta`，
 * 供 settings 与 module-settings 共用。新代码直接从 lib 引入。
 */
export {
  ROLE_TYPE_META,
  READONLY_ROLE_TYPES,
  isOwnerRoleType,
  isDelegateRoleType,
} from '@/lib/permissions/roleMeta'