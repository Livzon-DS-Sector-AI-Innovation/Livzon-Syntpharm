import { test, expect } from '@playwright/test'

import { FRONTEND_ORIGIN } from '../../playwright.config'

const LOGIN_URL = /\/login(?:\?.*)?$/

/**
 * 登录页 h1 文案：与 `components/auth/FeishuLoginPanel.tsx` 的
 * `<h1>欢迎回来智合平台</h1>` 保持同步（改版前为「工厂管理平台」）。
 */
const LOGIN_HEADING = '欢迎回来智合平台'

/** 写 cookie 需要的域：取自被测前端源，避免在用例里硬编码主机名 */
const COOKIE_DOMAIN = new URL(FRONTEND_ORIGIN).hostname

test('missing token redirects to /login?error=callback_failed', async ({ page, request }) => {
  const res = await request.get('/auth/callback', { maxRedirects: 0 })
  expect(res.status()).toBe(307)
  expect(res.headers()['location']).toContain('/login?error=callback_failed')

  await page.goto('/login?error=callback_failed')
  await expect(page).toHaveURL(LOGIN_URL)
  await expect(page.getByRole('heading', { name: LOGIN_HEADING })).toBeVisible()
})

test('empty token redirects to /login?error=callback_failed', async ({ page, request }) => {
  const res = await request.get('/auth/callback', { maxRedirects: 0, params: { token: '' } })
  expect(res.status()).toBe(307)
  expect(res.headers()['location']).toContain('/login?error=callback_failed')

  await page.goto('/login?error=callback_failed')
  await expect(page).toHaveURL(LOGIN_URL)
  await expect(page.getByRole('heading', { name: LOGIN_HEADING })).toBeVisible()
})

test('garbage token set as cookie → dashboard rejects → redirects to /login', async ({ page }) => {
  await page.context().addCookies([
    { name: 'auth_token', value: 'not-a-valid-jwt', path: '/', domain: COOKIE_DOMAIN },
  ])
  await page.goto('/production')
  await expect(page).toHaveURL(LOGIN_URL)
})

test('tampered JWT set as cookie → dashboard rejects → redirects to /login', async ({ page }) => {
  await page.context().addCookies([
    { name: 'auth_token', value: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJmYWtlIiwibmFtZSI6IkphbmUgRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.tampered_signature_here', path: '/', domain: COOKIE_DOMAIN },
  ])
  await page.goto('/production')
  await expect(page).toHaveURL(LOGIN_URL)
})
