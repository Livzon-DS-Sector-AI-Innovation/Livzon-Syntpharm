/**
 * module-settings 模块业务状态字典（唯一来源）。
 *
 * 规范：`frontend/DESIGN.md` §9.2（字典一处定义 + `StatusBadge` 唯一渲染）、§3.4（tone 判定顺序）。
 */
import { defineStatusMap } from '@/lib/design'

/** 导入计划中每行的处理结果 */
export const IMPORT_ACTION = defineStatusMap({
  update: { label: '将修改', tone: 'warning' },
  same: { label: '无需修改', tone: 'success' },
  skip: { label: '跳过', tone: 'neutral' },
  invalid: { label: '格式问题', tone: 'error' },
})