'use client'

import { useActionState } from "react"
import Link from "next/link"
import { Alert, Button, Card, Flex, Input, Typography } from "antd"
import { LockOutlined, UserOutlined } from "@ant-design/icons"
import { loginWithPassword } from "@/actions/auth"
import { BrandMark } from "@/components/layout/BrandMark"
import { ThemeSwitcher } from "@/components/layout/ThemeSwitcher"
import type { LoginActionState } from "@/types/auth"

const INITIAL_STATE: LoginActionState = {}

/**
 * 账号密码登录页（独立入口，Ant Design 原生卡片 + 表单控件）。
 */
export default function PasswordLoginPage() {
  const [state, formAction, pending] = useActionState(loginWithPassword, INITIAL_STATE)

  return (
    <Flex
      align="center"
      justify="center"
      style={{ minHeight: '100vh', padding: 24, position: 'relative' }}
    >
      <div style={{ position: 'absolute', right: 20, top: 20 }}>
        <ThemeSwitcher variant="segmented" />
      </div>

      <Card style={{ width: '100%', maxWidth: 396 }} styles={{ body: { padding: 32 } }}>
        <Flex vertical gap={16}>
          <Flex justify="center">
            <BrandMark asLink={false} size="hero" showCorpOnMobile />
          </Flex>

          <Typography.Title level={1} style={{ margin: 0, textAlign: 'center' }}>
            账号密码登录
          </Typography.Title>

          <form action={formAction}>
            <Flex vertical gap={14}>
              <Input
                name="username"
                size="large"
                placeholder="账号 / 邮箱 / 手机号 / 工号"
                prefix={<UserOutlined />}
                autoComplete="username"
                required
              />
              <Input.Password
                name="password"
                size="large"
                placeholder="密码"
                prefix={<LockOutlined />}
                autoComplete="current-password"
                required
              />
              {state.error && <Alert type="error" showIcon message={state.error} />}
              <Button type="primary" size="large" block htmlType="submit" loading={pending}>
                登录
              </Button>
            </Flex>
          </form>

          <Typography.Text type="secondary" style={{ textAlign: 'center' }}>
            <Link href="/login">返回飞书登录</Link>
          </Typography.Text>
        </Flex>
      </Card>
    </Flex>
  )
}