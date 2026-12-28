import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import WorkshopsPage from '@/app/(dashboard)/energy/workshops/page'
import { server } from '../../mocks/server'
import { buildEnergyWorkshop, createEnergyHandlers } from '../../mocks/handlers/energy'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder, mockHttpError } from '../../utils/typed-msw'

describe('energy/workshops/page.tsx（车间管理）数据接线测试', () => {
  it('请求 /api/v1/energy/workshops 并渲染车间编码、名称与分类标签', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createEnergyHandlers(recorder, {
        workshops: [
          buildEnergyWorkshop({
            id: 'ws-201',
            code: 'WS201',
            name: '201原料车间',
            category: 'workshop',
            is_active: true,
          }),
          buildEnergyWorkshop({
            id: 'ws-util',
            code: 'UTIL01',
            name: '公用工程总站',
            category: 'utility',
            excluded_energy_types: ['electricity', 'steam'],
          }),
        ],
      }),
    )

    renderWithProviders(<WorkshopsPage />)

    expect(await screen.findByText('201原料车间')).toBeInTheDocument()
    const table = within(screen.getByRole('table'))
    expect(table.getByText('WS201')).toBeInTheDocument()
    expect(table.getByText('生产车间')).toBeInTheDocument()
    expect(table.getByText('公用工程总站')).toBeInTheDocument()
    expect(table.getByText('合计行·电/汽')).toBeInTheDocument()

    const calls = recorder.byPath('/api/v1/energy/workshops')
    expect(calls).toHaveLength(1)
    expect(calls[0].searchParams.get('page')).toBe('1')
    expect(calls[0].searchParams.get('page_size')).toBe('20')
  })

  it('车间列表为空时展示空态', async () => {
    const recorder = createRequestRecorder()
    server.use(...createEnergyHandlers(recorder, { workshops: [] }))

    renderWithProviders(<WorkshopsPage />)

    await waitFor(() => {
      expect(recorder.byPath('/api/v1/energy/workshops')).toHaveLength(1)
    })
    expect((await screen.findAllByText(/暂无数据|No data/i)).length).toBeGreaterThan(0)
  })

  it('车间列表接口报错时展示错误提示', async () => {
    const recorder = createRequestRecorder()
    server.use(
      mockHttpError('/api/v1/energy/workshops', 500, { code: 500, message: '服务端错误' }, 'get', recorder),
    )

    renderWithProviders(<WorkshopsPage />)

    expect(await screen.findByText('加载车间列表失败')).toBeInTheDocument()
  })
})
