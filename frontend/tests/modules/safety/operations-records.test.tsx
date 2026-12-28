import { beforeEach, describe, expect, it } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import AccidentPage from '@/app/(dashboard)/safety/accident/page'
import SafetyCheckPage from '@/app/(dashboard)/safety/check/page'
import ContractorPage from '@/app/(dashboard)/safety/contractor/page'
import EhsChangePage from '@/app/(dashboard)/safety/ehs-change/page'
import {
  getAccident,
  getAccidents,
  getCheck,
  getChecks,
  getContractor,
  getContractors,
  getEhsChange,
  getEhsChanges,
  getWorkRecords,
} from '@/actions/safety'
import { useAccidentStore, useCheckStore } from '@/stores/safety'
import { server } from '../../mocks/server'
import {
  buildAccident,
  buildContractor,
  buildContractorWorkRecord,
  buildEhsChange,
  buildSafetyCheck,
  createSafetyHandlers,
} from '../../mocks/handlers/safety'
import { createRequestRecorder, mockHttpError } from '../../utils/typed-msw'
import { renderWithProviders } from '../../utils/render'

describe('safety 事故、安全检查、承包商与 EHS 变更数据接线（#127）', () => {
  beforeEach(() => {
    useAccidentStore.setState({ queryParams: { page: 1, page_size: 20 } })
    useCheckStore.setState({ queryParams: { page: 1, page_size: 20 } })
  })

  it('AccidentPage (/safety/accident)：加载事故台账、透传 keyword 筛选，并覆盖空态与 500 抛错', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createSafetyHandlers(recorder, {
        accidents: [
          buildAccident({
            id: 'acc-11',
            accident_no: 'ACC-2026-011',
            location: '三车间乙醇储罐区',
            description: '管道接头发热冒汽险兆事件',
          }),
        ],
        accidentsTotal: 1,
      }),
    )

    renderWithProviders(<AccidentPage />)

    expect(await screen.findByText('ACC-2026-011')).toBeInTheDocument()
    expect(screen.getByText('三车间乙醇储罐区')).toBeInTheDocument()
    expect(screen.getByText('共 1 条')).toBeInTheDocument()

    const initialReqs = recorder.byPath('/api/v1/safety/accidents')
    expect(initialReqs.length).toBeGreaterThanOrEqual(1)
    expect(initialReqs[0].searchParams.get('page')).toBe('1')
    expect(initialReqs[0].searchParams.get('page_size')).toBe('20')

    const input = screen.getByPlaceholderText('搜索事故编号')
    await user.type(input, '乙醇{enter}')

    await waitFor(() => {
      expect(
        recorder
          .byPath('/api/v1/safety/accidents')
          .some((r) => r.searchParams.get('keyword') === '乙醇'),
      ).toBe(true)
    })

    // Function Entry：单条详情与 500 异常路径
    const detail = await getAccident('acc-11')
    expect(detail.data?.accident_no).toBe('ACC-2026-011')
    server.use(mockHttpError('/api/v1/safety/accidents', 500, { code: 500, message: '事故服务异常' }))
    await expect(getAccidents({ page: 1, page_size: 20 })).rejects.toThrow()
  })

  it('SafetyCheckPage (/safety/check)：加载安全检查列表，空态展示无数据，Function Entry 校验详情与 500', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createSafetyHandlers(recorder, {
        checks: [
          buildSafetyCheck({
            id: 'chk-21',
            check_no: 'CHK-2026-021',
            inspector_name: '陈专检',
            department: '环保车间',
            location: 'RTO 焚烧炉控制室',
          }),
        ],
        checksTotal: 1,
      }),
    )

    const { unmount } = renderWithProviders(<SafetyCheckPage />)

    expect(await screen.findByText('CHK-2026-021')).toBeInTheDocument()
    expect(screen.getByText('环保车间')).toBeInTheDocument()
    expect(screen.getByText('共 1 条')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/safety/checks')[0].searchParams.get('page_size')).toBe('20')

    unmount()

    // 空态验证
    server.use(...createSafetyHandlers(recorder, { checks: [], checksTotal: 0 }))
    renderWithProviders(<SafetyCheckPage />)
    expect((await screen.findAllByText('暂无数据')).length).toBeGreaterThanOrEqual(1)

    // Function Entry：单条详情与 500 抛错
    const detail = await getCheck('chk-21')
    expect(detail.data?.check_no).toBe('CHK-2026-001')
    server.use(mockHttpError('/api/v1/safety/checks', 500, { code: 500, message: '检查服务异常' }))
    await expect(getChecks({ status: 'draft' })).rejects.toThrow()
  })

  it('ContractorPage (/safety/contractor)：加载承包商列表、透传关键词筛选，并覆盖施工记录与 500 异常', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createSafetyHandlers(recorder, {
        contractors: [
          buildContractor({
            id: 'con-31',
            contractor_no: 'CON-2026-031',
            company_name: '广东恒安化工检维修有限公司',
            contact_person: '刘工',
          }),
        ],
        contractorsTotal: 1,
        contractorWorkRecords: [
          buildContractorWorkRecord({
            id: 'cwr-31',
            contractor_id: 'con-31',
            work_content: '精馏塔检修保温作业',
          }),
        ],
      }),
    )

    renderWithProviders(<ContractorPage />)

    expect(await screen.findByText('广东恒安化工检维修有限公司')).toBeInTheDocument()
    expect(screen.getByText('CON-2026-031')).toBeInTheDocument()
    expect(screen.getByText('共 1 条')).toBeInTheDocument()

    const searchInput = screen.getByPlaceholderText('搜索')
    await user.type(searchInput, '恒安')

    await waitFor(() => {
      expect(
        recorder
          .byPath('/api/v1/safety/contractors')
          .some((r) => r.searchParams.get('keyword') === '恒安'),
      ).toBe(true)
    })

    // Function Entry：详情与施工记录
    const detail = await getContractor('con-31')
    expect(detail.data?.company_name).toBe('广东恒安化工检维修有限公司')
    const workRecords = await getWorkRecords('con-31')
    expect(workRecords.data?.[0]?.work_content).toBe('精馏塔检修保温作业')
    expect(recorder.byPath('/api/v1/safety/contractors/con-31/work-records')).toHaveLength(1)

    server.use(mockHttpError('/api/v1/safety/contractors', 500, { code: 500, message: '承包商异常' }))
    await expect(getContractors({ status: 'active' })).rejects.toThrow()
  })

  it('EhsChangePage (/safety/ehs-change)：正确解包分页总数（防 total 恒为 0 回归）、支持搜索并覆盖空态与 500 降级', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createSafetyHandlers(recorder, {
        ehsChanges: [
          buildEhsChange({
            id: 'moc-41',
            change_no: 'MOC-2026-041',
            title: '精烘包车间排风系统变频改造',
            department: '精烘包车间',
          }),
        ],
        ehsChangesTotal: 35,
      }),
    )

    const { unmount } = renderWithProviders(<EhsChangePage />)

    expect(await screen.findByText('MOC-2026-041')).toBeInTheDocument()
    expect(screen.getByText('精烘包车间排风系统变频改造')).toBeInTheDocument()
    // 断言修复后的分页总数来自接口 meta.total，而非永远显示 共 0 条
    expect(screen.getByText('共 35 条')).toBeInTheDocument()

    const keywordInput = screen.getByPlaceholderText('搜索标题')
    await user.type(keywordInput, '变频{enter}')

    await waitFor(() => {
      expect(
        recorder
          .byPath('/api/v1/safety/ehs-changes')
          .some((r) => r.searchParams.get('keyword') === '变频'),
      ).toBe(true)
    })

    unmount()

    // 空态验证
    server.use(...createSafetyHandlers(recorder, { ehsChanges: [], ehsChangesTotal: 0 }))
    renderWithProviders(<EhsChangePage />)
    expect((await screen.findAllByText('暂无数据')).length).toBeGreaterThanOrEqual(1)

    // Function Entry：safeApiFetch 500 返回错误信封 + 详情接口
    const detail = await getEhsChange('moc-41')
    expect(detail.data?.change_no).toBe('MOC-2026-001')
    server.use(mockHttpError('/api/v1/safety/ehs-changes', 500, { code: 500, message: '变更服务异常' }))
    const errRes = await getEhsChanges({ page: 1, page_size: 20 })
    expect(errRes.code).toBe(500)
    expect(errRes.data).toBeNull()
  })
})
