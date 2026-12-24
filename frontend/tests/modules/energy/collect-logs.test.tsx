import { screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import CollectLogsPage from '@/app/(dashboard)/energy/collect-logs/page'
import { fetchCollectLogs } from '@/lib/api/server/energy'
import { useEnergyStore } from '@/stores/energy'
import { server } from '../../mocks/server'
import { buildCollectLog, createEnergyHandlers } from '../../mocks/handlers/energy'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder } from '../../utils/typed-msw'

describe('energy/collect-logs/page.tsx（采集日志）数据接线测试', () => {
  beforeEach(() => {
    useEnergyStore.getState().resetLogFilters()
  })

  it('经由 Server Action 请求 /api/v1/energy/collect/logs 并渲染平台编码、计数与错误信息', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createEnergyHandlers(recorder, {
        collectLogs: [
          buildCollectLog({
            id: 'log-201',
            platform_code: 'smart_meter',
            status: 'partial',
            device_count: 15,
            success_count: 13,
            error_message: '2 台仪表超时',
          }),
        ],
      }),
    )

    renderWithProviders(<CollectLogsPage />)

    expect(await screen.findByText('smart_meter')).toBeInTheDocument()
    expect(screen.getByText('部分成功')).toBeInTheDocument()
    expect(screen.getByText('2 台仪表超时')).toBeInTheDocument()
    expect(screen.getByText('13')).toBeInTheDocument()

    const calls = recorder.byPath('/api/v1/energy/collect/logs')
    expect(calls).toHaveLength(1)
    expect(calls[0].searchParams.get('page')).toBe('1')
    expect(calls[0].searchParams.get('page_size')).toBe('10')
  })

  it('Function Entry：fetchCollectLogs 透传 status 参数并解包分页信封', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createEnergyHandlers(recorder, {
        collectLogs: [
          buildCollectLog({ id: 'log-fail', platform_code: 'steam_plc', status: 'failed', error_message: '连接断开' }),
        ],
      }),
    )

    const res = await fetchCollectLogs({ status: 'failed', page: 1, page_size: 25 })

    expect(res.items).toHaveLength(1)
    expect(res.items[0].platform_code).toBe('steam_plc')
    expect(res.total).toBe(1)

    const call = recorder.byPath('/api/v1/energy/collect/logs')[0]
    expect(call.searchParams.get('status')).toBe('failed')
    expect(call.searchParams.get('page_size')).toBe('25')
  })

  it('采集日志为空时渲染空态', async () => {
    const recorder = createRequestRecorder()
    server.use(...createEnergyHandlers(recorder, { collectLogs: [] }))

    renderWithProviders(<CollectLogsPage />)

    await waitFor(() => {
      expect(recorder.byPath('/api/v1/energy/collect/logs')).toHaveLength(1)
    })
    expect((await screen.findAllByText(/暂无数据|No data/i)).length).toBeGreaterThan(0)
  })
})
