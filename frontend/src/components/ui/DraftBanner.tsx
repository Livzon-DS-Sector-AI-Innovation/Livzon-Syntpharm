'use client'

import type { ReactNode } from 'react'
import { Button } from 'antd'

export interface DraftBannerProps {
  /** 提示文案：一句话说明状态，时间等元信息由调用方拼在句末 */
  message: ReactNode
  /** 右侧动作文案，如「继续填写」「清除草稿」；不传则不渲染按钮 */
  actionText?: string
  onAction?: () => void
  className?: string
}

/**
 * 草稿 / 未提交状态条（DESIGN.md §5.4.2 的「状态级」通道）。
 *
 * 为什么统一存在：草稿提示曾在调查卡片与跨部门卡片各手绘一次，
 * 两处底色、边线、字号都不一致，且都硬编码 `#eff4ff` / `#c7d7fb` / `#2f4b8f`。
 * 这里固定走 info 语义 token，语义依据见 DESIGN.md §3.4（草稿 = info）。
 */
export function DraftBanner({ message, actionText, onAction, className = '' }: DraftBannerProps) {
  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--sem-info-bd)] bg-[var(--sem-info-bg)] px-3 py-2${
        className ? ` ${className}` : ''
      }`}
    >
      <span className="text-[length:var(--fs-body)] leading-5 text-[var(--sem-info)]">{message}</span>
      {actionText && onAction && (
        <Button
          type="link"
          size="small"
          className="!h-auto !p-0 !text-[length:var(--fs-body)]"
          onClick={onAction}
        >
          {actionText}
        </Button>
      )}
    </div>
  )
}
