import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import QcEquipmentPage from '@/app/(dashboard)/quality/qc-equipment/page'
import { DATA_UNAVAILABLE_TITLE } from '@/components/common/DataUnavailable'
import { BatchImportModal } from '@/components/quality/qc-equipment/BatchImportModal'
import { server } from '../../mocks/server'
import { createQualityHandlers } from '../../mocks/handlers/quality'
import { DEFAULT_QC_DASHBOARD_ITEMS } from '../../mocks/handlers/quality-qc-equipment'
import { createSharedAuthHandlers } from '../../mocks/handlers/shared'
import { createRequestRecorder, mockHttpError, mockTypedGet } from '../../utils/typed-msw'
import { renderWithProviders } from '../../utils/render'
import { setTestNavigation } from '../../setup'

describe('QC设备台账（/quality/qc-equipment）数据接线与核心交互回归', () => {
  it('默认隐藏退役设备，切换「显示退役设备」写入 URL，URL 带 qc_include_retired=true 时传参并展示退役记录', async () => {
    setTestNavigation({ pathname: '/quality/qc-equipment', search: '' })
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder),
      ...createQualityHandlers(recorder),
      mockTypedGet(
        '/api/v1/hr/directory/departments',
        () => ({ code: 200, message: 'success', data: { items: [] } }),
        recorder,
      ),
    )

    const { unmount } = renderWithProviders(<QcEquipmentPage />)

    // 主标题通过 PageHeader 渲染真 <h1>
    expect(screen.getByRole('heading', { level: 1, name: 'QC设备台账' })).toBeInTheDocument()

    // 默认在用设备展示，退役设备隐藏，且顶部 6 张状态卡包含「其他」
    expect(await screen.findByText('QC-011')).toBeInTheDocument()
    expect(screen.getByText('赛多利斯分析天平')).toBeInTheDocument()
    expect(screen.getByText('其他')).toBeInTheDocument()
    expect(screen.queryByText('QC-099')).not.toBeInTheDocument()

    const initialReqs = recorder.byPath('/api/v1/quality/qc-equipment/equipments')
    expect(initialReqs.length).toBeGreaterThanOrEqual(1)
    expect(initialReqs[0].searchParams.get('include_retired')).toBe('false')

    // 点击「显示退役设备」开关会同步写入 URL 查询串
    const user = userEvent.setup()
    await user.click(screen.getByRole('switch'))
    expect(window.location.search).toContain('qc_include_retired=true')

    unmount()

    // 模拟 URL 已切至 qc_include_retired=true 时重新挂载，验证列表接口带 include_retired=true 且展示退役设备
    recorder.clear()
    setTestNavigation({ pathname: '/quality/qc-equipment', search: 'qc_include_retired=true' })
    renderWithProviders(<QcEquipmentPage />)

    expect(await screen.findByText('QC-099')).toBeInTheDocument()
    expect(screen.getByText('老旧电导率仪')).toBeInTheDocument()
    await waitFor(() => {
      expect(
        recorder
          .byPath('/api/v1/quality/qc-equipment/equipments')
          .some((r) => r.searchParams.get('include_retired') === 'true'),
      ).toBe(true)
    })
  })

  it('校准到期看板（外校/内校）与推送审计页签按 URL 正确接线拉数', async () => {
    setTestNavigation({ pathname: '/quality/qc-equipment', search: 'tab=dashboard' })
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder),
      ...createQualityHandlers(recorder),
      mockTypedGet(
        '/api/v1/hr/directory/departments',
        () => ({ code: 200, message: 'success', data: { items: [] } }),
        recorder,
      ),
    )

    const { unmount } = renderWithProviders(<QcEquipmentPage />)

    await waitFor(() => {
      expect(recorder.byPath('/api/v1/quality/qc-equipment/dashboard').length).toBeGreaterThanOrEqual(1)
      expect(recorder.byPath('/api/v1/quality/qc-equipment/settings').length).toBeGreaterThanOrEqual(1)
    })
    expect(
      recorder.byPath('/api/v1/quality/qc-equipment/dashboard')[0].searchParams.get('cal_type'),
    ).toBe('external')
    expect(await screen.findByText(/实物送外提前 60 天/)).toBeInTheDocument()
    // ISS-04：weekly_mon 正确显示为「每周一」；ISS-14(3) 含「未设日期」卡片；ISS-10 含配置提醒规则按钮
    expect(screen.getByText(/每周一/)).toBeInTheDocument()
    expect(screen.getByText('未设日期')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /配置提醒规则/ })).toBeInTheDocument()

    unmount()

    // 内部校准看板 + planned_state URL 筛选透传（ISS-09）
    recorder.clear()
    setTestNavigation({
      pathname: '/quality/qc-equipment',
      search: 'tab=dashboard&qcd_cal_type=internal&qcd_planned_state=plan_overdue',
    })
    const { unmount: unmountInternal } = renderWithProviders(<QcEquipmentPage />)

    await waitFor(() => {
      expect(
        recorder
          .byPath('/api/v1/quality/qc-equipment/dashboard')
          .some(
            (r) =>
              r.searchParams.get('cal_type') === 'internal' &&
              r.searchParams.get('planned_state') === 'plan_overdue',
          ),
      ).toBe(true)
    })

    unmountInternal()

    // 推送与审计页签
    recorder.clear()
    setTestNavigation({ pathname: '/quality/qc-equipment', search: 'tab=logs' })
    renderWithProviders(<QcEquipmentPage />)

    await waitFor(() => {
      expect(recorder.byPath('/api/v1/quality/qc-equipment/reminders/logs').length).toBeGreaterThanOrEqual(1)
      expect(recorder.byPath('/api/v1/quality/qc-equipment/audit-logs').length).toBeGreaterThanOrEqual(1)
    })
  })

  it('后端 500 错误时展示 DataUnavailable 降级态', async () => {
    setTestNavigation({ pathname: '/quality/qc-equipment', search: '' })
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder),
      ...createQualityHandlers(recorder),
      mockTypedGet(
        '/api/v1/hr/directory/departments',
        () => ({ code: 200, message: 'success', data: { items: [] } }),
        recorder,
      ),
    )
    server.use(
      mockHttpError(
        '/api/v1/quality/qc-equipment/equipments',
        500,
        { code: 500, message: 'QC设备台账服务异常' },
        'get',
        recorder,
      ),
    )

    renderWithProviders(<QcEquipmentPage />)

    await waitFor(() => {
      expect(recorder.byPath('/api/v1/quality/qc-equipment/equipments').length).toBeGreaterThanOrEqual(1)
    })
    expect(await screen.findByText(DATA_UNAVAILABLE_TITLE)).toBeInTheDocument()
  })

  it('ISS-15 / ISS-22：批量导入二次确认后重启轮询、刷新已入库明细且任意关闭仅回调一次 onImported', async () => {
    setTestNavigation({ pathname: '/quality/qc-equipment', search: '' })
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder),
      ...createQualityHandlers(recorder),
      mockTypedGet(
        '/api/v1/hr/directory/departments',
        () => ({ code: 200, message: 'success', data: { items: [] } }),
        recorder,
      ),
    )

    const onClose = vi.fn()
    const onImported = vi.fn()
    renderWithProviders(<BatchImportModal open onClose={onClose} onImported={onImported} />)

    // 上传 Excel 文件
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement
    expect(fileInput).not.toBeNull()
    const file = new File(['dummy-xlsx'], 'qc-import.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
    fireEvent.change(fileInput, { target: { files: [file] } })

    // 校验通过展示明细行
    expect(await screen.findByText('QC-NEW-01')).toBeInTheDocument()
    const user = userEvent.setup()

    // 先把筛选切到「通过 (1)」，验证入库完成后自动放宽不出现空表
    await user.click(screen.getByText('通过 (1)'))
    await user.click(screen.getByRole('button', { name: /二次确认：仅导入通过行/ }))
    await user.click(await screen.findByRole('button', { name: '确认入库' }))

    // 等待轮询推进至 completed 并刷新行状态为「已入库」（Statistic 标题 + 表格行 Tag 共 2 处）
    expect(await screen.findByText(/批量导入已完成：成功入库 1 条/)).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getAllByText('已入库').length).toBeGreaterThanOrEqual(2)
    })

    // 点击「完成并刷新台账」仅调用一次 onImported
    await user.click(screen.getByRole('button', { name: '完成并刷新台账' }))
    expect(onImported).toHaveBeenCalledTimes(1)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('ISS-16 / ISS-18(方案A) / ISS-22：看板一键导出超期临期、工程接收人回填校准入口与台账多选到期状态接线', async () => {
    setTestNavigation({ pathname: '/quality/qc-equipment', search: 'tab=dashboard' })
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder),
      ...createQualityHandlers(recorder, {
        qcDashboardItems: [
          {
            ...DEFAULT_QC_DASHBOARD_ITEMS[0],
            lead_days: 60,
            can_edit: false,
            can_schedule: true,
          },
        ],
      }),
      mockTypedGet(
        '/api/v1/hr/directory/departments',
        () => ({ code: 200, message: 'success', data: { items: [] } }),
        recorder,
      ),
    )

    const { unmount } = renderWithProviders(<QcEquipmentPage />)

    // ISS-16 一键导出按钮 + ISS-22 动态提前天数标签
    expect(await screen.findByRole('button', { name: /导出超期\/临期清单/ })).toBeInTheDocument()
    expect(screen.getByText('送外(60天)')).toBeInTheDocument()

    // ISS-18 方案A：!can_edit && can_schedule 的工程校准接收人看到「回填校准」入口并打开轻量回填弹窗
    const user = userEvent.setup()
    const fillBtn = await screen.findByRole('button', { name: '回填校准' })
    await user.click(fillBtn)
    expect(await screen.findByText('回填外部校准结果')).toBeInTheDocument()
    unmount()

    // ISS-16 台账多选到期状态 URL 接线
    recorder.clear()
    setTestNavigation({
      pathname: '/quality/qc-equipment',
      search: 'qc_ext_due_states=overdue,due_soon',
    })
    renderWithProviders(<QcEquipmentPage />)

    await waitFor(() => {
      const reqs = recorder.byPath('/api/v1/quality/qc-equipment/equipments')
      expect(reqs.length).toBeGreaterThanOrEqual(1)
      expect(reqs[0].searchParams.getAll('ext_due_states')).toEqual(['overdue', 'due_soon'])
    })
  })
})
