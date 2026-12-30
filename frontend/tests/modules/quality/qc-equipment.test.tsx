import { useState } from 'react'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import QcEquipmentPage from '@/app/(dashboard)/quality/qc-equipment/page'
import { DATA_UNAVAILABLE_TITLE } from '@/components/common/DataUnavailable'
import { AuditAndPushLogsTab } from '@/components/quality/qc-equipment/AuditAndPushLogsTab'
import { BatchImportModal } from '@/components/quality/qc-equipment/BatchImportModal'
import { EquipmentDetailDrawer } from '@/components/quality/qc-equipment/EquipmentDetailDrawer'
import { EquipmentFormModal } from '@/components/quality/qc-equipment/EquipmentFormModal'
import { EquipmentLedgerTab } from '@/components/quality/qc-equipment/EquipmentLedgerTab'
import { server } from '../../mocks/server'
import { createQualityHandlers } from '../../mocks/handlers/quality'
import {
  DEFAULT_QC_DASHBOARD_ITEMS,
  DEFAULT_QC_EQUIPMENTS,
} from '../../mocks/handlers/quality-qc-equipment'
import { createSharedAuthHandlers } from '../../mocks/handlers/shared'
import {
  createRequestRecorder,
  mockHttpError,
  mockTypedGet,
  mockTypedPost,
  mockTypedPut,
} from '../../utils/typed-msw'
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
    expect((await screen.findAllByText('QC-011')).length).toBeGreaterThanOrEqual(1)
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

    // 点击页头右侧「刷新」触发重新拉取台账；点击「新增设备」以抽屉弹窗方式打开
    const beforeRefreshCount = recorder.byPath('/api/v1/quality/qc-equipment/equipments').length
    await user.click(screen.getByRole('button', { name: /刷\s*新/ }))
    await waitFor(() => {
      expect(recorder.byPath('/api/v1/quality/qc-equipment/equipments').length).toBeGreaterThan(
        beforeRefreshCount,
      )
    })

    await user.click(screen.getByRole('button', { name: /新增设备/ }))
    expect(await screen.findByText('新增 QC 设备')).toBeInTheDocument()
    expect(document.querySelector('.ant-drawer')).not.toBeNull()
    expect(screen.getByRole('button', { name: /确\s*认\s*新\s*增/ })).toBeInTheDocument()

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
    // ISS-14(3) 含「未设日期」卡片；移除顶部提醒规则文案，「配置提醒规则」位于「刷新」按钮左侧
    expect(await screen.findByText('未设日期')).toBeInTheDocument()
    expect(screen.queryByText(/提醒规则：/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /新增设备/ })).not.toBeInTheDocument()
    const configBtn = screen.getByRole('button', { name: /配置提醒规则/ })
    const refreshBtn = screen.getByRole('button', { name: '刷新' })
    expect(configBtn.compareDocumentPosition(refreshBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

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

  it('ISS-27 / ISS-29：unset 设备禁标安排且按 planned_state 同构渲染，抽屉日志带分页参数，模板下载失败走 fetchBlob 提示', async () => {
    setTestNavigation({ pathname: '/quality/qc-equipment', search: 'tab=dashboard' })
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder),
      ...createQualityHandlers(recorder, {
        qcDashboardItems: [
          {
            ...DEFAULT_QC_DASHBOARD_ITEMS[0],
            due_state: 'unset',
            next_cal_date: null,
            days_remaining: null,
            planned_cal_date: '2026-05-01',
            planned_state: 'none',
            can_edit: true,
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

    // ISS-27：due_state=unset 且 planned_state=none 时渲染「未标记」并禁用「标记安排」
    expect(await screen.findByText('未标记')).toBeInTheDocument()
    const scheduleBtn = screen.getByRole('button', { name: /标记安排/ })
    expect(scheduleBtn).toBeDisabled()
    unmount()

    // ISS-29(2)：详情抽屉按默认 page=1&page_size=20 服务端分页请求审计与推送日志
    recorder.clear()
    const { unmount: unmountDrawer } = renderWithProviders(
      <EquipmentDetailDrawer equipmentId="qc-eq-1" onClose={() => {}} />,
    )
    await waitFor(() => {
      const auditReqs = recorder.byPath('/api/v1/quality/qc-equipment/audit-logs')
      const remReqs = recorder.byPath('/api/v1/quality/qc-equipment/reminders/logs')
      expect(auditReqs.length).toBeGreaterThanOrEqual(1)
      expect(auditReqs[0].searchParams.get('page')).toBe('1')
      expect(auditReqs[0].searchParams.get('page_size')).toBe('20')
      expect(remReqs.length).toBeGreaterThanOrEqual(1)
      expect(remReqs[0].searchParams.get('page_size')).toBe('20')
    })
    unmountDrawer()

    // ISS-29(3)：下载模板走 fetchBlob，后端 500 时优雅拦截而不跳转页面
    recorder.clear()
    server.use(
      mockHttpError(
        '/api/v1/quality/qc-equipment/template',
        500,
        { code: 500, message: '模板生成失败' },
        'get',
        recorder,
      ),
    )
    renderWithProviders(<BatchImportModal open onClose={() => {}} onImported={() => {}} />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /下载标准导入模板/ }))
    await waitFor(() => {
      expect(recorder.byPath('/api/v1/quality/qc-equipment/template').length).toBe(1)
    })
  })

  it('移动端视口（< 768px）下取消固定列、切换简洁分页并以全宽抽屉打开新增表单', async () => {
    const originalMatchMedia = window.matchMedia
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: (query: string) => ({
        matches: query.includes('max-width: 767px'),
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }),
    })

    try {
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

      renderWithProviders(<QcEquipmentPage />)

      expect((await screen.findAllByText('QC-011')).length).toBeGreaterThanOrEqual(1)
      // 移动端取消表格固定列且分页切为简洁模式
      await waitFor(() => {
        expect(document.querySelector('.ant-pagination-simple')).not.toBeNull()
        expect(document.querySelector('.ant-table-cell-fix-left')).toBeNull()
        expect(document.querySelector('.ant-table-cell-fix-right')).toBeNull()
      })

      const user = userEvent.setup()
      expect(screen.getByRole('button', { name: /刷\s*新/ })).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: /新增设备/ }))
      expect(await screen.findByText('新增 QC 设备')).toBeInTheDocument()
      expect(document.querySelector('.ant-drawer')).not.toBeNull()
    } finally {
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        value: originalMatchMedia,
      })
    }
  })

  it('批量删除：未勾选时隐藏，勾选后展示在批量导入右侧、退役行拦截、在用行确认后批量软删并刷新，无删除权限时不渲染', async () => {
    setTestNavigation({ pathname: '/quality/qc-equipment', search: 'qc_include_retired=true' })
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

    expect((await screen.findAllByText('QC-011')).length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('QC-099')).toBeInTheDocument()

    // 未勾选时不展示批量删除按钮（参考导出勾选按钮）
    const importBtn = await screen.findByRole('button', { name: /批量导入/ })
    expect(screen.queryByRole('button', { name: /批量删除/ })).not.toBeInTheDocument()

    const user = userEvent.setup()
    // 勾选退役设备 QC-099 后展示在批量导入右侧；点击批量删除触发前端前置拦截，不发请求
    const retiredRow = screen.getByText('QC-099').closest('tr')
    expect(retiredRow).not.toBeNull()
    const retiredCheckbox = retiredRow!.querySelector('input[type="checkbox"]') as HTMLInputElement
    await user.click(retiredCheckbox)
    const batchDeleteBtn = screen.getByRole('button', { name: /批量删除（1）/ })
    expect(
      importBtn.compareDocumentPosition(batchDeleteBtn) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    await user.click(batchDeleteBtn)
    expect(recorder.byPath('/api/v1/quality/qc-equipment/equipments/batch-delete')).toHaveLength(0)

    // 取消勾选退役设备，改勾选在用设备 QC-011，确认批量删除并触发 POST + 刷新列表
    await user.click(retiredCheckbox)
    const activeRow = screen.getByText('QC-011').closest('tr')
    expect(activeRow).not.toBeNull()
    const activeCheckbox = activeRow!.querySelector('input[type="checkbox"]') as HTMLInputElement
    await user.click(activeCheckbox)

    await user.click(screen.getByRole('button', { name: /批量删除（1）/ }))
    expect(
      (await screen.findAllByText('确认批量软删除已勾选的 1 台设备？')).length,
    ).toBeGreaterThanOrEqual(1)
    await user.click(await screen.findByRole('button', { name: '确认批量删除' }))

    await waitFor(() => {
      expect(recorder.byPath('/api/v1/quality/qc-equipment/equipments/batch-delete')).toHaveLength(1)
    })
    await waitFor(() => {
      expect(screen.queryByText('QC-011')).not.toBeInTheDocument()
    })
    // 删除后勾选清空，批量删除按钮随之隐藏
    expect(screen.queryByRole('button', { name: /批量删除/ })).not.toBeInTheDocument()

    unmount()

    // 无 quality:qc-equipment:delete 权限时，即使勾选设备也不渲染批量删除按钮
    recorder.clear()
    setTestNavigation({ pathname: '/quality/qc-equipment', search: '' })
    server.use(
      ...createSharedAuthHandlers(recorder, {
        isSuperuser: false,
        permissions: ['quality:qc-equipment:read', 'quality:qc-equipment:import'],
      }),
      ...createQualityHandlers(recorder),
      mockTypedGet(
        '/api/v1/hr/directory/departments',
        () => ({ code: 200, message: 'success', data: { items: [] } }),
        recorder,
      ),
    )

    renderWithProviders(<QcEquipmentPage />)
    expect((await screen.findAllByText('QC-011')).length).toBeGreaterThanOrEqual(1)
    expect(await screen.findByRole('button', { name: /批量导入/ })).toBeInTheDocument()
    const noPermRow = screen.getByText('QC-011').closest('tr')
    expect(noPermRow).not.toBeNull()
    await user.click(noPermRow!.querySelector('input[type="checkbox"]') as HTMLInputElement)
    expect(screen.queryByRole('button', { name: /批量删除/ })).not.toBeInTheDocument()
  })

  it('ISS-31 / ISS-32：详情抽屉重开拉取最新数据，导出完成后主动失效并刷新审计日志且按任务去重', async () => {
    setTestNavigation({ pathname: '/quality/qc-equipment', search: '' })
    const recorder = createRequestRecorder()
    let detailVersion = 1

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
      mockTypedGet(
        '/api/v1/quality/qc-equipment/equipments/{equipment_id}',
        () => ({
          code: 200,
          message: 'success',
          data: {
            ...DEFAULT_QC_EQUIPMENTS[0],
            name: detailVersion === 1 ? '赛多利斯分析天平' : '赛多利斯分析天平（已校准更新）',
          },
        }),
        recorder,
      ),
    )

    // ISS-31：同一 QueryClient 内先打开详情 -> 关闭并更新后端数据 -> 再次打开抽屉必须重拉并展示最新值
    function DrawerToggleHarness() {
      const [eqId, setEqId] = useState<string | null>('qc-eq-1')
      return (
        <div>
          <button type="button" onClick={() => setEqId(eqId ? null : 'qc-eq-1')}>
            切换抽屉
          </button>
          <EquipmentDetailDrawer equipmentId={eqId} onClose={() => setEqId(null)} />
        </div>
      )
    }

    const { unmount } = renderWithProviders(<DrawerToggleHarness />)
    expect(await screen.findByText('QC-011 · 赛多利斯分析天平')).toBeInTheDocument()
    const firstDetailCount = recorder.byPath('/api/v1/quality/qc-equipment/equipments/qc-eq-1').length
    expect(firstDetailCount).toBeGreaterThanOrEqual(1)

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: '切换抽屉' }))
    detailVersion = 2
    await user.click(screen.getByRole('button', { name: '切换抽屉' }))

    expect(await screen.findByText('QC-011 · 赛多利斯分析天平（已校准更新）')).toBeInTheDocument()
    expect(
      recorder.byPath('/api/v1/quality/qc-equipment/equipments/qc-eq-1').length,
    ).toBeGreaterThan(firstDetailCount)
    unmount()

    // ISS-32：台账导出轮询进入完成态（completed -> done）后主动失效并重拉已挂载的审计日志且不重复刷新
    recorder.clear()
    renderWithProviders(
      <>
        <EquipmentLedgerTab />
        <AuditAndPushLogsTab />
      </>,
    )

    expect((await screen.findAllByText('QC-011')).length).toBeGreaterThanOrEqual(1)
    await waitFor(() => {
      expect(recorder.byPath('/api/v1/quality/qc-equipment/audit-logs').length).toBeGreaterThanOrEqual(1)
    })
    const auditCountBeforeExport = recorder.byPath('/api/v1/quality/qc-equipment/audit-logs').length

    await user.click(await screen.findByRole('button', { name: /导出当前筛选/ }))
    await waitFor(() => {
      expect(recorder.byPath('/api/v1/quality/qc-equipment/exports/exp-1').length).toBeGreaterThanOrEqual(1)
      expect(recorder.byPath('/api/v1/quality/qc-equipment/audit-logs').length).toBe(
        auditCountBeforeExport + 1,
      )
    })
  })

  it('ISS-33：新建免外校设备提交时清零默认周期与外校字段，编辑态切免校继续省略外校字段保护历史轨迹', async () => {
    setTestNavigation({ pathname: '/quality/qc-equipment', search: '' })
    const recorder = createRequestRecorder()
    let capturedCreateBody: Record<string, unknown> | null = null
    let capturedUpdateBody: Record<string, unknown> | null = null

    server.use(
      ...createSharedAuthHandlers(recorder),
      ...createQualityHandlers(recorder),
      mockTypedGet(
        '/api/v1/hr/directory/departments',
        () => ({ code: 200, message: 'success', data: { items: [] } }),
        recorder,
      ),
      mockTypedPost(
        '/api/v1/quality/qc-equipment/equipments',
        async ({ request }) => {
          capturedCreateBody = (await request.json()) as Record<string, unknown>
          return {
            code: 200,
            message: 'success',
            data: {
              ...DEFAULT_QC_EQUIPMENTS[0],
              id: 'qc-eq-new',
              equipment_code: 'QC-NOEXT-01',
              name: '免外校测试仪',
              need_ext_calibration: false,
              is_ext_physical_send: false,
              ext_cal_cycle_months: null,
            },
          }
        },
        recorder,
      ),
      mockTypedPut(
        '/api/v1/quality/qc-equipment/equipments/{equipment_id}',
        async ({ request }) => {
          capturedUpdateBody = (await request.json()) as Record<string, unknown>
          return {
            code: 200,
            message: 'success',
            data: {
              ...DEFAULT_QC_EQUIPMENTS[0],
              need_ext_calibration: false,
            },
          }
        },
        recorder,
      ),
    )

    const user = userEvent.setup()
    const onCreateSuccess = vi.fn()
    const { unmount } = renderWithProviders(
      <EquipmentFormModal open editingItem={null} onClose={() => {}} onSuccess={onCreateSuccess} />,
    )

    await user.type(await screen.findByLabelText('设备编号'), 'QC-NOEXT-01')
    await user.type(screen.getByLabelText('设备名称'), '免外校测试仪')
    await user.click(screen.getByLabelText('是否需要外部校准'))
    await user.click(screen.getByRole('button', { name: /确\s*认\s*新\s*增/ }))

    await waitFor(() => {
      expect(onCreateSuccess).toHaveBeenCalledTimes(1)
    })
    expect(capturedCreateBody).not.toBeNull()
    expect(capturedCreateBody!.need_ext_calibration).toBe(false)
    expect(capturedCreateBody!.is_ext_physical_send).toBe(false)
    expect(capturedCreateBody!.ext_cal_cycle_months).toBeNull()
    expect(capturedCreateBody!.last_ext_cal_date).toBeNull()
    expect(capturedCreateBody!.next_ext_cal_date).toBeNull()
    expect(capturedCreateBody!.ext_cal_agency).toBeNull()
    expect(capturedCreateBody!.ext_cal_basis).toBeNull()
    expect(capturedCreateBody!.ext_cal_params).toBeNull()
    unmount()

    // 编辑态切为免外校时继续省略外校明细字段，保留 ISS-05 历史校准轨迹
    const onEditSuccess = vi.fn()
    renderWithProviders(
      <EquipmentFormModal
        open
        editingItem={DEFAULT_QC_EQUIPMENTS[0]}
        onClose={() => {}}
        onSuccess={onEditSuccess}
      />,
    )

    await user.click(await screen.findByLabelText('是否需要外部校准'))
    await user.click(screen.getByRole('button', { name: /保\s*存\s*修\s*改/ }))

    await waitFor(() => {
      expect(onEditSuccess).toHaveBeenCalledTimes(1)
    })
    expect(capturedUpdateBody).not.toBeNull()
    expect(capturedUpdateBody!.need_ext_calibration).toBe(false)
    expect('ext_cal_cycle_months' in capturedUpdateBody!).toBe(false)
    expect('last_ext_cal_date' in capturedUpdateBody!).toBe(false)
    expect('next_ext_cal_date' in capturedUpdateBody!).toBe(false)
  })

  it('ISS-34：推送与审计页签搜索框具备 300ms 防抖，回车立即查询', async () => {
    setTestNavigation({ pathname: '/quality/qc-equipment', search: '' })
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder),
      ...createQualityHandlers(recorder),
    )

    renderWithProviders(<AuditAndPushLogsTab />)

    await waitFor(() => {
      expect(recorder.byPath('/api/v1/quality/qc-equipment/reminders/logs').length).toBe(1)
    })

    const searchInput = screen.getByPlaceholderText('搜索设备编号 / 名称 / 接收人')
    fireEvent.change(searchInput, { target: { value: 'Q' } })
    fireEvent.change(searchInput, { target: { value: 'QC' } })
    fireEvent.change(searchInput, { target: { value: 'QC-011' } })

    // 连续键入尚未到 300ms 时不发中间请求
    expect(recorder.byPath('/api/v1/quality/qc-equipment/reminders/logs').length).toBe(1)

    // 300ms 后仅发一次最终关键字查询
    await waitFor(() => {
      const reqs = recorder.byPath('/api/v1/quality/qc-equipment/reminders/logs')
      expect(reqs.length).toBe(2)
      expect(reqs[1].searchParams.get('keyword')).toBe('QC-011')
    })

    // 再次修改并按回车立即触发搜索（无需等 300ms）
    fireEvent.change(searchInput, { target: { value: 'QC-099' } })
    fireEvent.keyDown(searchInput, { key: 'Enter', code: 'Enter', keyCode: 13 })
    await waitFor(() => {
      const reqs = recorder.byPath('/api/v1/quality/qc-equipment/reminders/logs')
      expect(reqs.some((r) => r.searchParams.get('keyword') === 'QC-099')).toBe(true)
    })
  })
})
