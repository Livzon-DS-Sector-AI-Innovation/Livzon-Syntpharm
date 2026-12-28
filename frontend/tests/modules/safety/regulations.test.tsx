import { beforeEach, describe, expect, it } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import RegulationPage from '@/app/(dashboard)/safety/regulation/page'
import SopGeneratorPage from '@/app/(dashboard)/safety/regulation/generator/page'
import SopDetailPage from '@/app/(dashboard)/safety/regulation/generator/[id]/page'
import RegulationRevisePage from '@/app/(dashboard)/safety/regulation/revise/[id]/page'
import {
  getRegulation,
  getRegulations,
  getRegulationStages,
  getRevisions,
} from '@/actions/safety'
import { useRegulationStore, useRevisionStore } from '@/stores/safety'
import { server } from '../../mocks/server'
import {
  buildOperationRegulation,
  buildRegulationRevision,
  createSafetyHandlers,
} from '../../mocks/handlers/safety'
import { createRequestRecorder, mockHttpError } from '../../utils/typed-msw'
import { renderWithProviders } from '../../utils/render'
import { setTestNavigation } from '../../setup'

describe('safety 安全操作规程、标准化生成与修订数据接线（#127）', () => {
  beforeEach(() => {
    useRegulationStore.setState({ queryParams: { page: 1, page_size: 20 } })
    useRevisionStore.setState({ queryParams: { page: 1, page_size: 20 } })
  })

  it('RegulationPage (/safety/regulation)：主表携带默认 status 参数、下拉拉取 page_size=200，并加载修订记录 Tab', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createSafetyHandlers(recorder, {
        regulations: [
          buildOperationRegulation({
            id: 'reg-101',
            regulation_no: 'SOP-AQ-101',
            regulation_name: '离心机密闭卸料安全操作规程',
            position: '离心岗',
          }),
        ],
        regulationsTotal: 1,
        revisions: [
          buildRegulationRevision({
            id: 'rev-101',
            revision_no: 'REV-2026-101',
            regulation_name: '离心机密闭卸料安全操作规程',
            reviser_name: '张修订',
          }),
        ],
        revisionsTotal: 1,
      }),
    )

    renderWithProviders(<RegulationPage />)

    expect(await screen.findByText('SOP-AQ-101')).toBeInTheDocument()
    expect(screen.getByText('离心机密闭卸料安全操作规程')).toBeInTheDocument()

    // 验证两条 /safety/regulations 请求（主表带默认状态筛选 + 下拉 200 条上限）及 /safety/revisions
    await waitFor(() => {
      const regReqs = recorder.byPath('/api/v1/safety/regulations')
      expect(
        regReqs.some(
          (r) =>
            r.searchParams.get('status') === 'reviewed,exported,draft' &&
            r.searchParams.get('page_size') === '20',
        ),
      ).toBe(true)
      expect(regReqs.some((r) => r.searchParams.get('page_size') === '200')).toBe(true)
      expect(recorder.byPath('/api/v1/safety/revisions').length).toBeGreaterThanOrEqual(1)
    })

    // 切换到修订记录 Tab
    await user.click(screen.getByRole('tab', { name: /修订记录/ }))
    expect(await screen.findByText('REV-2026-101')).toBeInTheDocument()

    // Function Entry：阶段与 500 响应
    const stages = await getRegulationStages('reg-101')
    expect(stages.data?.stages).toHaveLength(1)
    server.use(mockHttpError('/api/v1/safety/regulations', 500, { code: 500, message: '操规异常' }))
    server.use(mockHttpError('/api/v1/safety/revisions', 500, { code: 500, message: '修订异常' }))
    expect((await getRegulations()).code).toBe(500)
    expect((await getRevisions()).code).toBe(500)
  })

  it('SopGeneratorPage (/safety/regulation/generator)：初始展示空态，点击刷新列表请求 status=generated 并渲染待审核操规', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createSafetyHandlers(recorder, {
        regulations: [
          buildOperationRegulation({
            id: 'reg-gen-1',
            regulation_no: 'SOP-GEN-001',
            regulation_name: '真空干燥箱标准化操规',
            status: 'generated',
          }),
        ],
      }),
    )

    renderWithProviders(<SopGeneratorPage />)

    expect(screen.getByText('操规标准化生成')).toBeInTheDocument()
    expect(screen.getByText(/还没有待审核的标准化操规/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /刷新列表/ }))

    expect(await screen.findByText('SOP-GEN-001')).toBeInTheDocument()
    expect(screen.getByText('真空干燥箱标准化操规')).toBeInTheDocument()
    const reqs = recorder.byPath('/api/v1/safety/regulations')
    expect(reqs).toHaveLength(1)
    expect(reqs[0].searchParams.get('status')).toBe('generated')
    expect(reqs[0].searchParams.get('page')).toBe('1')
    expect(reqs[0].searchParams.get('page_size')).toBe('200')
  })

  it('SopDetailPage (/safety/regulation/generator/[id])：按动态路由 id 加载操规编辑器，500 时展示加载失败结果页', async () => {
    const recorder = createRequestRecorder()
    setTestNavigation({ pathname: '/safety/regulation/generator/reg-201', params: { id: 'reg-201' } })
    server.use(
      ...createSafetyHandlers(recorder, {
        regulationDetail: buildOperationRegulation({
          id: 'reg-201',
          regulation_name: '精馏塔操作规程审阅版',
          content: '# 1. 目的\n确保精馏塔运行平稳。',
        }),
      }),
    )

    const { unmount } = renderWithProviders(<SopDetailPage />)

    expect(await screen.findByText('精馏塔操作规程审阅版')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/safety/regulations/reg-201')).toHaveLength(1)

    unmount()

    // 500 错误态
    server.use(
      mockHttpError('/api/v1/safety/regulations/{regulation_id}', 500, {
        code: 500,
        message: '操规详情加载失败',
      }),
    )
    renderWithProviders(<SopDetailPage />)
    expect(await screen.findByText('加载失败')).toBeInTheDocument()
    await expect(getRegulation('reg-201')).rejects.toThrow()
  })

  it('RegulationRevisePage (/safety/regulation/revise/[id])：有内容时进入修订编辑器，无标准化内容时提示无法修订', async () => {
    const recorder = createRequestRecorder()
    setTestNavigation({ pathname: '/safety/regulation/revise/reg-301', params: { id: 'reg-301' } })
    server.use(
      ...createSafetyHandlers(recorder, {
        regulationDetail: buildOperationRegulation({
          id: 'reg-301',
          regulation_name: '溶剂回收岗在线修订操规',
          content: '# 1. 目的\n规范溶剂回收操作流程。',
        }),
      }),
    )

    const { unmount } = renderWithProviders(<RegulationRevisePage />)

    expect(await screen.findByText('溶剂回收岗在线修订操规')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/safety/regulations/reg-301')).toHaveLength(1)

    unmount()

    // content 为空时展示「无法修订」提示
    server.use(
      ...createSafetyHandlers(recorder, {
        regulationDetail: buildOperationRegulation({
          id: 'reg-301',
          regulation_name: '未生成内容操规',
          content: null,
        }),
      }),
    )
    renderWithProviders(<RegulationRevisePage />)
    expect(await screen.findByText('无法修订')).toBeInTheDocument()
    expect(screen.getByText(/尚未生成标准化内容/)).toBeInTheDocument()
  })
})
