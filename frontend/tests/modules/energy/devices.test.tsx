import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import DevicesPage from '@/app/(dashboard)/energy/devices/page'
import { fetchEnergyDevices } from '@/lib/api/server/energy'
import { useEnergyStore } from '@/stores/energy'
import { server } from '../../mocks/server'
import { buildEnergyDevice, createEnergyHandlers } from '../../mocks/handlers/energy'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder } from '../../utils/typed-msw'

describe('energy/devices/page.tsx（数据源配置）数据接线测试', () => {
  beforeEach(() => {
    useEnergyStore.getState().resetDeviceFilters()
  })

  it('经由 Server Action 请求 /api/v1/energy/devices 并渲染设备配置行', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createEnergyHandlers(recorder, {
        devices: [
          buildEnergyDevice({
            id: 'dev-101',
            device_name: '101车间主进线电表',
            platform_device_code: 'MTR-101-A',
            workshop: '101合成车间',
          }),
        ],
      }),
    )

    renderWithProviders(<DevicesPage />)

    expect(await screen.findByText('101车间主进线电表')).toBeInTheDocument()
    expect(screen.getByText('MTR-101-A')).toBeInTheDocument()
    expect(screen.getByText('101合成车间')).toBeInTheDocument()

    const calls = recorder.byPath('/api/v1/energy/devices')
    expect(calls).toHaveLength(1)
    expect(calls[0].searchParams.get('page')).toBe('1')
    expect(calls[0].searchParams.get('page_size')).toBe('10')
  })

  it('输入搜索关键字后携带 keyword query 参数重新请求并渲染结果', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(...createEnergyHandlers(recorder))

    renderWithProviders(<DevicesPage />)
    expect(await screen.findByText('101车间主进线电表')).toBeInTheDocument()

    const input = screen.getByPlaceholderText('搜索数据源名称…')
    await user.type(input, '电表')

    await waitFor(() => {
      const latest = recorder.byPath('/api/v1/energy/devices').at(-1)
      expect(latest?.searchParams.get('keyword')).toBe('电表')
      expect(latest?.searchParams.get('page')).toBe('1')
    })
  })

  it('Function Entry：fetchEnergyDevices 正确透传筛选参数并解包分页信封', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createEnergyHandlers(recorder, {
        devices: [
          buildEnergyDevice({ id: 'dev-w1', device_name: '纯水总表', energy_type: 'water' }),
        ],
      }),
    )

    const result = await fetchEnergyDevices({ energy_type: 'water', is_enabled: true, page: 2, page_size: 20 })

    expect(result.items).toHaveLength(1)
    expect(result.items[0].device_name).toBe('纯水总表')
    expect(result.total).toBe(1)

    const call = recorder.byPath('/api/v1/energy/devices')[0]
    expect(call.searchParams.get('energy_type')).toBe('water')
    expect(call.searchParams.get('is_enabled')).toBe('true')
    expect(call.searchParams.get('page')).toBe('2')
    expect(call.searchParams.get('page_size')).toBe('20')
  })

  it('数据源列表为空时渲染空态', async () => {
    const recorder = createRequestRecorder()
    server.use(...createEnergyHandlers(recorder, { devices: [] }))

    renderWithProviders(<DevicesPage />)

    await waitFor(() => {
      expect(recorder.byPath('/api/v1/energy/devices')).toHaveLength(1)
    })
    expect((await screen.findAllByText(/暂无数据|No data/i)).length).toBeGreaterThan(0)
  })
})
