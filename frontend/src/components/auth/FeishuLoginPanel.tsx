'use client'

import { formatError } from '@/lib/errors'
import Image from 'next/image'
import type { CSSProperties } from 'react'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { Alert, Spin } from 'antd'
import { ArrowRightOutlined, SafetyCertificateOutlined } from '@ant-design/icons'
import type { components } from '@/types/generated/schema'
import { loginWithFeishuCode } from '@/actions/auth'
import { requestFeishuPreauthCode } from '@/lib/feishu/h5sdk'
import { LOGIN_BRAND } from '@/lib/design/colors'
import { IntelliOneLogoMark } from '@/components/layout/BrandMark'

/**
 * 登录页专属色以 CSS 变量下发给 `.io-login-*`，globals.css 内不写任何色值，
 * 保证唯一来源是 `lib/design/colors.ts` 的 `LOGIN_BRAND`（DESIGN.md §0.2）。
 */
const LOGIN_COLOR_VARS = {
  '--login-vermilion': LOGIN_BRAND.vermilion,
} as CSSProperties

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

const CORP_NAME = '珠海保税区丽珠合成制药有限公司'

function subscribeAutoTryFlag(): () => void {
  return () => {}
}

function getAutoTrySnapshot(): boolean {
  return sessionStorage.getItem(AUTO_TRY_FLAG) === '1'
}

function getAutoTryServerSnapshot(): boolean {
  return false
}

/**
 * 左侧品牌画布：官方园区配图（立面 logo 为官方样式）+ 白色柔和遮罩。
 * 图片来源：需求文档《UI 重设计》2.3 指定的 login-facade-official-logo.png，不改色。
 */
function LoginHero() {
  return (
    <section className="io-login-hero">
      <Image
        src="/brand/login-facade-official-logo.png"
        alt=""
        width={1100}
        height={1430}
        className="io-login-hero-media"
        priority
        unoptimized
      />
      <div className="io-login-hero-veil" aria-hidden="true" />

      <div className="io-login-hero-inner">
        <div className="io-login-brands">
          <Image
            src="/brand/livzon-logo-official-crop.png"
            alt="丽珠医药 LIVZON"
            width={190}
            height={90}
            className="io-login-logo"
            priority
          />
          <span className="io-login-brand-divider" aria-hidden="true" />
          <span className="io-login-brand-product">
            <IntelliOneLogoMark size={38} />
            <span className="io-login-brand-product-text">
              <span className="io-login-brand-product-cn">智合</span>
              <span className="io-login-brand-product-en">IntelliOne</span>
            </span>
          </span>
        </div>
        <p className="io-login-brand-name">{CORP_NAME}</p>
      </div>

      <div className="io-login-hero-inner">
        <div className="io-login-vermilion-rule" aria-hidden="true" />
        <p className="io-login-slogan">创新制药 · 服务生命</p>
        <p className="io-login-slogan">让好药更可及 · 让健康更美好</p>
      </div>
    </section>
  )
}

interface FeishuLoginPanelProps {
  inFeishu: boolean
  h5Config: components['schemas']['FeishuH5ConfigData']
  error?: string
  detail?: string
  forceRetry?: boolean
}

/**
 * 登录页：左侧丽珠园区品牌画布 + 右侧企业身份认证白卡。
 * 完整保留飞书客户端自动免登与错误回显逻辑，不暴露账号密码登录入口。
 * <h1>欢迎回来</h1> 与 e2e/auth/unauthenticated.spec.ts 的断言保持同步。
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
      <div className="io-login-shell" style={LOGIN_COLOR_VARS}>
        <LoginHero />
        <section className="io-login-form-panel">
          <div className="io-login-card">
            <span className="io-login-badge">
              <SafetyCertificateOutlined /> 企业身份认证
            </span>
            <h1 className="io-login-title">正在进入平台</h1>
            <p className="io-login-subtitle">飞书授权校验中，请稍候…</p>
            <div className="io-login-loading">
              <Spin size="large" />
            </div>
          </div>
        </section>
      </div>
    )
  }

  const errorText = error ? errorMessages[error] || '登录出错，请重试' : null

  return (
    <div className="io-login-shell" style={LOGIN_COLOR_VARS}>
      <LoginHero />

      <section className="io-login-form-panel">
        <div className="io-login-mobile-brand">
          <div className="io-login-brands">
            <Image
              src="/brand/livzon-logo-official-crop.png"
              alt="丽珠医药 LIVZON"
              width={190}
              height={90}
              className="io-login-logo"
              priority
            />
            <span className="io-login-brand-divider" aria-hidden="true" />
            <span className="io-login-brand-product">
              <IntelliOneLogoMark size={30} />
              <span className="io-login-brand-product-text">
                <span className="io-login-brand-product-cn">智合</span>
                <span className="io-login-brand-product-en">IntelliOne</span>
              </span>
            </span>
          </div>
          <p className="io-login-brand-name">{CORP_NAME}</p>
        </div>

        <div className="io-login-card">
          <span className="io-login-badge">
            <SafetyCertificateOutlined /> 企业身份认证
          </span>
          <h1 className="io-login-title">欢迎回来</h1>
          <p className="io-login-subtitle">请使用丽珠飞书企业账号登录智合平台</p>

          {errorText && (
            <div style={{ marginTop: 16 }}>
              <Alert
                type="error"
                showIcon
                message={errorText}
                description={error === 'auth_failed' && detail ? detail : undefined}
              />
            </div>
          )}

          {autoError && (
            <div style={{ marginTop: 16 }}>
              <Alert type="warning" showIcon message={`自动登录未成功：${autoError}`} />
            </div>
          )}

          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- 后端 OAuth 重定向端点，不是页面路由，必须整页跳转 */}
          <a className="io-login-cta" href="/api/v1/identity/auth/login">
            <Image
              className="io-login-cta-icon"
              src="/brand/feishu-app-icon.png"
              alt=""
              width={22}
              height={22}
              unoptimized
            />
            <span className="io-login-cta-label">飞书企业号一键登录</span>
            <ArrowRightOutlined />
          </a>

          <ol className="io-login-steps">
            <li className="io-login-step io-login-step--active">
              <span className="io-login-step-dot">1</span>
              <span className="io-login-step-label">飞书授权</span>
            </li>
            <li className="io-login-step">
              <span className="io-login-step-dot">2</span>
              <span className="io-login-step-label">验证身份</span>
            </li>
            <li className="io-login-step">
              <span className="io-login-step-dot">3</span>
              <span className="io-login-step-label">进入平台</span>
            </li>
          </ol>
        </div>
      </section>
    </div>
  )
}