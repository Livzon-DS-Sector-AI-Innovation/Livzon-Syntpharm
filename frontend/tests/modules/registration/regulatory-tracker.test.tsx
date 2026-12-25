import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import RegulationPage from '@/app/(dashboard)/registration/regulation/page'
import RegulatoryWorkspacePage from '@/app/(dashboard)/registration/regulation/list/page'
import RegulatoryDocumentDetailPage from '@/app/(dashboard)/registration/regulation/[id]/page'
import { fetchSyncJobs } from '@/lib/api/client/regulatory-tracker'
import { setTestNavigation } from '../../setup'
import { server } from '../../mocks/server'
import {
  buildRegulatoryDashboard,
  buildRegulatoryDocument,
  buildRegulatoryDocumentDetail,
  createRegistrationHandlers,
} from '../../mocks/handlers/registration'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder, mockHttpError } from '../../utils/typed-msw'

describe('registration/regulation/page.tsx（法规跟踪工作台）数据接线测试', () => {
  it('请求 /api/v1/registration/regulatory-tracker/dashboard 并渲染统计卡片与今日关注法规', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createRegistrationHandlers(recorder, {
        regulatoryDashboard: buildRegulatoryDashboard({
          todayNewCount: 6,
          attentionCount: 11,
          weekTotal: 23,
          priorityDocuments: [
            {
              id: 'doc-prio-1',
              title: '原料药关联审评审批技术要求更新通知',
              sourceName: '国家药审中心 CDE',
              regulationType: '通知',
              publishDate: '2026-12-22',
              aiSummary: '补充原料药登记号变更后的关联制剂通知时限',
              aiRelevanceScore: 0.95,
              aiKeyPoints: { impact_level: 'high', regulation_type: '通知' },
              documentCategory: 'attention',
              documentCategoryName: '重点关注',
              originalUrl: 'https://www.cde.org.cn/notice/1',
              impactLevel: 'high',
            },
          ],
        }),
      }),
    )

    renderWithProviders(<RegulationPage />)

    expect(await screen.findByText('原料药关联审评审批技术要求更新通知')).toBeInTheDocument()
    expect(screen.getByText('补充原料药登记号变更后的关联制剂通知时限')).toBeInTheDocument()
    expect(screen.getByText('11')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/registration/regulatory-tracker/dashboard')).toHaveLength(1)
  })

  it('后端 500 错误时展示 DataUnavailable 降级态', async () => {
    const recorder = createRequestRecorder()
    server.use(...createRegistrationHandlers(recorder))
    server.use(
      mockHttpError('/api/v1/registration/regulatory-tracker/dashboard', 500, undefined, 'get', recorder),
    )

    renderWithProviders(<RegulationPage />)

    expect(await screen.findByText(/重新加载|重试/)).toBeInTheDocument()
    expect(screen.queryByText('化学原料药再注册技术指导原则（征求意见稿）')).not.toBeInTheDocument()
  })
})

describe('registration/regulation/list/page.tsx（法规工作台列表）数据接线测试', () => {
  it('透传 documentCategory / sortBy / sortOrder 查询参数并渲染法规文档，同时校验 fetchSyncJobs 路径修正', async () => {
    const recorder = createRequestRecorder()
    setTestNavigation({ search: 'category=attention' })
    server.use(
      ...createRegistrationHandlers(recorder, {
        regulatoryDocuments: [
          buildRegulatoryDocument({
            id: 'doc-list-1',
            title: '化学原料药晶型研究技术指导原则',
            aiSummary: '规范晶型稳定性与多晶型转化控制策略',
            documentCategory: 'attention',
          }),
        ],
      }),
    )

    // Function Entry：校验修正后的同步任务接口路径 /api/v1/registration/sync-jobs
    const syncJobsRes = await fetchSyncJobs(1, 20)
    expect(syncJobsRes.items).toEqual([])
    expect(recorder.byPath('/api/v1/registration/sync-jobs')).toHaveLength(1)
    recorder.clear()

    renderWithProviders(<RegulatoryWorkspacePage />)

    expect(await screen.findByText('化学原料药晶型研究技术指导原则')).toBeInTheDocument()
    expect(screen.getByText('规范晶型稳定性与多晶型转化控制策略')).toBeInTheDocument()

    // 校验修复后的 fetchDocuments 透传 documentCategory、sortBy、sortOrder
    await waitFor(() => {
      const calls = recorder.byPath('/api/v1/registration/regulatory-documents')
      expect(calls.length).toBeGreaterThanOrEqual(1)
      const latest = calls[calls.length - 1]
      expect(latest.searchParams.get('documentCategory')).toBe('attention')
      expect(latest.searchParams.get('sortBy')).toBe('publish_date')
      expect(latest.searchParams.get('sortOrder')).toBe('desc')
      expect(latest.searchParams.get('pageSize')).toBe('50')
    })
  })

  it('后端 500 错误时抛出异常并展示 DataUnavailable 降级态', async () => {
    const recorder = createRequestRecorder()
    server.use(...createRegistrationHandlers(recorder))
    server.use(mockHttpError('/api/v1/registration/regulatory-documents', 500, undefined, 'get', recorder))

    renderWithProviders(<RegulatoryWorkspacePage />)

    expect(await screen.findByText(/重新加载|重试/)).toBeInTheDocument()
    expect(screen.queryByText('化学原料药再注册技术指导原则（征求意见稿）')).not.toBeInTheDocument()
  })
})

describe('registration/regulation/[id]/page.tsx（法规文档详情）数据接线测试', () => {
  it('按动态路由 id 请求法规详情并渲染正文、来源与相关法规', async () => {
    const recorder = createRequestRecorder()
    setTestNavigation({ params: { id: 'reg-doc-88' } })
    server.use(
      ...createRegistrationHandlers(recorder, {
        regulatoryDocumentDetail: buildRegulatoryDocumentDetail({
          id: 'reg-doc-88',
          isNew: false,
          title: '化学药品注射剂灭菌工艺指导原则',
          sourceName: '国家药审中心 CDE',
          detailText: '本指导原则适用于化学原料药及无菌注射剂的终端灭菌工艺验证。',
        }),
      }),
    )

    renderWithProviders(<RegulatoryDocumentDetailPage />)

    expect(await screen.findByText('化学药品注射剂灭菌工艺指导原则')).toBeInTheDocument()
    expect(screen.getByText(/终端灭菌工艺验证/)).toBeInTheDocument()
    expect(screen.getByText('原料药变更研究技术指导原则')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/registration/regulatory-documents/reg-doc-88/detail')).toHaveLength(1)
  })

  it('详情请求 500 错误时展示法规详情加载失败降级页', async () => {
    const recorder = createRequestRecorder()
    setTestNavigation({ params: { id: 'reg-doc-err' } })
    server.use(...createRegistrationHandlers(recorder))
    server.use(
      mockHttpError('/api/v1/registration/regulatory-documents/{doc_id}/detail', 500, undefined, 'get', recorder),
    )

    renderWithProviders(<RegulatoryDocumentDetailPage />)

    expect(await screen.findByText('法规详情加载失败')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/registration/regulatory-documents/reg-doc-err/detail')).toHaveLength(1)
  })
})
