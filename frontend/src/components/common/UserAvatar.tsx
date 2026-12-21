'use client'

import type { CSSProperties, ReactNode } from 'react'
import { Avatar } from 'antd'
import type { AvatarProps } from 'antd'
import { UserOutlined } from '@ant-design/icons'

/**
 * 统一的用户头像 / 「头像 + 姓名」展示。
 *
 * 数据来源是 identity.users 的飞书头像（avatar_thumb → avatar_url 依次回退），
 * 加载失败或没有头像时用「姓名首字 + 确定性色块」兜底：
 * - antd `Avatar` 在 `src` 报错时会自动切到 `children`，所以色块始终挂在 style 上，
 *   图片盖住底色、加载失败则露出首字，不需要额外的 error state；
 * - 底色由姓名 hash 决定（纯函数），同一姓名永远同色，SSR/CSR 渲染一致。
 */

/** 姓名色板槽位数（与 lib/design/avatar.css 的 `--avatar-bg-1..6` 一一对应）。 */
const AVATAR_SLOTS = 6

/** 按姓名算色板槽位（纯函数，禁止随机，避免 hydration 不一致）。 */
function avatarSlotOf(name?: string | null): number {
  const text = (name ?? '').trim()
  if (!text) return 0
  let hash = 0
  for (let i = 0; i < text.length; i++) {
    hash = text.charCodeAt(i) + ((hash << 5) - hash)
  }
  return Math.abs(hash) % AVATAR_SLOTS
}

/** 按姓名算兜底底色（返回语义 CSS 变量，随亮/暗模式联动）。 */
export function avatarColorOf(name?: string | null): string {
  return `var(--avatar-bg-${avatarSlotOf(name) + 1})`
}

/** 与底色配套的前景色（暗色模式下为浅色字）。 */
export function avatarForegroundOf(name?: string | null): string {
  return `var(--avatar-fg-${avatarSlotOf(name) + 1})`
}

/**
 * 姓名首字：中文取前 N 字，英文多词取首尾单词首字母；空姓名返回空串（由图标兜底）。
 *
 * `maxChars` 默认 2。小尺寸圆（<22px）必须传 1：字号下限 10px 时两个中文字
 * 宽 20px 已超过圆直径，会逐字换行、显示成竖排（偏差流程右栏 18px 实测）。
 */
export function initialsOf(name?: string | null, maxChars = 2): string {
  const text = (name ?? '').trim()
  if (!text) return ''
  const limit = Math.max(1, maxChars)
  if (/[\u4e00-\u9fa5]/.test(text)) return text.slice(0, limit)
  const parts = text.split(/\s+/)
  if (parts.length >= 2) {
    return (parts[0][0] + parts[parts.length - 1][0]).slice(0, limit).toUpperCase()
  }
  return text.slice(0, limit).toUpperCase()
}

export interface UserAvatarProps {
  /** 用户姓名，用于首字兜底与配色 */
  name?: string | null
  /** 头像地址：优先 avatar_thumb，其次 avatar_url；为空时直接走首字兜底 */
  src?: string | null
  size?: AvatarProps['size']
  className?: string
  /** 追加样式（边框、阴影等），会与内部样式合并 */
  style?: CSSProperties
}

export function UserAvatar({ name, src, size = 28, className, style }: UserAvatarProps) {
  const numericSize = typeof size === 'number' ? size : undefined
  // 直径 <22 时只放 1 个字：字号下限 10px，两个中文字宽 20px 会撑破圆、逐字换行
  const maxChars = numericSize !== undefined && numericSize < 22 ? 1 : 2
  const initials = initialsOf(name, maxChars)

  // 无头像时自绘首字圆圈：antd Avatar 的首字要等组件挂载后才把 opacity 从 0 改成 1，
  // 首屏会只显示纯色圆点（偏差台账实测约 5s）。自绘版本首帧即完整，视觉与 antd 兜底一致。
  // 非数值 size（small/default/large 或响应式对象）仍交给 antd，避免尺寸语义丢失。
  if (!src && numericSize) {
    return (
      <span
        className={className}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: numericSize,
          height: numericSize,
          borderRadius: '50%',
          backgroundColor: avatarColorOf(name),
          color: avatarForegroundOf(name),
          fontSize: Math.max(10, Math.round(numericSize * 0.4)),
          fontWeight: 600,
          lineHeight: 1,
          whiteSpace: 'nowrap',
          flexShrink: 0,
          verticalAlign: 'middle',
          ...style,
        }}
      >
        {initials || <UserOutlined />}
      </span>
    )
  }

  return (
    <Avatar
      size={size}
      src={src || undefined}
      className={className}
      style={{
        backgroundColor: avatarColorOf(name),
        color: avatarForegroundOf(name),
        flexShrink: 0,
        fontWeight: 600,
        fontSize: numericSize ? Math.max(10, Math.round(numericSize * 0.4)) : undefined,
        ...style,
      }}
      icon={initials ? undefined : <UserOutlined />}
    >
      {initials || undefined}
    </Avatar>
  )
}

export interface UserLabelProps extends Omit<UserAvatarProps, 'size' | 'style'> {
  /** 头像右侧主文本（姓名）；为空时回退到 fallback */
  name?: string | null
  /** 姓名为空时的占位文案，默认「—」 */
  fallback?: ReactNode
  /** 可选次级文案（账号 / 部门），灰色小字换行显示 */
  secondary?: ReactNode
  /** 头像尺寸，默认 28 */
  avatarSize?: AvatarProps['size']
  /** 追加样式，例如去除默认换行 */
  style?: CSSProperties
}

/**
 * 头像 + 姓名（+ 可选次级文案）。表格列、列表项、下拉选项统一用它，
 * 保证全站「姓名左侧有头像」的视觉一致。
 */
export function UserLabel({
  name,
  src,
  fallback = '—',
  secondary,
  avatarSize = 28,
  className,
  style,
}: UserLabelProps) {
  const text = name?.trim() ? name : null

  return (
    <span className={['inline-flex min-w-0 items-center gap-2', className].filter(Boolean).join(' ')} style={style}>
      <UserAvatar name={text} src={src} size={avatarSize} />
      <span className="min-w-0 leading-tight">
        <span className="block truncate text-sm font-medium text-[var(--color-text-primary)]">{text ?? fallback}</span>
        {secondary ? (
          <span className="block truncate text-xs text-[var(--color-text-secondary)]">{secondary}</span>
        ) : null}
      </span>
    </span>
  )
}