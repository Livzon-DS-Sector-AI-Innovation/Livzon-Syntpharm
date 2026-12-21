'use client'

import { Alert } from 'antd'
import { TRACE_LABEL, normalizeError } from '@/lib/errors'
import type { DisplayableError } from '@/lib/errors'

export interface ErrorAlertProps {
  /** 任意异常：AppError / Error / 后端信封 / 未知值，内部统一归一 */
  error: unknown
  /** 覆盖标题（如「保存失败」） */
  title?: string
  /** 覆盖说明 */
  description?: string
  className?: string
}

/**
 * 表单 / 卡片内的行内错误提示。
 *
 * 与 Toast 的分工：Toast 用于操作瞬间的反馈，本组件用于需要用户停下来处理的错误
 * （表单提交失败、审批被拒等）。两者共用同一套归一文案与编号规则。
 */
export function ErrorAlert({ error, title, description, className }: ErrorAlertProps) {
  const display: DisplayableError = normalizeError(error, {
    fallbackTitle: title,
    fallbackDescription: description,
  })
  const trace = display.traceId

  return (
    <Alert
      className={className}
      type="error"
      showIcon
      title={display.title}
      description={
        <div>
          <div>{display.detail ?? display.description}</div>
          {trace && (
            <div className="mt-1 text-[12px] opacity-70">
              {TRACE_LABEL}：{trace}
            </div>
          )}
        </div>
      }
    />
  )
}