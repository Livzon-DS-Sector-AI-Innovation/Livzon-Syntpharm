import { describe, expect, it } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import OnboardingPage from '@/app/(dashboard)/hr/onboarding/page'
import OffboardingPage from '@/app/(dashboard)/hr/offboarding/page'
import RecruitmentPage from '@/app/(dashboard)/hr/recruitment/page'
import CandidateDetailPage from '@/app/(dashboard)/hr/recruitment/[id]/page'
import {
  fetchCandidateById,
  fetchCandidates,
  fetchDepartureRecords,
  fetchOnboardingRecords,
} from '@/actions/hr'
import { server } from '../../mocks/server'
import { createSharedAuthHandlers } from '../../mocks/handlers/shared'
import {
  buildCandidate,
  buildDepartureRecord,
  buildOnboardingRecord,
  createHrHandlers,
} from '../../mocks/handlers/hr'
import { createRequestRecorder, mockHttpError } from '../../utils/typed-msw'
import { renderWithProviders } from '../../utils/render'

describe('hr 入职、离职与招聘双波数据接线（#128 / TC-013）', () => {
  it('OnboardingPage (/hr/onboarding)：Wave 1 服务端初屏 + Wave 2 客户端重取与部门筛选 + 空态与错误态', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createHrHandlers(recorder, {
        onboardingRecords: [
          buildOnboardingRecord({
            id: 'onb-w1',
            serial_no: 'RZ-2026-001',
            name: '初屏赵入职',
            department_level1: '质量保证部',
          }),
        ],
        onboardingTotal: 1,
      }),
    )

    // Wave 1：RSC 取数
    const ui = await OnboardingPage()
    const wave1Reqs = recorder.byPath('/api/v1/hr/onboarding-records')
    expect(wave1Reqs).toHaveLength(1)
    expect(wave1Reqs[0].searchParams.get('page')).toBe('1')
    expect(wave1Reqs[0].searchParams.get('page_size')).toBe('20')

    // 切换响应，验证 Wave 2 客户端 React Query 挂载重取
    server.use(
      ...createHrHandlers(recorder, {
        onboardingRecords: [
          buildOnboardingRecord({
            id: 'onb-w2',
            serial_no: 'RZ-2026-009',
            name: '重取钱新进',
            department_level1: '研发中心',
          }),
        ],
        onboardingTotal: 3,
      }),
    )

    const { unmount } = renderWithProviders(ui)
    expect(await screen.findByText('重取钱新进')).toBeInTheDocument()
    expect(screen.getByText('RZ-2026-009')).toBeInTheDocument()
    expect(screen.getAllByText('共 3 条').length).toBeGreaterThanOrEqual(1)

    // 部门筛选触发带 department 参数的新一轮请求，并验证空态
    server.use(
      ...createHrHandlers(recorder, {
        onboardingRecords: [],
        onboardingTotal: 0,
      }),
    )
    const deptInput = screen.getByPlaceholderText('一级或二级部门筛选')
    await user.type(deptInput, '研发中心')

    await waitFor(() => {
      const filteredReqs = recorder
        .byPath('/api/v1/hr/onboarding-records')
        .filter((r) => r.searchParams.get('department') === '研发中心')
      expect(filteredReqs.length).toBeGreaterThanOrEqual(1)
    })
    expect((await screen.findAllByText('暂无数据')).length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('共 0 条')).toBeInTheDocument()

    unmount()

    // Function Entry：Wave 1 服务端 500 必须抛错，不静默吞掉
    server.use(mockHttpError('/api/v1/hr/onboarding-records', 500))
    await expect(fetchOnboardingRecords({ page: 1, page_size: 20 })).rejects.toThrow()
  })

  it('OffboardingPage (/hr/offboarding)：Wave 1 服务端初屏 + Wave 2 客户端重取与部门筛选 + 空态与错误态', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder, {
        permissions: ['hr:departure-records:read', 'hr:offboarding:read', 'hr:offboarding:self'],
      }),
      ...createHrHandlers(recorder, {
        departureRecords: [
          buildDepartureRecord({
            id: 'dep-w1',
            name: '初屏孙离职',
            department_level1: '生产部',
          }),
        ],
        departureTotal: 1,
      }),
    )

    // Wave 1：RSC 取数
    const ui = await OffboardingPage()
    const wave1Reqs = recorder.byPath('/api/v1/hr/departure-records')
    expect(wave1Reqs).toHaveLength(1)
    expect(wave1Reqs[0].searchParams.get('page')).toBe('1')
    expect(wave1Reqs[0].searchParams.get('page_size')).toBe('20')

    // 切换响应，验证 Wave 2 客户端重取
    server.use(
      ...createHrHandlers(recorder, {
        departureRecords: [
          buildDepartureRecord({
            id: 'dep-w2',
            name: '重取李交接',
            department_level1: '设备动力部',
            leave_category: '协商解除',
          }),
        ],
        departureTotal: 2,
      }),
    )

    const { unmount } = renderWithProviders(ui)
    expect(await screen.findByText('重取李交接')).toBeInTheDocument()
    expect(screen.getByText('协商解除')).toBeInTheDocument()
    expect(screen.getAllByText('共 2 条').length).toBeGreaterThanOrEqual(1)

    // 部门筛选触发带参数重取并渲染空态
    server.use(
      ...createHrHandlers(recorder, {
        departureRecords: [],
        departureTotal: 0,
      }),
    )
    const deptInput = screen.getByPlaceholderText('一级或二级部门筛选')
    await user.type(deptInput, '设备动力部')

    await waitFor(() => {
      const filteredReqs = recorder
        .byPath('/api/v1/hr/departure-records')
        .filter((r) => r.searchParams.get('department') === '设备动力部')
      expect(filteredReqs.length).toBeGreaterThanOrEqual(1)
    })
    expect((await screen.findAllByText('暂无数据')).length).toBeGreaterThanOrEqual(1)
    expect(screen.queryByText('共 2 条')).not.toBeInTheDocument()

    unmount()

    // Wave 1 服务端 500 抛错校验
    server.use(mockHttpError('/api/v1/hr/departure-records', 500))
    await expect(fetchDepartureRecords({ page: 1, page_size: 20 })).rejects.toThrow()
  })

  it('RecruitmentPage (/hr/recruitment)：Wave 1+Wave 2 候选人重取、推荐页签参数及空结果 total=0 回归校验', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createHrHandlers(recorder, {
        candidates: [
          buildCandidate({
            id: 'cand-w1',
            name: '初屏候选人',
            position: '注册专员',
          }),
        ],
        candidatesTotal: 12,
      }),
    )

    // Wave 1：RSC 首屏取数
    const ui = await RecruitmentPage()
    const wave1Reqs = recorder.byPath('/api/v1/hr/candidates')
    expect(wave1Reqs).toHaveLength(1)
    expect(wave1Reqs[0].searchParams.get('page')).toBe('1')
    expect(wave1Reqs[0].searchParams.get('page_size')).toBe('20')

    // Wave 2：客户端重取返回更新数据
    server.use(
      ...createHrHandlers(recorder, {
        candidates: [
          buildCandidate({
            id: 'cand-w2',
            name: '重取周候选',
            position: '合成工艺工程师',
            recommendation_level: '强烈推荐',
          }),
        ],
        candidatesTotal: 5,
      }),
    )

    const { unmount } = renderWithProviders(ui)
    expect(await screen.findByText('重取周候选')).toBeInTheDocument()
    expect(screen.getByText('合成工艺工程师')).toBeInTheDocument()
    expect(screen.getByText('共 5 条')).toBeInTheDocument()

    // 切到「推荐候选」页签且模拟筛选无结果（total=0），确认不会错误回落到 initialTotal=12
    server.use(
      ...createHrHandlers(recorder, {
        candidates: [],
        candidatesTotal: 0,
      }),
    )
    await user.click(screen.getByRole('tab', { name: '推荐候选' }))

    await waitFor(() => {
      const recReqs = recorder
        .byPath('/api/v1/hr/candidates')
        .filter((r) => r.searchParams.get('recommendation_level') === '推荐,强烈推荐')
      expect(recReqs.length).toBeGreaterThanOrEqual(1)
    })
    expect((await screen.findAllByText('暂无数据')).length).toBeGreaterThanOrEqual(1)
    expect(screen.queryByText('共 12 条')).not.toBeInTheDocument()

    unmount()

    // fetchCandidates 服务端 500 容错回退空列表
    server.use(mockHttpError('/api/v1/hr/candidates', 500))
    const fallbackRes = await fetchCandidates({ page: 1, page_size: 20 })
    expect(fallbackRes.data).toEqual([])
  })

  it('CandidateDetailPage (/hr/recruitment/[id])：RSC 按 ID 取数并渲染详情与简历预览 iframe，500 抛错', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createHrHandlers(recorder, {
        candidateDetail: buildCandidate({
          id: 'cand-505',
          name: '郑博士',
          position: '制剂研发总监',
          school: '浙江大学',
          education: '博士',
          major: '药剂学',
          recommendation_level: '强烈推荐',
        }),
      }),
    )

    const ui = await CandidateDetailPage({
      params: Promise.resolve({ id: 'cand-505' }),
    })
    renderWithProviders(ui)

    expect(screen.getByText('简历详情')).toBeInTheDocument()
    expect(screen.getByText('郑博士')).toBeInTheDocument()
    expect(screen.getByText('制剂研发总监')).toBeInTheDocument()
    expect(screen.getByText('浙江大学')).toBeInTheDocument()
    expect(screen.getByTitle('简历预览')).toHaveAttribute(
      'src',
      '/api/v1/hr/candidates/cand-505/resume-preview',
    )
    expect(recorder.byPath('/api/v1/hr/candidates/cand-505')).toHaveLength(1)

    server.use(mockHttpError('/api/v1/hr/candidates/{candidate_id}', 404))
    await expect(fetchCandidateById('cand-missing')).rejects.toThrow()
  })
})
