/**
 * 兼容出口：状态字典已迁移到 `lib/design/status.ts`（Design System 单一来源）。
 *
 * 保留本文件是为了不改动 `@/lib/status` 的既有引用（当前只有 `components/ui/StatusBadge`）。
 * 新代码请直接从 `@/lib/design` 导入。
 */
export {
  COMMON_STATUS,
  defineStatusMap,
  resolveStatusMeta,
  type StatusMap,
  type StatusMeta,
  type StatusTone,
} from '@/lib/design/status'