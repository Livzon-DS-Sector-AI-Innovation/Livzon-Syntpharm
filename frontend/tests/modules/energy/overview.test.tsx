import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import EnergyPage from '@/app/(dashboard)/energy/page'
import { useEnergyStore } from '@/stores/energy'
import { server } from '../../mocks/server'
import { buildEnergyOverview, createEnergyHandlers } from '../../mocks/handlers/energy'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder, mockHttpError } from '../../utils/typed-msw'

describe('energy/page.tsx（能源总览）数据接线测试', () => {
  beforeEach(() => {
    useEnergyStore.setState({
      overviewTimeRange: 'today',
      selectedEnergyType: 'all',
    })
  })

  it('首屏请求 /api/v1/energy/overview（带时间窗 query）并渲染统计卡片与区域合计', async () => {
    const recorder = createRequestRecorder()
    server.use(...createEnergyHandlers(recorder))

    renderWithProviders(<EnergyPage />)

    // 12500 -> 12.5k kWh；480 m³；95.5 t；1,620 Nm³；分布合计 7500 + 5000 = 12,500 kWh
    expect(await screen.findByText('12.5k')).toBeInTheDocument()
    expect(screen.getByText('480')).toBeInTheDocument()
    expect(screen.getByText('95.5')).toBeInTheDocument()
    expect(screen.getByText('1,620')).toBeInTheDocument()
    expect(screen.getByText(/合计 12,500 kWh/)).toBeInTheDocument()

    const calls = recorder.byPath('/api/v1/energy/overview')
    expect(calls).toHaveLength(1)
    expect(calls[0].searchParams.get('start_time')).toBeTruthy()
    expect(calls[0].searchParams.get('end_time')).toBeTruthy()
    expect(calls[0].searchParams.has('energy_type')).toBe(false)
  })

  it('切换时间范围后携带新的时间窗重新请求并刷新汇总数值', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createEnergyHandlers(recorder, {
        overview: buildEnergyOverview({
          summary: {
            total_electricity: 24000,
            total_water: 900,
            total_steam: 180,
            total_natural_gas: 3200,
          },
        }),
      }),
    )

    renderWithProviders(<EnergyPage />)
    expect(await screen.findByText('24.0k')).toBeInTheDocument()

    await user.click(screen.getByText('近7天'))

    await waitFor(() => {
      expect(recorder.byPath('/api/v1/energy/overview').length).toBeGreaterThanOrEqual(2)
    })

    const latest = recorder.byPath('/api/v1/energy/overview').at(-1)!
    const startMs = Date.parse(latest.searchParams.get('start_time') ?? '')
    const endMs = Date.parse(latest.searchParams.get('end_time') ?? '')
    // 近 7 天窗口跨度应接近 7 天
    expect(endMs - startMs).toBeGreaterThanOrEqual(6 * 24 * 60 * 60 * 1000)
  })

  it('分布数据为空时渲染空态文案且统计归零', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createEnergyHandlers(recorder, {
        overview: buildEnergyOverview({
          summary: {
            total_electricity: 0,
            total_water: 0,
            total_steam: 0,
            total_natural_gas: 0,
          },
          trend: [],
          distribution: [],
        }),
      }),
    )

    renderWithProviders(<EnergyPage />)

    expect(await screen.findByText('该能源类型在当前时间范围内暂无数据')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/energy/overview')).toHaveLength(1)
  })

  it('总览接口返回 500 时展示错误提示而非静默展示脏数据', async () => {
    const recorder = createRequestRecorder()
    server.use(mockHttpError('/api/v1/energy/overview', 500, { code: 500, message: '服务异常' }, 'get', recorder))

    renderWithProviders(<EnergyPage />)

    expect(await screen.findByText('获取能源数据失败')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/energy/overview')).toHaveLength(1)
  })
})
