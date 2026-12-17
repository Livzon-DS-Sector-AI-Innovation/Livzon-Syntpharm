/**
 * settings 模块业务状态字典（唯一来源）。
 *
 * 规范：`frontend/DESIGN.md` §9.2（字典一处定义 + `StatusBadge` 唯一渲染）、§3.4（tone 判定顺序）。
 * 约定：
 * - label 只表达业务含义，不携带颜色；
 * - 同一状态在本模块各页文案一致（启用/禁用、正常/异常）；
 * - 分类标签（角色类型、HTTP 方法、自定义/内置）不属于状态，仍用 antd Tag。
 */

import { defineStatusMap } from '@/lib/design'

/** 账号状态（用户管理、授权管理、运维开关共用） */
export const ACCOUNT_STATUS = defineStatusMap({
  active: { label: '启用', tone: 'success' },
  // 与 lib/design/status.ts 的 COMMON_STATUS 保持一致：同一状态全站只用一个词
  disabled: { label: '停用', tone: 'neutral' },
})

/** 登录结果 */
export const LOGIN_STATUS = defineStatusMap({
  success: { label: '成功', tone: 'success' },
  failed: { label: '失败', tone: 'error' },
})

/** 菜单显隐 */
export const MENU_VISIBILITY = defineStatusMap({
  visible: { label: '显示', tone: 'success' },
  hidden: { label: '隐藏', tone: 'neutral' },
})

/** 权限码生命周期 */
export const PERMISSION_STATUS = defineStatusMap({
  active: { label: '启用', tone: 'success' },
  retired: { label: '已退役', tone: 'neutral' },
})

/** 组件健康 */
export const HEALTH_STATUS = defineStatusMap({
  ok: { label: '正常', tone: 'success' },
  disabled: { label: '未启用', tone: 'neutral' },
  error: { label: '异常', tone: 'error' },
})

/** 飞书诊断结果 */
export const DIAGNOSTIC_STATUS = defineStatusMap({
  ok: { label: '正常', tone: 'success' },
  warning: { label: '警告', tone: 'warning' },
  error: { label: '异常', tone: 'error' },
})

/** 服务日志级别 */
export const LOG_LEVEL = defineStatusMap({
  DEBUG: { label: 'DEBUG', tone: 'neutral' },
  INFO: { label: 'INFO', tone: 'info' },
  WARNING: { label: 'WARNING', tone: 'warning' },
  ERROR: { label: 'ERROR', tone: 'error' },
  CRITICAL: { label: 'CRITICAL', tone: 'error' },
})
