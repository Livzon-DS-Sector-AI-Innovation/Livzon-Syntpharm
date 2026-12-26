import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import SystemOpsPage from '@/app/(dashboard)/settings/ops/page'
import SettingsPlatformPage from '@/app/(dashboard)/settings/platform/page'
import { PERM } from '@/lib/permissions/codes'
import { server } from '../../mocks/server'
import { createSharedAuthHandlers } from '../../mocks/handlers/shared'
import {
  buildFeishuConfig,
  buildLLMConfig,
  createSettingsHandlers,
} from '../../mocks/handlers/settings'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder } from '../../utils/typed-msw'

describe('settings（系统运维 + 平台配置）数据接线测试', () => {
  it('RSC + Client Entry：settings/ops/page.tsx 拉取服务健康与系统信息并渲染组件状态', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder, {
        isSuperuser: true,
        permissions: [PERM.opsRead, PERM.opsManage],
      }),
      ...createSettingsHandlers(recorder, {
        health: [
          { name: 'postgres', status: 'healthy', latency_ms: 4.2, uptime_seconds: 86400, detail: 'PG 17' },
        ],
        systemInfo: {
          app_name: 'Livzon Syntpharm ERP',
          app_env: 'production',
          version: '1.8.0',
          python_version: '3.12.8',
          started_at: '2026-12-20T00:00:00Z',
          uptime_seconds: 93600,
          dependencies: [],
        },
      }),
    )

    const ui = await SystemOpsPage()
    renderWithProviders(ui)

    expect(await screen.findByText('postgres')).toBeInTheDocument()
    expect(await screen.findByText('1.8.0')).toBeInTheDocument()
    await waitFor(() => {
      expect(recorder.byPath('/api/v1/system/health').length).toBeGreaterThanOrEqual(1)
      expect(recorder.byPath('/api/v1/system/info').length).toBeGreaterThanOrEqual(1)
    })
  })

  it('RSC + Client Entry：settings/platform/page.tsx 默认渲染 LLM 配置列表，切换飞书设置拉取飞书配置', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder, {
        isSuperuser: true,
        permissions: [PERM.configRead, PERM.configManage, PERM.llmConfigRead, PERM.llmConfigManage],
      }),
      ...createSettingsHandlers(recorder, {
        llmConfigs: [
          buildLLMConfig({
            config_name: '默认 DeepSeek 文本模型',
            available_models: ['deepseek-chat'],
          }),
        ],
        feishuConfig: buildFeishuConfig({ app_id: 'cli_a1b2c3d4e5' }),
      }),
    )

    const ui = await SettingsPlatformPage()
    renderWithProviders(ui)

    expect(await screen.findByText('默认 DeepSeek 文本模型', {}, { timeout: 5000 })).toBeInTheDocument()
    expect(screen.getByText('deepseek-chat')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/llm/configs').length).toBeGreaterThanOrEqual(1)

    await user.click(screen.getByRole('tab', { name: '平台运行参数' }))

    await waitFor(
      () => {
        expect(recorder.byPath('/api/v1/platform-settings').length).toBeGreaterThanOrEqual(1)
      },
      { timeout: 5000 },
    )
    expect(await screen.findByText('登录连续失败锁定阈值', {}, { timeout: 5000 })).toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: '飞书设置' }))

    await waitFor(
      () => {
        expect(recorder.byPath('/api/v1/identity/feishu-config').length).toBeGreaterThanOrEqual(1)
      },
      { timeout: 5000 },
    )
    expect(await screen.findByDisplayValue('cli_a1b2c3d4e5', {}, { timeout: 5000 })).toBeInTheDocument()
  })

  it('新建 LLM 配置弹窗：通过可用模型清单 combobox 回车录入模型标签并保存提交', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    let postedBody: Record<string, unknown> | null = null

    server.use(
      ...createSharedAuthHandlers(recorder, {
        isSuperuser: true,
        permissions: [PERM.configRead, PERM.configManage, PERM.llmConfigRead, PERM.llmConfigManage],
      }),
      ...createSettingsHandlers(recorder, { llmConfigs: [] }),
      http.post('*/api/v1/llm/configs', async ({ request }) => {
        postedBody = (await request.json()) as Record<string, unknown>
        return HttpResponse.json(
          {
            code: 200,
            message: 'success',
            data: buildLLMConfig({
              id: 'llm-created',
              config_name: String(postedBody.config_name ?? ''),
              available_models: (postedBody.available_models as string[]) ?? [],
            }),
          },
          { status: 201 },
        )
      }),
    )

    const ui = await SettingsPlatformPage()
    renderWithProviders(ui)

    await user.click(await screen.findByRole('button', { name: /新建配置/ }, { timeout: 5000 }))
    const modal = await screen.findByRole('dialog', { name: '新建 LLM 配置' })

    await user.type(within(modal).getByLabelText('配置名称'), 'Vitest 多模型配置')
    await user.type(within(modal).getByLabelText('API 基础 URL'), 'https://api.example.invalid/v1')
    await user.type(within(modal).getByLabelText('API 密钥'), 'sk-vitest-123456')

    const modelInput = within(modal).getByRole('combobox', { name: '可用模型清单' })
    await user.click(modelInput)
    await user.type(modelInput, 'e2e-model-a{Enter}')
    await waitFor(() => {
      expect(modal.querySelector('.ant-select-selection-item-content')?.textContent).toBe('e2e-model-a')
    })

    await user.click(within(modal).getByRole('button', { name: /保\s*存/ }))

    await waitFor(() => {
      expect(postedBody).not.toBeNull()
    })
    expect(postedBody).toMatchObject({
      config_name: 'Vitest 多模型配置',
      available_models: ['e2e-model-a'],
      model_name: 'e2e-model-a',
    })
  })
})
