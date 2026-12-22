import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import ItemLedgerPage from '@/app/(dashboard)/administration/meeting/ledger/page'
import RequisitionPage from '@/app/(dashboard)/administration/meeting/requisitions/page'
import VehiclePage from '@/app/(dashboard)/administration/vehicles/page'
import { server } from '../../mocks/server'
import {
  buildGiftInventory,
  buildGiftRequisition,
  buildVehicle,
  createAdministrationHandlers,
  mockAdministrationHttpError,
} from '../../mocks/handlers/administration'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder } from '../../utils/typed-msw'

describe('administration/meeting/ledger/page.tsx（物品台账）数据接线测试', () => {
  it('Render Entry：加载物品库存并透传 keyword/status 筛选参数', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createAdministrationHandlers(recorder, {
        giftInventories: [
          buildGiftInventory({
            id: 'inv-1',
            name: '礼盒茶叶',
            specification: '250g 铁罐',
            unit: '盒',
            opening_stock: 30,
            closing_stock: 25,
            unit_price: 120.5,
            total_amount: 3012.5,
            status: '库存不足',
          }),
        ],
      }),
    )

    renderWithProviders(<ItemLedgerPage />)

    expect(await screen.findByText('礼盒茶叶')).toBeInTheDocument()
    expect(screen.getByText('250g 铁罐')).toBeInTheDocument()
    expect(screen.getByText('120.50')).toBeInTheDocument()
    expect(screen.getByText('3012.50')).toBeInTheDocument()
    expect(screen.getByText('库存不足')).toBeInTheDocument()

    const initialCalls = recorder.byPath('/api/v1/administration/gift-inventories')
    expect(initialCalls).toHaveLength(1)
    expect(initialCalls[0].searchParams.get('page')).toBe('1')
    expect(initialCalls[0].searchParams.get('page_size')).toBe('20')

    await user.type(screen.getByPlaceholderText('搜索物品名称'), '茶叶')

    await waitFor(() => {
      const calls = recorder.byPath('/api/v1/administration/gift-inventories')
      expect(calls.some((c) => c.searchParams.get('keyword') === '茶叶')).toBe(true)
    })
  })

  it('空态与 500 错误态均安全降级而不展示残留行', async () => {
    const recorder = createRequestRecorder()
    server.use(...createAdministrationHandlers(recorder, { giftInventories: [] }))

    renderWithProviders(<ItemLedgerPage />)
    expect((await screen.findAllByText(/暂无数据/)).length).toBeGreaterThanOrEqual(1)

    const errorRecorder = createRequestRecorder()
    server.use(mockAdministrationHttpError('/api/v1/administration/gift-inventories', 500, errorRecorder))

    renderWithProviders(<ItemLedgerPage />)
    await waitFor(() => {
      expect(errorRecorder.byPath('/api/v1/administration/gift-inventories')).toHaveLength(1)
    })
    expect(screen.queryByText('礼盒茶叶')).not.toBeInTheDocument()
  })
})

describe('administration/meeting/requisitions/page.tsx（领用记录）数据接线测试', () => {
  it('Render Entry：加载领用记录并将部门/物品/领用人参数透传到查询接口', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createAdministrationHandlers(recorder, {
        giftRequisitions: [
          buildGiftRequisition({
            id: 'req-1',
            seq_no: 7,
            department: '质量保证部',
            item_name: '签字笔套装',
            unit_price: 35,
            quantity: 4,
            total_amount: 140,
            recipient: '赵质量',
            requisition_date: '2026-12-12',
          }),
        ],
      }),
    )

    renderWithProviders(<RequisitionPage />)

    expect(await screen.findByText('签字笔套装')).toBeInTheDocument()
    expect(screen.getByText('质量保证部')).toBeInTheDocument()
    expect(screen.getByText('赵质量')).toBeInTheDocument()
    expect(screen.getByText('140.00')).toBeInTheDocument()

    const initCalls = recorder.byPath('/api/v1/administration/gift-requisitions')
    expect(initCalls).toHaveLength(1)
    expect(initCalls[0].searchParams.get('page')).toBe('1')
    expect(initCalls[0].searchParams.get('page_size')).toBe('20')

    await user.type(screen.getByPlaceholderText('费用所属部门'), '质量')
    await user.type(screen.getByPlaceholderText('领用人'), '赵质量')

    await waitFor(() => {
      const calls = recorder.byPath('/api/v1/administration/gift-requisitions')
      expect(
        calls.some(
          (c) =>
            c.searchParams.get('department') === '质量' &&
            c.searchParams.get('recipient') === '赵质量',
        ),
      ).toBe(true)
    })
  })

  it('空态与 500 错误态安全渲染', async () => {
    const recorder = createRequestRecorder()
    server.use(...createAdministrationHandlers(recorder, { giftRequisitions: [] }))

    renderWithProviders(<RequisitionPage />)
    expect((await screen.findAllByText(/暂无数据/)).length).toBeGreaterThanOrEqual(1)

    const errRecorder = createRequestRecorder()
    server.use(mockAdministrationHttpError('/api/v1/administration/gift-requisitions', 500, errRecorder))

    renderWithProviders(<RequisitionPage />)
    await waitFor(() => {
      expect(errRecorder.byPath('/api/v1/administration/gift-requisitions')).toHaveLength(1)
    })
  })
})

describe('administration/vehicles/page.tsx（车辆信息）数据接线测试', () => {
  it('Render Entry：加载车辆卡片并透传搜索关键词', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createAdministrationHandlers(recorder, {
        vehicles: [
          buildVehicle({
            id: 'veh-88',
            plate_number: '粤C·99801',
            brand: '别克',
            model: 'GL8',
            color: '深海蓝',
            mileage: 45800,
            status: '维修中',
            owner_department: '总经办',
          }),
        ],
      }),
    )

    renderWithProviders(<VehiclePage />)

    expect(await screen.findByText('粤C·99801')).toBeInTheDocument()
    expect(screen.getByText('别克')).toBeInTheDocument()
    expect(screen.getByText('GL8')).toBeInTheDocument()
    expect(screen.getByText('45800 km')).toBeInTheDocument()
    expect(screen.getByText('维修中')).toBeInTheDocument()
    expect(screen.getByText('总经办')).toBeInTheDocument()

    const initCalls = recorder.byPath('/api/v1/administration/vehicles')
    expect(initCalls).toHaveLength(1)
    expect(initCalls[0].searchParams.get('page')).toBe('1')
    expect(initCalls[0].searchParams.get('page_size')).toBe('20')

    await user.type(screen.getByPlaceholderText('搜索车牌号或品牌'), '别克')

    await waitFor(() => {
      const calls = recorder.byPath('/api/v1/administration/vehicles')
      expect(calls.some((c) => c.searchParams.get('keyword') === '别克')).toBe(true)
    })
  })

  it('空态显示「暂无车辆数据」，500 错误态不崩溃', async () => {
    const recorder = createRequestRecorder()
    server.use(...createAdministrationHandlers(recorder, { vehicles: [] }))

    renderWithProviders(<VehiclePage />)
    expect(await screen.findByText('暂无车辆数据')).toBeInTheDocument()

    const errRecorder = createRequestRecorder()
    server.use(mockAdministrationHttpError('/api/v1/administration/vehicles', 500, errRecorder))

    renderWithProviders(<VehiclePage />)
    await waitFor(() => {
      expect(errRecorder.byPath('/api/v1/administration/vehicles')).toHaveLength(1)
    })
    expect(screen.queryByText('粤C·99801')).not.toBeInTheDocument()
  })
})
