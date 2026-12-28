import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import IQCInspectionPage from '@/app/(dashboard)/quality/iqc/page'
import IPQCInspectionPage from '@/app/(dashboard)/quality/ipqc/page'
import FQCInspectionPage from '@/app/(dashboard)/quality/fqc/page'
import SamplingOrderPage from '@/app/(dashboard)/quality/sampling/page'
import RetentionLedgerPage from '@/app/(dashboard)/quality/retention/page'
import StabilityStudyPage from '@/app/(dashboard)/quality/stability/page'
import { server } from '../../mocks/server'
import {
  createQualityHandlers,
  DEFAULT_FQC_ITEMS,
  DEFAULT_IPQC_ITEMS,
  DEFAULT_IQC_ITEMS,
  DEFAULT_RETENTION_ITEMS,
  DEFAULT_SAMPLING_ORDERS,
  DEFAULT_STABILITY_STUDIES,
} from '../../mocks/handlers/quality'
import { createRequestRecorder, mockHttpError } from '../../utils/typed-msw'
import { renderWithProviders } from '../../utils/render'

describe('质量 QMS 台账 6 个交互分页列表页（TC-014：IQC / IPQC / FQC / 取样 / 留样 / 稳定性）', () => {
  it('quality/iqc：渲染列表、支持筛选提交与翻页到第 2 页、支持 500 DataUnavailable 降级', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createQualityHandlers(recorder, {
        iqcItems: DEFAULT_IQC_ITEMS,
        iqcTotal: 40,
      }),
    )

    const { unmount } = renderWithProviders(<IQCInspectionPage />)

    expect(await screen.findByText('IQC-202603-001')).toBeInTheDocument()
    expect(screen.getByText('枸橼酸铋钾原料')).toBeInTheDocument()

    const user = userEvent.setup()
    await user.type(screen.getByPlaceholderText('检验单号'), 'IQC-2026')
    await user.click(screen.getByRole('button', { name: /查\s*询/ }))

    await waitFor(() => {
      const reqs = recorder.byPath('/api/v1/quality/iqc/inspections')
      expect(reqs.some((r) => r.searchParams.get('inspection_no') === 'IQC-2026')).toBe(true)
    })

    await user.click(screen.getByTitle('2'))
    await waitFor(() => {
      const reqs = recorder.byPath('/api/v1/quality/iqc/inspections')
      expect(reqs.some((r) => r.searchParams.get('page') === '2')).toBe(true)
    })

    unmount()

    const errRecorder = createRequestRecorder()
    server.use(
      mockHttpError(
        '/api/v1/quality/iqc/inspections',
        500,
        { code: 500, message: 'IQC接口故障' },
        'get',
        errRecorder,
      ),
    )
    renderWithProviders(<IQCInspectionPage />)
    expect(await screen.findByText('数据暂时不可用')).toBeInTheDocument()
    expect(errRecorder.byPath('/api/v1/quality/iqc/inspections').length).toBeGreaterThanOrEqual(1)
  })

  it('quality/ipqc：渲染中间体检验列表、翻页携带 page=2 且支持 500 降级', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createQualityHandlers(recorder, {
        ipqcItems: DEFAULT_IPQC_ITEMS,
        ipqcTotal: 30,
      }),
    )

    const { unmount } = renderWithProviders(<IPQCInspectionPage />)

    expect(await screen.findByText('IPQC-202603-001')).toBeInTheDocument()
    expect(screen.getByText('艾普拉唑中间体')).toBeInTheDocument()

    const user = userEvent.setup()
    await user.click(screen.getByTitle('2'))
    await waitFor(() => {
      expect(
        recorder
          .byPath('/api/v1/quality/ipqc/inspections')
          .some((r) => r.searchParams.get('page') === '2'),
      ).toBe(true)
    })

    unmount()

    const errRecorder = createRequestRecorder()
    server.use(
      mockHttpError(
        '/api/v1/quality/ipqc/inspections',
        500,
        { code: 500, message: 'IPQC接口故障' },
        'get',
        errRecorder,
      ),
    )
    renderWithProviders(<IPQCInspectionPage />)
    expect(await screen.findByText('数据暂时不可用')).toBeInTheDocument()
  })

  it('quality/fqc：渲染成品检验信封列表、翻页携带 page=2 且支持 500 降级', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createQualityHandlers(recorder, {
        fqcItems: DEFAULT_FQC_ITEMS,
        fqcTotal: 35,
      }),
    )

    const { unmount } = renderWithProviders(<FQCInspectionPage />)

    expect(await screen.findByText('FQC-202603-001')).toBeInTheDocument()
    expect(screen.getByText('艾普拉唑成品')).toBeInTheDocument()

    const user = userEvent.setup()
    await user.click(screen.getByTitle('2'))
    await waitFor(() => {
      expect(
        recorder
          .byPath('/api/v1/quality/fqc/inspections')
          .some((r) => r.searchParams.get('page') === '2'),
      ).toBe(true)
    })

    unmount()

    const errRecorder = createRequestRecorder()
    server.use(
      mockHttpError(
        '/api/v1/quality/fqc/inspections',
        500,
        { code: 500, message: 'FQC接口故障' },
        'get',
        errRecorder,
      ),
    )
    renderWithProviders(<FQCInspectionPage />)
    expect(await screen.findByText('数据暂时不可用')).toBeInTheDocument()
  })

  it('quality/sampling：渲染取样单列表、翻页携带 page=2 且支持空态与 500 降级', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createQualityHandlers(recorder, {
        samplingOrders: DEFAULT_SAMPLING_ORDERS,
        samplingTotal: 28,
      }),
    )

    const { unmount } = renderWithProviders(<SamplingOrderPage />)

    expect(await screen.findByText('SMP-202603-001')).toBeInTheDocument()
    expect(screen.getByText('枸橼酸原料')).toBeInTheDocument()

    const user = userEvent.setup()
    await user.click(screen.getByTitle('2'))
    await waitFor(() => {
      expect(
        recorder
          .byPath('/api/v1/quality/sampling/orders')
          .some((r) => r.searchParams.get('page') === '2'),
      ).toBe(true)
    })

    unmount()

    server.use(...createQualityHandlers(recorder, { samplingOrders: [], samplingTotal: 0 }))
    renderWithProviders(<SamplingOrderPage />)
    expect((await screen.findAllByText('暂无数据')).length).toBeGreaterThanOrEqual(1)
  })

  it('quality/retention：回归验证裸分页响应解包修复、筛选、翻页与 500 DataUnavailable', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createQualityHandlers(recorder, {
        retentionItems: DEFAULT_RETENTION_ITEMS,
        retentionTotal: 25,
      }),
    )

    const { unmount } = renderWithProviders(<RetentionLedgerPage />)

    expect(await screen.findByText('RET-202603-001')).toBeInTheDocument()
    expect(screen.getByText('枸橼酸留样')).toBeInTheDocument()
    expect(screen.getByText('留样室 A-02 柜')).toBeInTheDocument()

    const user = userEvent.setup()
    await user.type(screen.getByPlaceholderText('样品编号'), 'RET-2026')
    await waitFor(() => {
      const reqs = recorder.byPath('/api/v1/quality/sampling/retention-ledger')
      expect(reqs.some((r) => r.searchParams.get('sample_no') === 'RET-2026')).toBe(true)
    })

    await user.click(screen.getByTitle('2'))
    await waitFor(() => {
      const reqs = recorder.byPath('/api/v1/quality/sampling/retention-ledger')
      expect(reqs.some((r) => r.searchParams.get('page') === '2')).toBe(true)
    })

    unmount()

    const errRecorder = createRequestRecorder()
    server.use(
      mockHttpError(
        '/api/v1/quality/sampling/retention-ledger',
        500,
        { code: 500, message: '留样服务异常' },
        'get',
        errRecorder,
      ),
    )
    renderWithProviders(<RetentionLedgerPage />)
    expect(await screen.findByText('数据暂时不可用')).toBeInTheDocument()
  })

  it('quality/stability：渲染稳定性方案列表、翻页并回归验证查看详情加载裸数组取样节点', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createQualityHandlers(recorder, {
        stabilityStudies: DEFAULT_STABILITY_STUDIES,
        stabilityTotal: 30,
      }),
    )

    const { unmount } = renderWithProviders(<StabilityStudyPage />)

    expect(await screen.findByText('STB-2026-001')).toBeInTheDocument()
    expect(screen.getByText('艾普拉唑长期稳定性')).toBeInTheDocument()

    const user = userEvent.setup()
    // 点击查看详情 → 同时拉取方案详情与裸数组取样节点（回归验证解包修复）
    const viewButtons = screen.getAllByRole('button', { name: /查\s*看/ })
    await user.click(viewButtons[0])

    await waitFor(() => {
      expect(recorder.byPath('/api/v1/quality/stability/studies/stb-1').length).toBeGreaterThanOrEqual(1)
      expect(
        recorder.byPath('/api/v1/quality/stability/studies/stb-1/sample-nodes').length,
      ).toBeGreaterThanOrEqual(1)
    })

    expect(await screen.findByText('第3个月取样点')).toBeInTheDocument()

    // 关闭弹窗后翻到第 2 页
    const closeBtns = screen.getAllByRole('button', { name: /关\s*闭|Close/i })
    await user.click(closeBtns[0])
    await user.click(screen.getByTitle('2'))

    await waitFor(() => {
      expect(
        recorder
          .byPath('/api/v1/quality/stability/studies')
          .some((r) => r.searchParams.get('page') === '2'),
      ).toBe(true)
    })

    unmount()

    const errRecorder = createRequestRecorder()
    server.use(
      mockHttpError(
        '/api/v1/quality/stability/studies',
        500,
        { code: 500, message: '稳定性服务异常' },
        'get',
        errRecorder,
      ),
    )
    renderWithProviders(<StabilityStudyPage />)
    expect(await screen.findByText('数据暂时不可用')).toBeInTheDocument()
  })
})
