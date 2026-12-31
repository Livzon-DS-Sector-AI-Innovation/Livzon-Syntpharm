import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import {
  fetchDeviationDepartmentContactOptions,
  fetchDeviationDepartmentOptions,
  fetchDeviationLedgerDetail,
  fetchDeviationLedgerList,
  fetchDeviationLedgerStatistics,
  fetchDeviationStatusOptions,
} from '@/lib/api/server/quality'
import {
  DeviationCreateForm,
  DeviationDashboard,
  DeviationDetailPage,
  DeviationLedgerTable,
} from '@/components/quality/deviation'
import { server } from '../../mocks/server'
import { createQualityHandlers } from '../../mocks/handlers/quality'
import { createRequestRecorder } from '../../utils/typed-msw'
import { renderWithProviders } from '../../utils/render'

describe('偏差管理 4 个页面数据接线（quality/deviation/*）', () => {
  it('deviation 看盘页：fetchDeviationLedgerStatistics 解包统计并渲染 DeviationDashboard 与空降级态', async () => {
    const recorder = createRequestRecorder()
    server.use(...createQualityHandlers(recorder))

    const stats = await fetchDeviationLedgerStatistics()
    expect(recorder.byPath('/api/v1/quality/deviation/ledger/statistics')).toHaveLength(1)
    expect(stats.total).toBe(12)

    const { unmount } = renderWithProviders(<DeviationDashboard initialStatistics={stats} />)
    expect(await screen.findByText('12')).toBeInTheDocument()
    expect(screen.getByText('偏差总条数')).toBeInTheDocument()
    expect(screen.getAllByText('已关闭').length).toBeGreaterThanOrEqual(1)
    unmount()

    renderWithProviders(<DeviationDashboard initialStatistics={null} />)
    expect(await screen.findByText(/加载失败|暂不可用|稍后重试/)).toBeInTheDocument()
  })

  it('deviation/ledger 台账页：并发取列表与筛选选项，转发筛选参数并渲染 DeviationLedgerTable 与错误态', async () => {
    const recorder = createRequestRecorder()
    server.use(...createQualityHandlers(recorder))

    const [list, deptOptions, statusOptions] = await Promise.all([
      fetchDeviationLedgerList({
        title: '温度',
        department: '合成车间',
        status: 'investigating',
        page: 2,
        page_size: 10,
      }),
      fetchDeviationDepartmentOptions(),
      fetchDeviationStatusOptions(),
    ])

    const listReqs = recorder.byPath('/api/v1/quality/deviation/ledger')
    expect(listReqs).toHaveLength(1)
    expect(listReqs[0].searchParams.get('title')).toBe('温度')
    expect(listReqs[0].searchParams.get('department')).toBe('合成车间')
    expect(listReqs[0].searchParams.get('status')).toBe('investigating')
    expect(listReqs[0].searchParams.get('page')).toBe('2')
    expect(listReqs[0].searchParams.get('page_size')).toBe('10')
    expect(recorder.byPath('/api/v1/quality/deviation/ledger/department-options')).toHaveLength(1)
    expect(recorder.byPath('/api/v1/quality/deviation/ledger/status-options')).toHaveLength(1)

    const { unmount } = renderWithProviders(
      <DeviationLedgerTable
        items={list.items}
        total={list.total}
        page={list.page}
        pageSize={list.page_size}
        filters={{ title: '温度', department: '合成车间', status: 'investigating' }}
        departmentOptions={deptOptions}
        statusOptions={statusOptions}
        loadError={null}
      />,
    )

    expect((await screen.findAllByText('合成釜温度短时超限偏差')).length).toBeGreaterThanOrEqual(1)
    expect((await screen.findAllByText('合成车间')).length).toBeGreaterThanOrEqual(1)
    unmount()

    renderWithProviders(
      <DeviationLedgerTable
        items={[]}
        total={0}
        page={1}
        pageSize={10}
        filters={{}}
        departmentOptions={deptOptions}
        statusOptions={statusOptions}
        loadError="台账查询超时"
      />,
    )
    expect((await screen.findAllByText('数据暂时不可用')).length).toBeGreaterThanOrEqual(1)
  })

  it('deviation/new 新建偏差页：取已配置部门候选并渲染 DeviationCreateForm 默认发现人', async () => {
    const recorder = createRequestRecorder()
    server.use(...createQualityHandlers(recorder))

    const deptOptions = await fetchDeviationDepartmentContactOptions()
    expect(recorder.byPath('/api/v1/quality/deviation/ledger/department-contact-options')).toHaveLength(1)
    expect(deptOptions).toHaveLength(1)

    renderWithProviders(
      <DeviationCreateForm
        departmentOptions={deptOptions}
        currentUserId="u-rep-1"
        currentUserName="陈员"
        currentUserAvatar={null}
      />,
    )

    expect((await screen.findAllByText(/新建偏差|基本信息/)).length).toBeGreaterThanOrEqual(1)
    expect((await screen.findAllByText('陈员')).length).toBeGreaterThanOrEqual(1)
  })

  it('deviation/[id] 偏差详情页：服务端取详情且客户端拉取附件批注汇总', async () => {
    const recorder = createRequestRecorder()
    server.use(...createQualityHandlers(recorder))

    const [detail, deptOptions] = await Promise.all([
      fetchDeviationLedgerDetail('dev-1'),
      fetchDeviationDepartmentContactOptions(),
    ])
    expect(recorder.byPath('/api/v1/quality/deviation/ledger/dev-1')).toHaveLength(1)

    renderWithProviders(
      <DeviationDetailPage
        initialLedger={detail}
        departmentOptions={deptOptions}
        optionsError={false}
      />,
    )

    expect((await screen.findAllByText('DEV-2026-001')).length).toBeGreaterThanOrEqual(1)
    expect((await screen.findAllByText('合成釜温度短时超限偏差')).length).toBeGreaterThanOrEqual(1)
    expect(screen.getByDisplayValue('ILP260312')).toBeInTheDocument()
  })
})
