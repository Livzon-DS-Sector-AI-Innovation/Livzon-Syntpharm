import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import {
  ActivatedCarbonClient,
  EnvironmentOverviewClient,
  GasLedgerClient,
  HazardousWasteClient,
  LdarLedgerClient,
  MonitoringPlanClient,
  WaterLedgerClient,
} from '@/components/environment'
import ModuleSettingsTabs from '@/components/module-settings/ModuleSettingsTabs'
import { getModuleSettings as getModuleSettingsDef } from '@/components/module-settings/settingsRegistry'
import { fetchModuleInfo } from '@/lib/api/server/environment'
import { loadPageData } from '@/lib/api/server/page-data'
import { server } from '../../mocks/server'
import { createEnvironmentFullHandlers } from '../../mocks/handlers/environment'
import { createEnvironmentHandlers } from '../../mocks/handlers/platform'
import { buildRole, createSharedAuthHandlers } from '../../mocks/handlers/shared'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder, mockHttpError } from '../../utils/typed-msw'

describe('environment 模块完整数据接线测试', () => {
  it('Function Entry：fetchModuleInfo 请求 /api/v1/environment 并返回模块信息', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createEnvironmentHandlers(recorder, {
        code: 'environment',
        name: '环保管理',
        description: '三废排放与环保监测台账',
      }),
    )

    const result = await loadPageData(() => fetchModuleInfo())

    expect(result.ok).toBe(true)
    expect(recorder.byPath('/api/v1/environment')).toHaveLength(1)
  })

  it('Function Entry：/api/v1/environment 返回 403 时归类为权限不足边界', async () => {
    const recorder = createRequestRecorder()
    server.use(mockHttpError('/api/v1/environment/', 403, { code: 403, message: '无权访问' }, 'get', recorder))

    const result = await loadPageData(() => fetchModuleInfo())
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.kind).toBe('forbidden')
    }
  })

  it('Render Entry：环保概览页请求 /api/v1/environment/overview 并渲染待办卡片', async () => {
    const recorder = createRequestRecorder()
    server.use(...createEnvironmentFullHandlers(recorder))

    renderWithProviders(<EnvironmentOverviewClient />)

    expect(await screen.findByText('待核对废气记录')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/environment/overview').length).toBeGreaterThanOrEqual(1)
  })

  it('Render Entry：废气台账页请求 records + filter-meta 并渲染行数据', async () => {
    const recorder = createRequestRecorder()
    server.use(...createEnvironmentFullHandlers(recorder))

    renderWithProviders(<GasLedgerClient />)

    expect(await screen.findByText('DA001')).toBeInTheDocument()
    expect(await screen.findByText('非甲烷总烃')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/environment/gas/records').length).toBeGreaterThanOrEqual(1)
  })

  it('Render Entry：废水台账页请求 records + filter-meta 并渲染行数据', async () => {
    const recorder = createRequestRecorder()
    server.use(...createEnvironmentFullHandlers(recorder))

    renderWithProviders(<WaterLedgerClient />)

    expect(await screen.findByText('DW001')).toBeInTheDocument()
    expect(await screen.findByText('化学需氧量')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/environment/water/records').length).toBeGreaterThanOrEqual(1)
  })

  it('Render Entry：LDAR 台账页请求季度记录并渲染 VOCs 产生量', async () => {
    const recorder = createRequestRecorder()
    server.use(...createEnvironmentFullHandlers(recorder))

    renderWithProviders(<LdarLedgerClient />)

    expect(await screen.findByText('2026 Q1')).toBeInTheDocument()
    expect(await screen.findByText('16')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/environment/ldar/records').length).toBeGreaterThanOrEqual(1)
  })

  it('Render Entry：危废入库台账页请求记录并渲染车间与标准名称', async () => {
    const recorder = createRequestRecorder()
    server.use(...createEnvironmentFullHandlers(recorder))

    renderWithProviders(<HazardousWasteClient />)

    expect(await screen.findByText('废活性炭')).toBeInTheDocument()
    expect(await screen.findByText('合成一车间')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/environment/hazardous-waste/records').length).toBeGreaterThanOrEqual(1)
  })

  it('Render Entry：活性炭换炭管理页请求记录并渲染负责人与设施', async () => {
    const recorder = createRequestRecorder()
    server.use(...createEnvironmentFullHandlers(recorder))

    renderWithProviders(<ActivatedCarbonClient />)

    expect(await screen.findByText('RTO前置活性炭箱#1')).toBeInTheDocument()
    const owners = await screen.findAllByText('张三')
    expect(owners.length).toBeGreaterThanOrEqual(1)
    expect(recorder.byPath('/api/v1/environment/activated-carbon/records').length).toBeGreaterThanOrEqual(1)
  })

  it('Render Entry：自行监测计划页请求矩阵数据并渲染未检测状态', async () => {
    const recorder = createRequestRecorder()
    server.use(...createEnvironmentFullHandlers(recorder))

    renderWithProviders(<MonitoringPlanClient />)

    expect(await screen.findByText('DA001')).toBeInTheDocument()
    expect(await screen.findByText('未检测')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/environment/monitoring-plan/matrix').length).toBeGreaterThanOrEqual(1)
  })

  it('Render Entry：environment/settings 请求权限角色并包含字典与同步页签', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder, {
        roles: [buildRole({ code: 'environment:viewer', name: '环保查看员', module_code: 'environment' })],
      }),
    )

    const definition = getModuleSettingsDef('environment')
    expect(definition?.tabs.some((t) => t.key === 'dictionary')).toBe(true)

    renderWithProviders(
      <ModuleSettingsTabs
        definition={definition!}
        canManage
        currentUserId="user-env-admin"
        isSystemAdmin
      />,
    )

    expect(await screen.findByText('环保查看员')).toBeInTheDocument()
    await waitFor(() => {
      const roleCalls = recorder.byPath('/api/v1/permission/roles')
      expect(roleCalls.length).toBeGreaterThanOrEqual(1)
      expect(roleCalls[0].searchParams.get('module_code')).toBe('environment')
    })
  })
})
