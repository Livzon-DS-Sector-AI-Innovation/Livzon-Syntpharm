import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import PressureDashboard from '@/app/(dashboard)/production/pressure/page'
import AuditManagementPage from '@/app/(dashboard)/production/pressure/audit/page'
import ManualInputPage from '@/app/(dashboard)/production/pressure/manual-input/page'
import PointManagementPage from '@/app/(dashboard)/production/pressure/point-management/page'
import PressureRecordsPage from '@/app/(dashboard)/production/pressure/records/page'
import {
  getAuditStats,
  getMergedPressureRecords,
  getPointMappings,
  getPressureDashboard,
  getPressureRecords,
} from '@/actions/pressure'
import { server } from '../../mocks/server'
import {
  buildAuditStats,
  buildMergedPressureRow,
  buildPointMapping,
  buildPressureDashboard,
  buildPressureRecord,
  createProductionHandlers,
} from '../../mocks/handlers/production'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder, mockHttpError } from '../../utils/typed-msw'

// 注：production/pressure/ocr-input/page.tsx 为纯上传识别表单（仅在用户上传图片后触发 POST，
// 渲染路径不触发任何 GET 取数），按 #92 覆盖规则自然排除。

describe('production/pressure/page.tsx（压差统计概览）数据接线测试', () => {
  it('并发请求压差统计与最近合并记录并渲染指标和表格行', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createProductionHandlers(recorder, {
        pressureDashboard: buildPressureDashboard({
          today_count: 36,
          pending_count: 4,
        }),
        mergedPressureRows: [
          buildMergedPressureRow({
            point_id: 'DP-STERILE-01',
            area: '无菌区',
            standard_pressure: 15,
          }),
        ],
      }),
    )

    // Function Entry
    const dashRes = await getPressureDashboard()
    expect(dashRes.data?.today_count).toBe(36)
    recorder.clear()

    renderWithProviders(<PressureDashboard />)

    expect(await screen.findByText('DP-STERILE-01')).toBeInTheDocument()
    expect(screen.getByText('36')).toBeInTheDocument()
    expect(screen.getByText('4')).toBeInTheDocument()

    expect(recorder.byPath('/api/v1/production/pressure/dashboard')).toHaveLength(1)
    const mergedCalls = recorder.byPath('/api/v1/production/pressure/records/merged')
    expect(mergedCalls).toHaveLength(1)
    expect(mergedCalls[0].searchParams.get('page')).toBe('1')
    expect(mergedCalls[0].searchParams.get('page_size')).toBe('5')
  })

  it('后端 500 错误时展示 DataUnavailable 降级态', async () => {
    const recorder = createRequestRecorder()
    server.use(...createProductionHandlers(recorder))
    server.use(mockHttpError('/api/v1/production/pressure/dashboard', 500, undefined, 'get', recorder))

    renderWithProviders(<PressureDashboard />)

    expect(await screen.findByText(/重新加载|重试/)).toBeInTheDocument()
    expect(screen.queryByText('DP-101-A')).not.toBeInTheDocument()
  })
})

describe('production/pressure/audit/page.tsx（压差审核管理）数据接线测试', () => {
  it('首屏请求待审核压差记录（status=pending）与审核统计并渲染数据', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createProductionHandlers(recorder, {
        pressureRecords: [
          buildPressureRecord({
            id: 'pr-audit-1',
            point_id: 'DP-AUDIT-09',
            area: '精洗区',
            pressure_value: 18.2,
            status: 'pending',
          }),
        ],
        auditStats: buildAuditStats({
          pending_count: 7,
          today_approved_count: 19,
          rejected_count: 2,
        }),
      }),
    )

    // Function Entry
    const [recRes, statsRes] = await Promise.all([
      getPressureRecords({ page: 1, page_size: 20, status: 'pending', area: '精洗区' }),
      getAuditStats(),
    ])
    expect(recRes.data).toHaveLength(1)
    expect(statsRes.data?.pending_count).toBe(7)
    expect(recorder.byPath('/api/v1/production/pressure/records')[0].searchParams.get('area')).toBe('精洗区')
    recorder.clear()

    renderWithProviders(<AuditManagementPage />)

    expect(await screen.findByText('DP-AUDIT-09')).toBeInTheDocument()
    expect(screen.getByText('精洗区')).toBeInTheDocument()
    expect(screen.getByText('19')).toBeInTheDocument()

    const recCall = recorder.byPath('/api/v1/production/pressure/records')[0]
    expect(recCall.searchParams.get('status')).toBe('pending')
    expect(recCall.searchParams.get('page')).toBe('1')
    expect(recCall.searchParams.get('page_size')).toBe('20')
    expect(recorder.byPath('/api/v1/production/pressure/audit/stats')).toHaveLength(1)
  })

  it('无待审核记录时展示空态', async () => {
    const recorder = createRequestRecorder()
    server.use(...createProductionHandlers(recorder, { pressureRecords: [] }))

    renderWithProviders(<AuditManagementPage />)

    expect((await screen.findAllByText(/暂无数据/)).length).toBeGreaterThanOrEqual(1)
  })
})

describe('production/pressure/manual-input/page.tsx（手动录入）数据接线测试', () => {
  it('按默认区域无菌区请求位点映射（page_size=200）并渲染录入矩阵行', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createProductionHandlers(recorder, {
        pointMappings: [
          buildPointMapping({
            id: 'pm-manual-1',
            point_id: 'PD-0101',
            area: '无菌区',
            standard_pressure: 15,
          }),
        ],
      }),
    )

    renderWithProviders(<ManualInputPage />)

    expect(await screen.findByText('PD-0101')).toBeInTheDocument()

    const calls = recorder.byPath('/api/v1/production/pressure/point-mappings')
    expect(calls).toHaveLength(1)
    expect(calls[0].searchParams.get('area')).toBe('无菌区')
    expect(calls[0].searchParams.get('page_size')).toBe('200')
  })

  it('当前区域无位点配置时展示空态引导', async () => {
    const recorder = createRequestRecorder()
    server.use(...createProductionHandlers(recorder, { pointMappings: [] }))

    renderWithProviders(<ManualInputPage />)

    expect(await screen.findByText(/当前区域暂无位点|暂无位点/)).toBeInTheDocument()
  })
})

describe('production/pressure/point-management/page.tsx（位点管理）数据接线测试', () => {
  it('Function Entry + Render Entry：分页拉取位点映射并渲染行数据', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createProductionHandlers(recorder, {
        pointMappings: [
          buildPointMapping({
            id: 'pm-mgmt-1',
            point_id: 'PD-0208',
            area: '配液区',
            standard_pressure: 20,
          }),
        ],
      }),
    )

    const fnRes = await getPointMappings({ area: '配液区', keyword: 'PD-02', page: 1, page_size: 20 })
    expect(fnRes.data).toHaveLength(1)
    const fnCall = recorder.byPath('/api/v1/production/pressure/point-mappings')[0]
    expect(fnCall.searchParams.get('area')).toBe('配液区')
    expect(fnCall.searchParams.get('keyword')).toBe('PD-02')
    recorder.clear()

    renderWithProviders(<PointManagementPage />)

    expect(await screen.findByText('PD-0208')).toBeInTheDocument()
    expect(screen.getByText('配液区')).toBeInTheDocument()

    const call = recorder.byPath('/api/v1/production/pressure/point-mappings')[0]
    expect(call.searchParams.get('page')).toBe('1')
    expect(call.searchParams.get('page_size')).toBe('20')
  })
})

describe('production/pressure/records/page.tsx（压差数据记录）数据接线测试', () => {
  it('Function Entry + Render Entry：拉取合并压差记录并渲染位点与日期行', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createProductionHandlers(recorder, {
        mergedPressureRows: [
          buildMergedPressureRow({
            point_id: 'PD-REC-301',
            area: '走廊',
            date: '2026-12-21',
            standard_pressure: 10,
          }),
        ],
      }),
    )

    const fnRes = await getMergedPressureRecords({ area: '走廊', page: 1, page_size: 20 })
    expect(fnRes.data).toHaveLength(1)
    expect(recorder.byPath('/api/v1/production/pressure/records/merged')[0].searchParams.get('area')).toBe('走廊')
    recorder.clear()

    renderWithProviders(<PressureRecordsPage />)

    expect(await screen.findByText('PD-REC-301')).toBeInTheDocument()
    expect(screen.getByText('走廊')).toBeInTheDocument()
    expect(screen.getByText('2026-12-21')).toBeInTheDocument()

    await waitFor(() => {
      const call = recorder.byPath('/api/v1/production/pressure/records/merged')[0]
      expect(call.searchParams.get('page')).toBe('1')
      expect(call.searchParams.get('page_size')).toBe('20')
    })
  })
})
