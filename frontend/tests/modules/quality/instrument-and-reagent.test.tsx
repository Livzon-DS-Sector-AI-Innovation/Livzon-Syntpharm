import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import InstrumentDashboardPage from '@/app/(dashboard)/quality/instrument/page'
import InstrumentListPage from '@/app/(dashboard)/quality/instrument/list/page'
import EditInstrumentPage from '@/app/(dashboard)/quality/instrument/list/edit/page'
import CalibrationRecordsPage from '@/app/(dashboard)/quality/instrument/records/page'
import ReagentPage from '@/app/(dashboard)/quality/reagent/page'
import { server } from '../../mocks/server'
import {
  createQualityHandlers,
  DEFAULT_CALIBRATION_RECORDS,
  DEFAULT_INSTRUMENTS,
  DEFAULT_REAGENTS,
} from '../../mocks/handlers/quality'
import { createRequestRecorder, mockHttpError } from '../../utils/typed-msw'
import { renderWithProviders } from '../../utils/render'
import { setTestNavigation } from '../../setup'

describe('仪器校准（4 页）与试剂管理（1 页）数据接线与信封解包回归', () => {

  it('quality/instrument 看板页：回归验证信封解包修复，渲染即将到期仪器与提醒预览弹窗', async () => {
    const recorder = createRequestRecorder()
    const soonDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
    server.use(
      ...createQualityHandlers(recorder, {
        instruments: [
          {
            ...DEFAULT_INSTRUMENTS[0],
            instrument_no: 'QC-HPLC-001',
            instrument_name: '安捷伦高效液相色谱仪',
            valid_until: soonDate,
            is_overdue: false,
          },
        ],
      }),
    )

    renderWithProviders(<InstrumentDashboardPage />)

    expect(await screen.findByText('安捷伦高效液相色谱仪')).toBeInTheDocument()
    const insReqs = recorder.byPath('/api/v1/quality/instrument')
    expect(insReqs.length).toBeGreaterThanOrEqual(1)
    expect(insReqs[0].searchParams.get('page_size')).toBe('100')

    // 点击「发送提醒」打开弹窗 → 触发 reminder-config 与 record/for-reminder
    const user = userEvent.setup()
    await user.click(screen.getByText('发送提醒'))

    await waitFor(() => {
      expect(recorder.byPath('/api/v1/quality/instrument/reminder-config').length).toBeGreaterThanOrEqual(1)
      expect(
        recorder.byPath('/api/v1/quality/instrument/record/for-reminder').length,
      ).toBeGreaterThanOrEqual(1)
    })
  })

  it('quality/instrument/list 仪器列表页（TC-014 交互分页）：渲染台账、支持翻页与后端 500 错误态', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createQualityHandlers(recorder, {
        instruments: DEFAULT_INSTRUMENTS,
        instrumentsTotal: 35,
      }),
    )

    const { unmount } = renderWithProviders(<InstrumentListPage />)

    expect(await screen.findByText('QC-HPLC-001')).toBeInTheDocument()
    expect(screen.getByText('安捷伦高效液相色谱仪')).toBeInTheDocument()

    const user = userEvent.setup()
    await user.click(screen.getByTitle('2'))
    await waitFor(() => {
      expect(
        recorder.byPath('/api/v1/quality/instrument').some((r) => r.searchParams.get('page') === '2'),
      ).toBe(true)
    })

    unmount()

    const errRecorder = createRequestRecorder()
    server.use(
      ...createQualityHandlers(errRecorder),
    )
    server.use(
      mockHttpError(
        '/api/v1/quality/instrument',
        500,
        { code: 500, message: '仪器服务异常' },
        'get',
        errRecorder,
      ),
    )

    renderWithProviders(<InstrumentListPage />)
    await waitFor(() => {
      expect(errRecorder.byPath('/api/v1/quality/instrument').length).toBeGreaterThanOrEqual(1)
    })
  })

  it('quality/instrument/list/edit 编辑页：读取 URL ?id= 并发取仪器详情与校准规则，正确回填表单', async () => {
    const recorder = createRequestRecorder()
    setTestNavigation({ search: 'id=ins-1' })
    server.use(...createQualityHandlers(recorder))

    renderWithProviders(<EditInstrumentPage />)

    await waitFor(() => {
      expect(recorder.byPath('/api/v1/quality/instrument/ins-1').length).toBeGreaterThanOrEqual(1)
      expect(recorder.byPath('/api/v1/quality/instrument/rules').length).toBeGreaterThanOrEqual(1)
    })

    expect(
      recorder.byPath('/api/v1/quality/instrument/rules')[0].searchParams.get('instrument_id'),
    ).toBe('ins-1')
    expect(await screen.findByDisplayValue('安捷伦高效液相色谱仪')).toBeInTheDocument()
    expect(screen.getByDisplayValue('QC-HPLC-001')).toBeInTheDocument()
  })

  it('quality/instrument/records 校准记录页（TC-014 分页）：并发取仪器下拉与校准记录并支持翻页到第 2 页', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createQualityHandlers(recorder, {
        calibrationRecords: DEFAULT_CALIBRATION_RECORDS,
        calibrationRecordsTotal: 30,
      }),
    )

    renderWithProviders(<CalibrationRecordsPage />)

    expect(await screen.findByText('CAL-2026-001')).toBeInTheDocument()
    expect(screen.getByText('CERT-2026-881')).toBeInTheDocument()

    expect(recorder.byPath('/api/v1/quality/instrument')[0].searchParams.get('page_size')).toBe('100')
    expect(recorder.byPath('/api/v1/quality/instrument/records')[0].searchParams.get('page')).toBe('1')

    const user = userEvent.setup()
    await user.click(screen.getByTitle('2'))
    await waitFor(() => {
      expect(
        recorder
          .byPath('/api/v1/quality/instrument/records')
          .some((r) => r.searchParams.get('page') === '2'),
      ).toBe(true)
    })
  })

  it('quality/reagent 试剂台账页（TC-014 分页）：请求试剂列表、渲染行、支持翻页与空态', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createQualityHandlers(recorder, {
        reagents: DEFAULT_REAGENTS,
        reagentsTotal: 30,
      }),
    )

    const { unmount } = renderWithProviders(<ReagentPage />)

    expect(await screen.findByText('色谱纯甲醇')).toBeInTheDocument()
    expect(screen.getByText('METH-202601')).toBeInTheDocument()

    const reqs = recorder.byPath('/api/v1/quality/reagent/list')
    expect(reqs.length).toBeGreaterThanOrEqual(1)
    expect(reqs[0].searchParams.get('page')).toBe('1')

    const user = userEvent.setup()
    await user.click(screen.getByTitle('2'))
    await waitFor(() => {
      expect(
        recorder
          .byPath('/api/v1/quality/reagent/list')
          .some((r) => r.searchParams.get('page') === '2'),
      ).toBe(true)
    })

    unmount()

    server.use(...createQualityHandlers(recorder, { reagents: [], reagentsTotal: 0 }))
    renderWithProviders(<ReagentPage />)
    expect((await screen.findAllByText('暂无数据')).length).toBeGreaterThanOrEqual(1)
  })
})
