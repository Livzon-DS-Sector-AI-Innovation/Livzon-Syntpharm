'use client'

import type { ReactNode } from 'react'

export interface FieldHintProps {
  children: ReactNode
  className?: string
}

/**
 * 字段级说明：全站唯一入口（DESIGN.md §5.4.2）。
 *
 * 约束（§5.4.1 / §5.4.6）：14px + `--text-secondary`，单句 ≤40 字，禁止换行成段。
 * 用于替代各页面手写的 `text-[var(--color-slate)]` 灰字段落与自由写法的 `Form.Item extra`。
 * 标签已自解释的字段（L0）不得使用本组件补充说明。
 */
export function FieldHint({ children, className = '' }: FieldHintProps) {
  return (
    <p
      className={`m-0 text-[length:var(--fs-body)] leading-5 text-[var(--text-secondary)]${
        className ? ` ${className}` : ''
      }`}
    >
      {children}
    </p>
  )
}
