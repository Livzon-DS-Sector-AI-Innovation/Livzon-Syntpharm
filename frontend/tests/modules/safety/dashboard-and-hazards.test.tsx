import { beforeEach, describe, expect, it } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import SafetyPage from '@/app/(dashboard)/safety/page'
import HazardLedgerRoutePage from '@/app/(dashboard)/safety/hazard-ledger/page'
import HazardDetailRoutePage from '@/app/(dashboard)/safety/hazard/[id]/page'
import SafetyDashboard from '@/components/safety/SafetyDashboard'
import {
  fetchHazardStats,
  getDepartmentLeader,
  getDepartmentSafetyOfficer,
  getExpiringCertificates,
  getHazard,
  getHazards,
} from '@/actions/safety'
import { fetchHazardCategories, invalidateHazardCategoryCache } from '@/lib/api/client/safety'
import { useHazardStore } from '@/stores/safety'
import { server } from '../../mocks/server'
import {
  buildDailyRiskReport,
  buildHazardCategory,
  buildHazardReport,
  buildHazardStats,
  buildSpecialOperationReport,
  buildTrainingRecord,
  createSafetyHandlers,
} from '../../mocks/handlers/safety'
import { createRequestRecorder, mockHttpError } from '../../utils/typed-msw'
import { renderWithProviders } from '../../utils/render'
import { setTestNavigation } from '../../setup'

describe('safety 总览与隐患台账/详情数据接线（#127 / TC-012 起源失效模式）', () => {
  beforeEach(() => {
    invalidateHazardCategoryCache()
    useHazardStore.setState({ queryParams: { page: 1, page_size: 20 } })
  })

  it('SafetyPage (RSC)：并发调用 4 个只读 Server Action 并通过 fetch 接缝传递准确 query 参数', async () => {
    const recorder = createRequestRecorder()
    const nowIso = new Date().toISOString()
    server.use(
      ...createSafetyHandlers(recorder, {
        hazards: [
          buildHazardReport({ id: 'h-1', status: 'in_progress' }),
          buildHazardReport({ id: 'h-2', status: 'closed' }),
        ],
        expiringCertificates: [
          buildTrainingRecord({ id: 'c-1', employee_name: '陈焊工', certificate_no: 'CERT-01' }),
        ],
        specialOperationReports: [
          buildSpecialOperationReport({
            id: 'so-1',
            planned_start_time: nowIso,
            work_description: '主蒸汽管线动火作业',
          }),
        ],
        dailyRiskReports: [
          buildDailyRiskReport({
            id: 'dr-1',
            operation_description: '反应釜氮气置换清釜',
          }),
        ],
      }),
    )

    const ui = await SafetyPage()
    renderWithProviders(ui)

    expect(await screen.findByText('安全管理总览')).toBeInTheDocument()

    // 校验 4 条 Server Action 均穿透到唯一 MSW fetch 接缝且参数准确
    const hazardReqs = recorder.byPath('/api/v1/safety/hazards')
    expect(hazardReqs).toHaveLength(1)
    expect(hazardReqs[0].searchParams.get('page_size')).toBe('200')

    expect(recorder.byPath('/api/v1/safety/training-certificates/expiring')).toHaveLength(1)

    const specialOpReqs = recorder.byPath('/api/v1/safety/special-operation-reports')
    expect(specialOpReqs).toHaveLength(1)
    expect(specialOpReqs[0].searchParams.get('page_size')).toBe('50')

    const dailyRiskReqs = recorder.byPath('/api/v1/safety/daily-risk-reports')
    expect(dailyRiskReqs).toHaveLength(1)
    expect(dailyRiskReqs[0].searchParams.get('page_size')).toBe('50')
    expect(dailyRiskReqs[0].searchParams.get('report_date')).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('SafetyPage (RSC)：主隐患接口 500 时向上抛错，不静默返回空面板', async () => {
    const recorder = createRequestRecorder()
    server.use(...createSafetyHandlers(recorder))
    server.use(mockHttpError('/api/v1/safety/hazards', 500, { code: 500, message: '隐患服务异常' }, 'get', recorder))

    await expect(SafetyPage()).rejects.toThrow()
    expect(recorder.byPath('/api/v1/safety/hazards')).toHaveLength(1)
  })

  it('SafetyDashboard (Render Entry)：渲染未关闭隐患 KPI、即将到期证书横幅与今日关键风险作业', async () => {
    const user = userEvent.setup()
    const nowMs = Date.parse('2026-12-22T08:00:00Z')
    renderWithProviders(
      <SafetyDashboard
        data={{
          openHazardCount: 7,
          expiringCerts: [
            buildTrainingRecord({
              id: 'c-1',
              employee_name: '陈焊工',
              certificate_no: 'CERT-901',
              certificate_expiry: '2026-12-26T00:00:00Z',
            }),
          ],
          certificatesUnavailable: false,
          todaySpecialOps: [
            buildSpecialOperationReport({
              id: 'so-1',
              operation_type: 'hot_work',
              location: '管廊三区',
              department: '维修车间',
              work_leader_name: '沈师傅',
            }),
          ],
          specialOpsUnavailable: false,
          todayDailyRisks: [
            buildDailyRiskReport({
              id: 'dr-1',
              operation_description: '离心机清釜作业',
              location: '一车间洁净区',
              department: '一车间',
              responsible_person: '蒋主管',
            }),
          ],
          dailyRisksUnavailable: false,
          nowMs,
        }}
      />,
    )

    expect(screen.getByText('7')).toBeInTheDocument()
    expect(screen.getByText('1 个培训证书即将到期，点击查看详情')).toBeInTheDocument()
    expect(screen.getByText('动火作业')).toBeInTheDocument()
    expect(screen.getByText('离心机清釜作业')).toBeInTheDocument()
    expect(screen.getByText('2 项')).toBeInTheDocument()

    await user.click(screen.getByText('1 个培训证书即将到期，点击查看详情'))
    expect(await screen.findByText('CERT-901')).toBeInTheDocument()
    expect(screen.getByText('陈焊工')).toBeInTheDocument()
  })

  it('SafetyDashboard (Render Entry)：部分接口不可用时展示 DataUnavailable，无风险作业时展示空态', () => {
    const { rerender } = renderWithProviders(
      <SafetyDashboard
        data={{
          openHazardCount: 0,
          expiringCerts: [],
          certificatesUnavailable: true,
          todaySpecialOps: [],
          specialOpsUnavailable: true,
          todayDailyRisks: [],
          dailyRisksUnavailable: false,
          nowMs: Date.now(),
        }}
      />,
    )

    expect(screen.getByText('数据暂时不可用')).toBeInTheDocument()

    rerender(
      <SafetyDashboard
        data={{
          openHazardCount: 0,
          expiringCerts: [],
          certificatesUnavailable: false,
          todaySpecialOps: [],
          specialOpsUnavailable: false,
          todayDailyRisks: [],
          dailyRisksUnavailable: false,
          nowMs: Date.now(),
        }}
      />,
    )

    expect(screen.getByText('今日暂无风险作业')).toBeInTheDocument()
  })

  it('HazardLedgerPage (/safety/hazard-ledger)：通过 Server Action 加载隐患列表、全局统计与类别字典，支持搜索传参', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createSafetyHandlers(recorder, {
        hazards: [
          buildHazardReport({
            id: 'haz-101',
            hazard_no: 'HZ-2026-101',
            description: '反应釜安全阀铅封松动',
            department: '合成二车间',
          }),
        ],
        hazardsTotal: 1,
        hazardStats: buildHazardStats({ total: 12, pending: 3, in_progress: 4, overdue: 1 }),
        hazardCategories: [buildHazardCategory({ id: 'cat-1', name: '压力容器' })],
      }),
    )

    renderWithProviders(<HazardLedgerRoutePage />)

    expect(await screen.findByText('反应釜安全阀铅封松动')).toBeInTheDocument()
    expect(screen.getByText('合成二车间')).toBeInTheDocument()
    expect(screen.getByText('共 1 条')).toBeInTheDocument()

    await waitFor(() => {
      expect(recorder.byPath('/api/v1/safety/hazards').length).toBeGreaterThanOrEqual(1)
      expect(recorder.byPath('/api/v1/safety/hazards/stats').length).toBeGreaterThanOrEqual(1)
      expect(recorder.byPath('/api/v1/safety/hazard-categories').length).toBeGreaterThanOrEqual(1)
    })

    // 搜索关键词透传 keyword query 参数
    const searchInput = screen.getByPlaceholderText('搜索隐患编号/描述')
    await user.type(searchInput, '安全阀{enter}')

    await waitFor(() => {
      const matched = recorder
        .byPath('/api/v1/safety/hazards')
        .some((r) => r.searchParams.get('keyword') === '安全阀')
      expect(matched).toBe(true)
    })
  })

  it('HazardLedgerPage：空列表时渲染表格空态，Server Action 后端 500 时抛错', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSafetyHandlers(recorder, {
        hazards: [],
        hazardsTotal: 0,
        hazardStats: buildHazardStats({ total: 0, pending: 0, in_progress: 0, closed: 0, overdue: 0 }),
      }),
    )

    renderWithProviders(<HazardLedgerRoutePage />)

    await waitFor(() => {
      expect(recorder.byPath('/api/v1/safety/hazards').length).toBeGreaterThanOrEqual(1)
    })
    expect((await screen.findAllByText('暂无数据')).length).toBeGreaterThanOrEqual(1)

    // Function Entry：确认底层 Server Action 在 500 时抛错而非吞错
    server.use(mockHttpError('/api/v1/safety/hazards', 500, { code: 500, message: '内部错误' }))
    server.use(mockHttpError('/api/v1/safety/hazards/stats', 500, { code: 500, message: '统计异常' }))
    await expect(getHazards({ page: 1, page_size: 20 })).rejects.toThrow()
    await expect(fetchHazardStats()).rejects.toThrow()
    expect(await fetchHazardCategories(true)).toEqual([buildHazardCategory()])
  })

  it('HazardDetailPage (/safety/hazard/[id])：按动态路由 id 加载隐患详情，并回退查询部门分管安全员', async () => {
    const recorder = createRequestRecorder()
    setTestNavigation({ pathname: '/safety/hazard/haz-202', params: { id: 'haz-202' } })
    server.use(
      ...createSafetyHandlers(recorder, {
        hazardDetail: buildHazardReport({
          id: 'haz-202',
          hazard_no: 'HZ-2026-202',
          description: '配电室绝缘垫老化破损',
          department: '动力车间',
          safety_officer_id: null,
          safety_officer_name: null,
          rectification_reply: '已更换全新耐压绝缘胶垫',
        }),
        departmentSafetyOfficer: {
          department: '动力车间',
          safety_officer_id: 'user-off-2',
          safety_officer_name: '赵分管安全员',
        },
        departmentLeader: {
          department: '动力车间',
          leader_id: 'user-lead-2',
          leader_name: '周动力主任',
        },
      }),
    )

    renderWithProviders(<HazardDetailRoutePage />)

    expect(await screen.findByText('配电室绝缘垫老化破损')).toBeInTheDocument()
    expect(screen.getByText('已更换全新耐压绝缘胶垫')).toBeInTheDocument()
    expect(await screen.findByText('赵分管安全员')).toBeInTheDocument()

    expect(recorder.byPath('/api/v1/safety/hazards/haz-202')).toHaveLength(1)
    const officerReqs = recorder.byPath('/api/v1/safety/hazards/department-safety-officer')
    expect(officerReqs).toHaveLength(1)
    expect(officerReqs[0].searchParams.get('department_name')).toBe('动力车间')

    // Function Entry：验证其他只读 Server Action 的路径、参数与信封解包
    const leader = await getDepartmentLeader('动力车间')
    expect(leader.leader_name).toBe('周动力主任')
    const officer = await getDepartmentSafetyOfficer('动力车间')
    expect(officer.safety_officer_name).toBe('赵分管安全员')
    const detail = await getHazard('haz-202')
    expect(detail.hazard_no).toBe('HZ-2026-202')
    const expiring = await getExpiringCertificates()
    expect(expiring.data).toHaveLength(1)
  })
})
