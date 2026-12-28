import { beforeEach, describe, expect, it } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import EquipmentLedgerPage from '@/app/(dashboard)/safety/risk-grading/equipment-ledger/page'
import WorkActivityLedgerPage from '@/app/(dashboard)/safety/risk-grading/work-activity-ledger/page'
import RiskReportingPage from '@/app/(dashboard)/safety/risk-reporting/page'
import SpecialOpsPage from '@/app/(dashboard)/safety/special-ops/page'
import SpecialOpsPersonnelPage from '@/app/(dashboard)/safety/special-ops/personnel/page'
import SpecialOpsManagement from '@/components/safety/SpecialOpsManagement'
import {
  getDailyRiskReport,
  getDailyRiskReports,
  getHazardRiskOptions,
  getPermit,
  getPermitList,
  getPersonnel,
  getPersonnelList,
  getSpecialOperationLedger,
  getSpecialOperationLedgerStats,
} from '@/actions/safety'
import {
  fetchEquipmentFacilityHazards,
  fetchRiskGradingOptions,
  fetchWorkActivityHazards,
} from '@/lib/api/client/risk-grading'
import { useDailyRiskReportStore, useSpecialOpsPersonnelStore } from '@/stores/safety'
import { server } from '../../mocks/server'
import {
  buildDailyRiskReport,
  buildEquipmentFacilityHazard,
  buildSpecialOperationPermit,
  buildSpecialOperationPersonnel,
  buildSpecialOperationReport,
  buildWorkActivityHazard,
  createSafetyHandlers,
} from '../../mocks/handlers/safety'
import { createRequestRecorder, mockHttpError } from '../../utils/typed-msw'
import { renderWithProviders } from '../../utils/render'

describe('safety 风险分级台账、风险作业报备与特殊作业数据接线（#127）', () => {
  beforeEach(() => {
    useDailyRiskReportStore.setState({ queryParams: { page: 1, page_size: 20 } })
    useSpecialOpsPersonnelStore.setState({ queryParams: { page: 1, page_size: 20 } })
  })

  it('EquipmentLedgerPage (/safety/risk-grading/equipment-ledger)：加载设备设施危险源与字典，支持搜索传参与空态', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createSafetyHandlers(recorder, {
        equipmentFacilityHazards: [
          buildEquipmentFacilityHazard({
            id: 'efh-11',
            equipment_facility_tag: 'R-205 高压加氢釜',
            inspection_item: '爆破片压力表校验',
          }),
        ],
        equipmentFacilityHazardsTotal: 1,
      }),
    )

    const { unmount } = renderWithProviders(<EquipmentLedgerPage />)

    expect(await screen.findByText('R-205 高压加氢釜')).toBeInTheDocument()
    expect(screen.getByText('爆破片压力表校验')).toBeInTheDocument()
    expect(screen.getByText('定期校验与巡检')).toBeInTheDocument()
    expect(screen.getByText('共 1 条')).toBeInTheDocument()

    expect(recorder.byPath('/api/v1/safety/equipment-facility-hazards').length).toBeGreaterThanOrEqual(1)
    expect(recorder.byPath('/api/v1/safety/enums/risk-grading').length).toBeGreaterThanOrEqual(1)
    expect(recorder.byPath('/api/v1/hr/directory/departments').length).toBeGreaterThanOrEqual(1)

    const searchInput = screen.getByPlaceholderText('搜索设备设施/位号、检查项目、检查标准等')
    await user.type(searchInput, 'R-205{enter}')

    await waitFor(() => {
      expect(
        recorder
          .byPath('/api/v1/safety/equipment-facility-hazards')
          .some((r) => r.searchParams.get('keyword') === 'R-205'),
      ).toBe(true)
    })

    unmount()

    // 空态
    server.use(
      ...createSafetyHandlers(recorder, {
        equipmentFacilityHazards: [],
        equipmentFacilityHazardsTotal: 0,
      }),
    )
    renderWithProviders(<EquipmentLedgerPage />)
    expect(await screen.findByText('暂无设备设施危险源台账记录')).toBeInTheDocument()

    // Function Entry：500 错误抛错
    server.use(
      mockHttpError('/api/v1/safety/equipment-facility-hazards', 500, {
        code: 500,
        message: '设备危险源异常',
      }),
    )
    server.use(
      mockHttpError('/api/v1/safety/enums/risk-grading', 500, {
        code: 500,
        message: '字典异常',
      }),
    )
    await expect(fetchEquipmentFacilityHazards({ page: 1, page_size: 20 })).rejects.toThrow()
    await expect(fetchRiskGradingOptions()).rejects.toThrow()
  })

  it('WorkActivityLedgerPage (/safety/risk-grading/work-activity-ledger)：加载作业活动危险源、映射字典并覆盖空态与 500', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createSafetyHandlers(recorder, {
        workActivityHazards: [
          buildWorkActivityHazard({
            id: 'wah-11',
            position_location: '202车间结晶岗',
            hazard_name_or_event: '丙酮溶剂挥发积聚',
            risk_value_d: '270',
          }),
        ],
        workActivityHazardsTotal: 1,
      }),
    )

    const { unmount } = renderWithProviders(<WorkActivityLedgerPage />)

    expect(await screen.findByText('202车间结晶岗')).toBeInTheDocument()
    expect(screen.getByText('丙酮溶剂挥发积聚')).toBeInTheDocument()
    expect(screen.getByText('工程技术措施；个体防护措施')).toBeInTheDocument()

    const searchInput = screen.getByPlaceholderText('搜索岗位/地点、区域/活动、危险源名称等')
    await user.type(searchInput, '丙酮{enter}')

    await waitFor(() => {
      expect(
        recorder
          .byPath('/api/v1/safety/work-activity-hazards')
          .some((r) => r.searchParams.get('keyword') === '丙酮'),
      ).toBe(true)
    })

    unmount()

    // 空态
    server.use(
      ...createSafetyHandlers(recorder, {
        workActivityHazards: [],
        workActivityHazardsTotal: 0,
      }),
    )
    renderWithProviders(<WorkActivityLedgerPage />)
    expect(await screen.findByText('暂无作业活动危险源台账记录')).toBeInTheDocument()

    // Function Entry：500 错误抛错
    server.use(
      mockHttpError('/api/v1/safety/work-activity-hazards', 500, {
        code: 500,
        message: '作业活动危险源异常',
      }),
    )
    await expect(fetchWorkActivityHazards({ page: 1, page_size: 20 })).rejects.toThrow()
  })

  it('RiskReportingPage (/safety/risk-reporting)：加载每日风险作业报备、支持搜索传参与空态', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createSafetyHandlers(recorder, {
        dailyRiskReports: [
          buildDailyRiskReport({
            id: 'drr-21',
            report_no: 'DRR-2026-021',
            operation_description: '甲苯储罐切水与盲板拆装',
            responsible_person: '宋班长',
          }),
        ],
        dailyRiskReportsTotal: 1,
      }),
    )

    const { unmount } = renderWithProviders(<RiskReportingPage />)

    expect(screen.getByText('关键风险作业报备')).toBeInTheDocument()
    expect(await screen.findByText('DRR-2026-021')).toBeInTheDocument()
    expect(screen.getByText('甲苯储罐切水与盲板拆装')).toBeInTheDocument()

    const searchInput = screen.getByPlaceholderText('搜索报备编号/作业描述/部门')
    await user.type(searchInput, '盲板{enter}')

    await waitFor(() => {
      expect(
        recorder
          .byPath('/api/v1/safety/daily-risk-reports')
          .some((r) => r.searchParams.get('keyword') === '盲板'),
      ).toBe(true)
    })

    unmount()

    // 空态与 Function Entry
    server.use(...createSafetyHandlers(recorder, { dailyRiskReports: [], dailyRiskReportsTotal: 0 }))
    renderWithProviders(<RiskReportingPage />)
    expect((await screen.findAllByText('暂无数据')).length).toBeGreaterThanOrEqual(1)

    expect((await getDailyRiskReport('drr-21')).data?.report_no).toBe('DRR-2026-001')
    expect((await getHazardRiskOptions()).data).toHaveLength(1)
    server.use(mockHttpError('/api/v1/safety/daily-risk-reports', 500, { code: 500, message: '报备异常' }))
    expect((await getDailyRiskReports()).code).toBe(500)
  })

  it('SpecialOpsPage (/safety/special-ops)：RSC 预取统计 + SpecialOpsManagement 加载报备列表与重取统计', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSafetyHandlers(recorder, {
        specialOperationLedgerStats: [
          { operation_type: 'hot_work', count: 9, critical_count: 3 },
        ],
        specialOperationReports: [
          buildSpecialOperationReport({
            id: 'sor-31',
            report_no: 'SOR-2026-031',
            work_description: '锅炉房二号蒸汽主管焊接',
            location: '锅炉房东侧',
          }),
        ],
        specialOperationReportsTotal: 1,
      }),
    )

    // RSC Function Entry：SpecialOpsPage 预取台账统计
    const pageUi = await SpecialOpsPage()
    const { unmount } = renderWithProviders(pageUi)
    expect(screen.getByRole('heading', { name: '特殊作业' })).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/safety/special-operation-ledger/stats')).toHaveLength(1)
    unmount()

    // Render Entry：无 initialStats 时客户端补拉统计并拉取特殊作业列表
    renderWithProviders(<SpecialOpsManagement />)
    expect(await screen.findByText('SOR-2026-031')).toBeInTheDocument()
    expect(screen.getByText('锅炉房二号蒸汽主管焊接')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/safety/special-operation-reports').length).toBeGreaterThanOrEqual(1)

    // Function Entry：台账与统计接口
    expect((await getSpecialOperationLedger({ page: 1, page_size: 20 })).data?.[0]?.report_no).toBe(
      'SOR-2026-031',
    )
    expect((await getSpecialOperationLedgerStats()).data?.[0]?.count).toBe(9)
  })

  it('SpecialOpsPersonnelPage (/safety/special-ops/personnel)：加载作业人员资质表、支持搜索并覆盖空态与许可证 Function Entry', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createSafetyHandlers(recorder, {
        specialOperationPersonnel: [
          buildSpecialOperationPersonnel({
            id: 'sop-41',
            personnel_no: 'SP-041',
            name: '韩电工',
            certificate_number: 'TZ-2026-041',
          }),
        ],
        specialOperationPersonnelTotal: 1,
        specialOperationPermits: [
          buildSpecialOperationPermit({ id: 'prm-41', permit_no: 'PRM-2026-041' }),
        ],
      }),
    )

    const { unmount } = renderWithProviders(<SpecialOpsPersonnelPage />)

    expect(screen.getByRole('heading', { name: '作业人员' })).toBeInTheDocument()
    expect(await screen.findByText('SP-041')).toBeInTheDocument()
    expect(screen.getByText('韩电工')).toBeInTheDocument()
    expect(screen.getByText('TZ-2026-041')).toBeInTheDocument()

    const searchInput = screen.getByPlaceholderText('搜索人员编号/姓名')
    await user.type(searchInput, '韩电工{enter}')

    await waitFor(() => {
      expect(
        recorder
          .byPath('/api/v1/safety/special-operation-personnel')
          .some((r) => r.searchParams.get('keyword') === '韩电工'),
      ).toBe(true)
    })

    // Function Entry：人员详情与作业票接口
    expect((await getPersonnel('sop-41')).data?.personnel_no).toBe('SP-041')
    expect((await getPermitList()).data?.[0]?.permit_no).toBe('PRM-2026-041')
    expect((await getPermit('prm-41')).data?.permit_no).toBe('PRM-2026-041')

    unmount()

    // 空态与 500 抛错
    server.use(
      ...createSafetyHandlers(recorder, {
        specialOperationPersonnel: [],
        specialOperationPersonnelTotal: 0,
      }),
    )
    renderWithProviders(<SpecialOpsPersonnelPage />)
    expect((await screen.findAllByText('暂无数据')).length).toBeGreaterThanOrEqual(1)

    server.use(
      mockHttpError('/api/v1/safety/special-operation-personnel', 500, {
        code: 500,
        message: '资质服务异常',
      }),
    )
    await expect(getPersonnelList()).rejects.toThrow()
  })
})
