'use client'

import type { ReactNode } from 'react'
import { Button, Drawer } from 'antd'
import type { DrawerProps } from 'antd'

export interface DetailDrawerProps extends Omit<DrawerProps, 'footer'> {
  /** 自定义底部区域；不传且提供 onSubmit 时自动渲染标准取消/保存栏 */
  footer?: ReactNode
  onSubmit?: () => void
  submitText?: string
  cancelText?: string
  submitting?: boolean
  submitDisabled?: boolean
}

/**
 * 全站统一详情与表单抽屉
 */
export function DetailDrawer({
  width = 560,
  footer,
  onSubmit,
  submitText = '保存',
  cancelText = '取消',
  submitting = false,
  submitDisabled = false,
  onClose,
  children,
  ...rest
}: DetailDrawerProps) {
  const resolvedFooter =
    footer !== undefined
      ? footer
      : onSubmit
        ? (
            <div className="flex items-center justify-end gap-2">
              <Button onClick={(e) => onClose?.(e)} disabled={submitting}>
                {cancelText}
              </Button>
              <Button
                type="primary"
                loading={submitting}
                disabled={submitDisabled}
                onClick={onSubmit}
              >
                {submitText}
              </Button>
            </div>
          )
        : undefined

  return (
    <Drawer
      size={typeof width === 'number' ? width : undefined}
      onClose={onClose}
      footer={resolvedFooter}
      destroyOnHidden
      {...rest}
    >
      {children}
    </Drawer>
  )
}
