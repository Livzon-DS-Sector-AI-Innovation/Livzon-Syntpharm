'use client'

import { useActionState } from "react"
import Link from "next/link"
import { Button, Input } from "antd"
import { LockOutlined, UserOutlined } from "@ant-design/icons"
import { loginWithPassword } from "@/actions/auth"
import { BrandMark } from "@/components/layout/BrandMark"
import { ThemeSwitcher } from "@/components/layout/ThemeSwitcher"
import type { LoginActionState } from "@/types/auth"

const INITIAL_STATE: LoginActionState = {}

/**
 * 账号密码登录页（独立入口）。
 */
export default function PasswordLoginPage() {
  const [state, formAction, pending] = useActionState(loginWithPassword, INITIAL_STATE)

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-[var(--bg-canvas)] px-4 py-10">
      <div className="absolute right-5 top-5">
        <ThemeSwitcher variant="segmented" />
      </div>

      <div className="mb-7">
        <BrandMark asLink={false} size="hero" showCorpOnMobile />
      </div>

      <div className="io-card w-full max-w-[396px] p-7 md:p-8">
        <div className="mb-6">
          <h1 className="m-0 text-[20px] font-semibold tracking-tight text-[var(--text-primary)]">
            账号密码登录
          </h1>
        </div>

        <form action={formAction}>
          <div className="space-y-3.5">
            <Input
              name="username"
              size="large"
              placeholder="账号 / 邮箱 / 手机号 / 工号"
              prefix={<UserOutlined className="text-[var(--text-tertiary)]" />}
              autoComplete="username"
              required
            />
            <Input.Password
              name="password"
              size="large"
              placeholder="密码"
              prefix={<LockOutlined className="text-[var(--text-tertiary)]" />}
              autoComplete="current-password"
              required
            />
            {state.error && (
              <div className="rounded-[var(--radius-ctrl)] border border-[var(--sem-error-bd)] bg-[var(--sem-error-bg)] px-3 py-2 text-[13px] text-[var(--sem-error)]">
                {state.error}
              </div>
            )}
            <Button
              type="primary"
              size="large"
              block
              htmlType="submit"
              loading={pending}
              style={{ height: 42 }}
            >
              登录
            </Button>
          </div>
        </form>

        <div className="mt-5 border-t border-[var(--border-subtle)] pt-4 text-center">
          <Link
            href="/login"
            className="text-[13px] font-medium text-[var(--brand-primary)] hover:underline"
          >
            返回飞书登录
          </Link>
        </div>
      </div>
    </div>
  )
}
