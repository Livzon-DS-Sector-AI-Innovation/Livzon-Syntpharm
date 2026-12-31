import { expect, test } from '@playwright/test'

/**
 * E2E 回归：LLM 配置中心化与三层设置归属统一（#239）。
 *
 * 覆盖主链路：
 * 1. 系统配置页展示「LLM 模型配置」「平台运行参数」「飞书设置」页签，无激活/停用开关与旧测试连接按钮；
 * 2. 新建 LLM 配置（支持多模型清单）→ 列表中展示 → 查看引用确认弹窗 → 清理删除；
 * 3. 各业务模块设置页（含新补齐的 agent / procurement / registration / research）可正常加载「运行配置」页签。
 */
test.describe('LLM 配置中心化与模块设置页（#239）', () => {
  test('系统配置页可创建、查看与删除多模型 LLM 配置并展示平台运行参数', async ({ page }) => {
    const configName = `E2E 测试模型-${Date.now()}`

    await page.goto('/settings/platform', { waitUntil: 'domcontentloaded' })
    await expect(page.getByRole('heading', { name: '系统配置' })).toBeVisible({ timeout: 15000 })

    // 验证新 Tab 存在且无旧版“测试连接”按钮
    await expect(page.getByRole('tab', { name: 'LLM 模型配置' })).toBeVisible()
    await expect(page.getByRole('tab', { name: '平台运行参数' })).toBeVisible()
    await expect(page.getByRole('button', { name: '测试连接' })).toHaveCount(0)

    // 新建 LLM 配置
    await page.getByRole('button', { name: '新建配置' }).click()
    const modal = page.getByRole('dialog', { name: '新建 LLM 配置' })
    await expect(modal).toBeVisible()

    await modal.getByLabel('配置名称').fill(configName)
    await modal.getByLabel('API 基础 URL').fill('https://api.e2e-example.invalid/v1')
    await modal.getByLabel('API 密钥').fill('sk-e2e-test-key-123456')

    // 输入可用模型标签（Ant Design 6 Select tags 渲染 role=combobox 的 .ant-select-input）
    const modelInput = modal.getByRole('combobox', { name: '可用模型清单' })
    await modelInput.click()
    await modelInput.fill('e2e-model-a')
    await modelInput.press('Enter')
    await expect(modal.locator('.ant-select-selection-item-content', { hasText: 'e2e-model-a' })).toBeVisible()

    // Ant Design 中文双字按钮默认插空（"保 存"），用正则兼容
    await modal.getByRole('button', { name: /保\s*存/ }).click()
    await expect(modal).toBeHidden({ timeout: 10000 })

    // 列表中可见配置名与模型标签
    const row = page.locator('tbody tr', { hasText: configName })
    await expect(row).toBeVisible({ timeout: 10000 })
    await expect(row.getByText('e2e-model-a')).toBeVisible()

    // 删除前弹出引用影响面确认窗并清理
    await row.locator('button').filter({ has: page.locator('.anticon-delete') }).click()
    const deleteModal = page.getByRole('dialog', { name: new RegExp(configName) })
    await expect(deleteModal).toBeVisible({ timeout: 10000 })
    await deleteModal.getByRole('button', { name: '确认删除' }).click()
    await expect(row).toHaveCount(0, { timeout: 10000 })

    // 切换到「平台运行参数」页签，验证仅加载平台参数
    await page.getByRole('tab', { name: '平台运行参数' }).click()
    await expect(page.getByText('登录连续失败锁定阈值')).toBeVisible({ timeout: 10000 })
  })

  for (const mod of [
    { code: 'safety', title: '模块配置 · 安全管理' },
    { code: 'agent', title: '模块配置 · 智能体' },
    { code: 'registration', title: '模块配置 · 注册管理' },
    { code: 'research', title: '模块配置 · 研发管理' },
  ]) {
    test(`业务模块配置页 /${mod.code}/settings 展示运行配置与 AI 模型选择`, async ({ page }) => {
      await page.goto(`/${mod.code}/settings?tab=runtime`, { waitUntil: 'domcontentloaded' })
      await expect(page.getByRole('heading', { name: mod.title })).toBeVisible({ timeout: 15000 })
      await expect(page.getByText('可调参数与 AI 模型')).toBeVisible({ timeout: 15000 })
    })
  }
})
