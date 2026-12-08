'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Alert, Button, Form, Input } from 'antd'
import { changeMyPassword } from '@/actions/users'
import { BrandMark } from '@/components/layout/BrandMark'
import { ThemeSwitcher } from '@/components/layout/ThemeSwitcher'

interface ChangePasswordClientProps {
  userName: string
  forced?: boolean
}

/**
 * 修改当前登录用户的密码（双模式适配）。
 */
export function ChangePasswordClient({ userName, forced = false }: ChangePasswordClientProps) {
  const { message } = useAppError()
  const router = useRouter()
  const [form] = Form.useForm()
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async () => {
    const values = await form.validateFields().catch(() => null)
    if (!values) return

    setSubmitting(true)
    try {
      const result = await changeMyPassword({
        old_password: values.old_password,
        new_password: values.new_password,
      })
      if (!result.ok) {
        message.error(formatError(result))
        return
      }
      message.success('密码已修改')
      router.replace('/')
      router.refresh()
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-[var(--bg-canvas)] p-4">
      <div className="absolute right-5 top-5">
        <ThemeSwitcher variant="segmented" />
      </div>

      <div className="mb-6">
        <BrandMark asLink={!forced} size="nav" showCorpOnMobile />
      </div>

      <div className="io-card w-full max-w-[420px] p-7">
        <div className="mb-5">
          <h1 className="m-0 text-[20px] font-semibold tracking-tight text-[var(--text-primary)]">
            {forced ? '请先修改密码' : '修改密码'}
          </h1>
          <p className="mt-1 mb-0 text-[13px] text-[var(--text-secondary)]">{userName}</p>
        </div>

        {forced && (
          <Alert
            type="warning"
            showIcon
            className="mb-4"
            title="当前密码需重置后方可使用"
          />
        )}

        <Form form={form} layout="vertical" onFinish={handleSubmit}>
          <Form.Item
            name="old_password"
            label="当前密码"
            rules={[{ required: true, message: '请输入当前密码' }]}
          >
            <Input.Password autoComplete="current-password" placeholder="请输入当前密码" />
          </Form.Item>

          <Form.Item
            name="new_password"
            label="新密码"
            rules={[
              { required: true, message: '请输入新密码' },
              { min: 8, message: '新密码至少 8 位' },
              { pattern: /(?=.*[A-Za-z])(?=.*\d)/, message: '新密码需同时包含字母和数字' },
            ]}
          >
            <Input.Password autoComplete="new-password" placeholder="至少 8 位，含字母和数字" />
          </Form.Item>

          <Form.Item
            name="confirm_password"
            label="确认新密码"
            dependencies={['new_password']}
            rules={[
              { required: true, message: '请再次输入新密码' },
              ({ getFieldValue }) => ({
                validator(_, value) {
                  if (!value || getFieldValue('new_password') === value) {
                    return Promise.resolve()
                  }
                  return Promise.reject(new Error('两次输入的密码不一致'))
                },
              }),
            ]}
          >
            <Input.Password autoComplete="new-password" placeholder="再次输入新密码" />
          </Form.Item>

          <Button type="primary" htmlType="submit" block size="large" loading={submitting}>
            确认修改
          </Button>
        </Form>
      </div>
    </div>
  )
}
