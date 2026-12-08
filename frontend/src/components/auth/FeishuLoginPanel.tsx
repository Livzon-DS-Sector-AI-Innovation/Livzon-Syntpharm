'use client'

import { formatError } from '@/lib/errors'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { Button, Spin, Typography } from 'antd'
import { ArrowRightOutlined } from '@ant-design/icons'
import type { components } from '@/types/generated/schema'
import { loginWithFeishuCode } from '@/actions/auth'
import { requestFeishuPreauthCode } from '@/lib/feishu/h5sdk'
import { BrandMark } from '@/components/layout/BrandMark'
import { ThemeSwitcher } from '@/components/layout/ThemeSwitcher'
import MolecularCanvas from './MolecularCanvas'

const errorMessages: Record<string, string> = {
  invalid_state: '登录状态已过期，请重新登录',
  callback_failed: '登录失败，请重试',
  access_denied: '您拒绝了授权',
  auth_failed: '登录失败，请重试',
  account_deleted: '账号已被删除，请联系管理员处理',
  account_disabled: '账号已被禁用，请联系管理员',
}

/** 同一次会话只自动尝试一次：失败后不重试，避免反复弹授权 / 死循环。 */
const AUTO_TRY_FLAG = 'feishu_h5_login_tried'

function subscribeAutoTryFlag(): () => void {
  return () => {}
}

function getAutoTrySnapshot(): boolean {
  return sessionStorage.getItem(AUTO_TRY_FLAG) === '1'
}

function getAutoTryServerSnapshot(): boolean {
  return false
}

interface FeishuLoginPanelProps {
  inFeishu: boolean
  h5Config: components['schemas']['FeishuH5ConfigData']
  error?: string
  detail?: string
  forceRetry?: boolean
}

/**
 * 智合 · IntelliOne 登录页（红蓝品牌左右分栏，支持亮/暗/跟随系统模式）。
 * 完整保留飞书客户端自动免登与错误回显逻辑，不暴露账号密码登录入口。
 * <h1>欢迎登录智合</h1> 与登录相关 E2E 断言保持同步。
 */
export default function FeishuLoginPanel({
  inFeishu,
  h5Config,
  error,
  detail,
  forceRetry = false,
}: FeishuLoginPanelProps) {
  const [autoError, setAutoError] = useState<string | null>(null)
  const alreadyTried = useSyncExternalStore(
    subscribeAutoTryFlag,
    getAutoTrySnapshot,
    getAutoTryServerSnapshot,
  )

  const shouldAutoLogin =
    inFeishu && !error && h5Config.enabled && Boolean(h5Config.app_id) && (forceRetry || !alreadyTried)

  useEffect(() => {
    if (!shouldAutoLogin) return

    sessionStorage.setItem(AUTO_TRY_FLAG, '1')

    let cancelled = false

    const run = async () => {
      try {
        const code = await requestFeishuPreauthCode(h5Config.app_id)
        const result = await loginWithFeishuCode(code)
        if (result?.error) throw new Error(result.error)
        if (!result?.redirectTo) throw new Error('登录成功但未返回跳转地址')
        window.location.replace(result.redirectTo)
        return
      } catch (err) {
        if (cancelled) return
        console.warn('[feishu-h5] auto login failed', formatError(err, '自动登录失败'))
        setAutoError(formatError(err, '自动登录失败'))
      }
    }

    void run()

    return () => {
      cancelled = true
    }
  }, [shouldAutoLogin, h5Config.app_id])

  if (shouldAutoLogin && !autoError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-canvas)]">
        <div className="io-card flex flex-col items-center gap-3 px-10 py-8">
          <Spin size="large" />
          <Typography.Text type="secondary">飞书登录中…</Typography.Text>
        </div>
      </div>
    )
  }

  const errorText = error ? errorMessages[error] || '登录出错，请重试' : null

  return (
    <div className="grid min-h-screen grid-cols-1 bg-[var(--bg-canvas)] lg:grid-cols-[1.55fr_1fr] xl:grid-cols-[1.68fr_1fr]">
      {/* 左侧：丽珠蓝 × 丽珠红动态品牌画布（加宽比例，居中完整展示分子晶格动态图） */}
      <section className="io-login-brand-panel hidden flex-col justify-between px-12 py-11 lg:flex">
        {/* 红蓝双色动态呼吸光晕 */}
        <div className="io-login-orb-blue -left-24 -top-24" aria-hidden="true" />
        <div className="io-login-orb-red -bottom-28 -right-20" aria-hidden="true" />
        <div className="io-login-orb-accent right-12 top-16" aria-hidden="true" />

        {/* 柔和径向淡出网格 */}
        <div className="io-login-brand-grid pointer-events-none absolute inset-0 opacity-85" aria-hidden="true" />

        <div className="relative z-10">
          <BrandMark asLink={false} size="hero" variant="on-dark" showCorpOnMobile />
        </div>

        {/* 中央独立动效展示区：真实药物分子化学式动态画布，四周留白无裁切、不与文字重叠 */}
        <MolecularCanvas />

        <div className="relative z-10 space-y-5">
          <div className="max-w-[440px]">
            <div className="io-login-beam-bar mb-3.5 h-[3px] w-14 rounded-full" aria-hidden="true" />
            <p className="m-0 text-[26px] font-semibold leading-[1.3] tracking-tight text-white">
              一体协同，精益智造
            </p>
          </div>

          <div className="flex items-center justify-between border-t border-white/12 pt-4 text-[12px] text-white/65 mono-code">
            <span className="inline-flex items-center gap-2">
              <span className="inline-flex items-center gap-1" aria-hidden="true">
                <span className="h-1.5 w-1.5 rounded-full bg-[#5EB0F8]" />
                <span className="h-1.5 w-1.5 rounded-full bg-[#FF5A68]" />
              </span>
              <span>IntelliOne Platform</span>
            </span>
            <span>Livzon Syntpharm</span>
          </div>
        </div>
      </section>

      {/* 右侧：极简飞书统一认证区 */}
      <section className="relative flex flex-col items-center justify-center px-5 py-10 md:px-10">
        <div className="absolute right-5 top-5">
          <ThemeSwitcher variant="segmented" />
        </div>

        <div className="mb-7 lg:hidden">
          <BrandMark asLink={false} size="hero" showCorpOnMobile />
        </div>

        <div className="io-card w-full max-w-[400px] overflow-hidden">
          <div className="io-topbar-brand-ribbon" aria-hidden="true" />
          <div className="p-7 md:p-9">
            <div className="mb-6">
              <h1 className="m-0 text-[22px] font-semibold tracking-tight text-[var(--text-primary)]">
                欢迎登录智合
              </h1>
              <p className="mt-1.5 mb-0 text-[13px] text-[var(--text-secondary)]">
                请使用飞书企业账号完成统一认证
              </p>
            </div>

            {errorText && (
              <div className="mb-4 rounded-[var(--radius-ctrl)] border border-[var(--sem-error-bd)] bg-[var(--sem-error-bg)] px-3.5 py-2.5 text-[13px] text-[var(--sem-error)]">
                <div className="font-medium">{errorText}</div>
                {error === 'auth_failed' && detail && (
                  <div className="mt-1 text-[12px] opacity-85">{detail}</div>
                )}
              </div>
            )}

            {autoError && (
              <div className="mb-4 rounded-[var(--radius-ctrl)] border border-[var(--sem-warning-bd)] bg-[var(--sem-warning-bg)] px-3.5 py-2.5 text-[13px] text-[var(--sem-warning)]">
                自动登录未成功：{autoError}
              </div>
            )}

            <Button
              type="primary"
              size="large"
              block
              href="/api/v1/identity/auth/login"
              icon={<ArrowRightOutlined />}
              iconPlacement="end"
              style={{ height: 44 }}
            >
              飞书登录
            </Button>
          </div>
        </div>
      </section>
    </div>
  )
}
