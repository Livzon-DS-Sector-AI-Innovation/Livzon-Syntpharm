'use client'

import { Input } from 'antd'
import { FieldHint } from './FieldHint'

export interface OverrideReasonFieldProps {
  value: string
  onChange: (value: string) => void
  /** 本环节的正规操作人角色，如「本环节处理人」「该行审核人」「调查人」 */
  roleLabel: string
  className?: string
}

/**
 * 管理员代审原因（DESIGN.md §5.4.2 的「字段级」通道）。
 *
 * 为什么统一存在：同一字段曾在审核卡、跨部门卡、调查卡、调查表单四处各写一遍，
 * label 与 placeholder 措辞各不相同（有的写「代审原因」、有的写「代处理」），
 * 用户以为是四件不同的事。这里把 label、示例、规则一处维护。
 */
export function OverrideReasonField({ value, onChange, roleLabel, className = '' }: OverrideReasonFieldProps) {
  return (
    <div className={className || undefined}>
      <label className="mb-1 block text-[length:var(--fs-body)] font-medium text-[var(--color-ink)]">代审原因</label>
      <Input
        value={value}
        maxLength={200}
        allowClear
        placeholder={`例：${roleLabel}休假`}
        onChange={(event) => onChange(event.target.value)}
      />
      <FieldHint className="mt-1">非{roleLabel}操作时必填，会写入审核意见与审计日志</FieldHint>
    </div>
  )
}
