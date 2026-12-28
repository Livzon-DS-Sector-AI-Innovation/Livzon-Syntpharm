import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import MonthlyPage from '@/app/(dashboard)/energy/monthly/page'
import { server } from '../../mocks/server'
import {
  buildEnergyWorkshop,
  buildMonthlyRecord,
  createEnergyHandlers,
} from '../../mocks/handlers/energy'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder, mockHttpError } from '../../utils/typed-msw'

describe('energy/monthly/page.tsx（月度记录）数据接线测试', () => {
  it('并发请求月度记录、月度汇总与全量车间列表并渲染数据行', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createEnergyHandlers(recorder, {
        workshops: [
          buildEnergyWorkshop({ id: 'ws-101', name: '101合成车间' }),
          buildEnergyWorkshop({ id: 'ws-102', code: 'WS102', name: '102精制车间' }),
        ],
        monthlyRecords: [
          buildMonthlyRecord({
            id: 'mr-101',
            workshop_id: 'ws-101',
            workshop_name: '101合成车间',
            value: 18450.5,
            unit: 'kWh',
            remark: '十一月电表抄表',
          }),
        ],
        monthlySummary: {
          electricity: { total_value: 18450.5, unit: 'kWh' },
        },
      }),
    )

    renderWithProviders(<MonthlyPage />)

    expect(await screen.findByText('101合成车间')).toBeInTheDocument()
    expect(screen.getByText('18,450.5 kWh')).toBeInTheDocument()
    expect(screen.getByText('十一月电表抄表')).toBeInTheDocument()

    const monthlyCalls = recorder.byPath('/api/v1/energy/monthly')
    expect(monthlyCalls).toHaveLength(1)
    expect(monthlyCalls[0].searchParams.get('page')).toBe('1')
    expect(monthlyCalls[0].searchParams.get('page_size')).toBe('20')

    expect(recorder.byPath('/api/v1/energy/monthly/summary')).toHaveLength(1)

    const workshopCalls = recorder.byPath('/api/v1/energy/workshops')
    expect(workshopCalls).toHaveLength(1)
    expect(workshopCalls[0].searchParams.get('page_size')).toBe('500')
  })

  it('月度记录返回空列表时展示空态', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createEnergyHandlers(recorder, {
        monthlyRecords: [],
        monthlySummary: {},
      }),
    )

    renderWithProviders(<MonthlyPage />)

    await waitFor(() => {
      expect(recorder.byPath('/api/v1/energy/monthly')).toHaveLength(1)
    })
    expect((await screen.findAllByText(/暂无数据|No data/i)).length).toBeGreaterThan(0)
  })

  it('月度记录接口 500 时提示加载失败', async () => {
    const recorder = createRequestRecorder()
    server.use(...createEnergyHandlers(recorder))
    server.use(
      mockHttpError('/api/v1/energy/monthly', 500, { code: 500, message: '查询失败' }, 'get', recorder),
    )

    renderWithProviders(<MonthlyPage />)

    expect(await screen.findByText('加载月度记录失败')).toBeInTheDocument()
  })
})
