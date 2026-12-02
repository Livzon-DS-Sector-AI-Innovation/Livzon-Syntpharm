'use client'

import { BoundaryResult } from '@/components/common/BoundaryResult'

/** 联系人最多显示的人数，超出改为「等 N 人」 */
const MAX_CONTACT_NAMES = 3

interface NoAccessResultProps {
  title?: string
  subTitle?: string
  /** 模块代表姓名（由调用方 RSC 在服务端取好）：有值时在提示里点名联系人 */
  contactNames?: string[]
}

function formatNames(names: string[]): string {
  if (names.length <= MAX_CONTACT_NAMES) return names.join('、')
  return `${names.slice(0, MAX_CONTACT_NAMES).join('、')} 等 ${names.length} 人`
}

/**
 * 无权限 / 未登录时的统一提示（**页面级**守卫用）。
 *
 * 文案由调用方决定：本组件不做「联系系统管理员」之类的无条件兜底 ——
 * 它还用于「页面不存在」「请先登录」等场景，硬兜底会污染这些提示。
 *
 * `contactNames` 是模块代表姓名：有值时追加「联系人：…」，没有时只显示 subTitle。
 * 权限码不在页面上展示（用户看不懂 `quality:admin:read`，也对申请无帮助）；
 * 排查需要的权限码请查日志或权限目录，不要写回无权限页。
 *
 * 内部统一走 `BoundaryResult`，与模块级守卫（`ModuleNoAccess`）、404 / 错误页
 * 共用同一套外观与动作按钮，避免多处各写一套。
 */
export function NoAccessResult({ title, subTitle, contactNames = [] }: NoAccessResultProps = {}) {
  // 传了「请先登录」这类文案 → 按未登录处理（会多给一个「去登录」按钮）
  const kind = title?.includes('登录') ? 'unauthorized' : 'forbidden'

  const details: string[] = []
  if (subTitle) details.push(subTitle)
  if (contactNames.length > 0) details.push(`联系人：${formatNames(contactNames)}。`)

  // 中文句子直接相接，不加空格；调用方传 contactNames 时 subTitle 需以句号收尾
  // （当前唯一调用方是模块配置页，文案固定以「。」结尾）。
  return <BoundaryResult kind={kind} title={title} subTitle={details.length > 0 ? details.join('') : undefined} />
}