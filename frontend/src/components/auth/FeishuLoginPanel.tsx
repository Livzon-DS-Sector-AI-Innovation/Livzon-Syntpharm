'use client'

import { formatError } from '@/lib/errors'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { Alert, Button, Spin, Typography } from 'antd'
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
    <div className="io-login-shell">
      {/* 左侧：丽珠蓝 × 丽珠红动态品牌画布（1024px 以下隐藏） */}
      <section className="io-login-brand-panel">
        <div className="io-login-orb-blue -left-24 -top-24" aria-hidden="true" />
        <div className="io-login-orb-red -bottom-28 -right-20" aria-hidden="true" />
        <div className="io-login-orb-accent right-12 top-16" aria-hidden="true" />

        <div className="io-login-brand-grid pointer-events-none absolute inset-0 opacity-85" aria-hidden="true" />

        <div style={{ position: 'relative', zIndex: 10 }}>
          <BrandMark asLink={false} size="hero" variant="on-dark" showCorpOnMobile />
        </div>

        <MolecularCanvas />

        <div style={{ position: 'relative', zIndex: 10 }}>
          <div style={{ maxWidth: 440, marginBottom: 20 }}>
            <div className="io-login-beam-bar" style={{ height: 3, width: 56, borderRadius: 9999, marginBottom: 14 }} aria-hidden="true" />
            <p className="io-text-display" style={{ margin: 0, fontWeight: 600, lineHeight: 1.3, letterSpacing: '-0.02em', color: 'var(--brand-on-primary)' }}>
              一体协同，精益智造
            </p>
          </div>

          <div
            className="io-text-caption"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              borderTop: '1px solid color-mix(in srgb, var(--brand-on-primary) 12%, transparent)',
              paddingTop: 16,
              color: 'color-mix(in srgb, var(--brand-on-primary) 65%, transparent)',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }} aria-hidden="true">
                <span style={{ display: 'inline-block', width: 6, height: 6, borderRadius: 9999, background: 'var(--ant-blue-4)' }} />
                <span style={{ display: 'inline-block', width: 6, height: 6, borderRadius: 9999, background: 'var(--ant-red-4)' }} />
              </span>
              <span>IntelliOne Platform</span>
            </span>
            <span>Livzon Syntpharm</span>
          </div>
        </div>
      </section>

      {/* 右侧：极简飞书统一认证区 */}
      <section className="io-login-form-panel">
        <div className="io-login-form-bg" aria-hidden="true">
          <div className="io-login-form-grid" />
          <div className="io-login-form-orb io-login-form-orb-blue" />
          <div className="io-login-form-orb io-login-form-orb-red" />
        </div>

        <div style={{ position: 'absolute', right: 20, top: 20, zIndex: 2 }}>
          <ThemeSwitcher variant="segmented" />
        </div>

        <div className="io-login-mobile-brand">
          <BrandMark asLink={false} size="hero" showCorpOnMobile />
        </div>

        <div className="io-card io-login-card" style={{ width: '100%', maxWidth: 400, overflow: 'hidden' }}>
          <div className="io-topbar-brand-ribbon" aria-hidden="true" />
          <div style={{ padding: 32 }}>
            <div style={{ marginBottom: 24 }}>
              <h1 className="io-text-page" style={{ margin: 0, fontWeight: 600, letterSpacing: '-0.01em', color: 'var(--text-primary)' }}>
                欢迎登录智合
              </h1>
              <p className="io-text-sub" style={{ margin: '6px 0 0', color: 'var(--text-secondary)' }}>
                请使用飞书企业账号完成统一认证
              </p>
            </div>

            {errorText && (
              <div style={{ marginBottom: 16 }}>
                <Alert
                  type="error"
                  showIcon
                  message={errorText}
                  description={error === 'auth_failed' && detail ? detail : undefined}
                />
              </div>
            )}

            {autoError && (
              <div style={{ marginBottom: 16 }}>
                <Alert type="warning" showIcon message={`自动登录未成功：${autoError}`} />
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
