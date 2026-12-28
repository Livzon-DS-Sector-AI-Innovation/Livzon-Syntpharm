import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import PilotWorkflowListPage from '@/app/(dashboard)/research/pilot-workflow/page'
import PilotWorkflowDetailPage from '@/app/(dashboard)/research/pilot-workflow/[id]/page'
import { fetchPilotWorkflow, fetchPilotWorkflows } from '@/actions/research'
import type { PilotWorkflow, PilotWorkflowListResponse } from '@/types/pilot-workflow'
import { server } from '../../mocks/server'
import {
  buildPilotWorkflow,
  buildPilotWorkflowStep,
  createResearchHandlers,
} from '../../mocks/handlers/research'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder, mockHttpError } from '../../utils/typed-msw'

describe('research/pilot-workflow/page.tsx（中试工作流列表）数据接线测试', () => {
  it('Function Entry + RSC/Client Render Entry：校验 Server Action 解包及客户端关键词检索参数', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createResearchHandlers(recorder, {
        pilotWorkflows: [
          buildPilotWorkflow({
            id: 'wf-list-1',
            product_name: '左氧氟沙星中试工艺',
            scale_up_ratio: 100,
            equipment_type: '不锈钢反应釜',
            equipment_volume: 1000,
            status: 'completed',
          }),
        ],
      }),
    )

    // Function Entry：校验 Server Action fetchPilotWorkflows 解包 DataResponse + meta
    const actionRes = (await fetchPilotWorkflows({
      status: 'completed',
      keyword: '左氧',
      page: 2,
      page_size: 15,
    })) as PilotWorkflowListResponse
    expect(actionRes.items).toHaveLength(1)
    expect(actionRes.items[0].product_name).toBe('左氧氟沙星中试工艺')
    expect(actionRes.total).toBe(1)
    const actionCall = recorder.byPath('/api/v1/research/pilot/workflow')[0]
    expect(actionCall.searchParams.get('status')).toBe('completed')
    expect(actionCall.searchParams.get('keyword')).toBe('左氧')
    expect(actionCall.searchParams.get('page')).toBe('2')
    expect(actionCall.searchParams.get('page_size')).toBe('15')

    recorder.clear()

    // RSC + Client Render Entry
    const ui = await PilotWorkflowListPage()
    renderWithProviders(ui)

    expect(await screen.findByText('左氧氟沙星中试工艺')).toBeInTheDocument()
    expect(screen.getByText('100x')).toBeInTheDocument()
    expect(screen.getByText('不锈钢反应釜 1000L')).toBeInTheDocument()
    expect(screen.getByText('已完成')).toBeInTheDocument()

    await user.type(screen.getByPlaceholderText('搜索产品名称'), '左氧')

    await waitFor(() => {
      const calls = recorder.byPath('/api/v1/research/pilot/workflow')
      expect(calls.some((c) => c.searchParams.get('keyword') === '左氧')).toBe(true)
    })
  })

  it('服务端 500 错误且列表为空时安全降级为空表格', async () => {
    const recorder = createRequestRecorder()
    server.use(...createResearchHandlers(recorder))
    server.use(mockHttpError('/api/v1/research/pilot/workflow', 500, undefined, 'get', recorder))

    const ui = await PilotWorkflowListPage()
    renderWithProviders(ui)

    expect((await screen.findAllByText(/暂无数据/)).length).toBeGreaterThanOrEqual(1)
    expect(recorder.byPath('/api/v1/research/pilot/workflow').length).toBeGreaterThanOrEqual(1)
  })
})

describe('research/pilot-workflow/[id]/page.tsx（中试工作流详情）数据接线测试', () => {
  it('Function Entry + RSC Render Entry：解包工作流详情并渲染步骤流水线与最终报告', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createResearchHandlers(recorder, {
        pilotWorkflowDetail: buildPilotWorkflow({
          id: 'wf-det-1',
          product_name: '阿奇霉素结晶中试',
          scale_up_ratio: 20,
          equipment_type: '结晶釜',
          equipment_volume: 300,
          status: 'completed',
          input_document_path: '/uploads/azithromycin_process.pdf',
          steps: [
            buildPilotWorkflowStep({
              id: 'st-1',
              workflow_id: 'wf-det-1',
              step_order: 1,
              step_name: '放大传热计算',
              status: 'completed',
            }),
          ],
          final_report: {
            conclusion: '结晶粒度 D90 符合制剂要求',
            sections: [{ title: '工艺安全评估', content: '反应放热处于冷却能力范围内' }],
          },
        }),
      }),
    )

    // Function Entry：校验 Server Action fetchPilotWorkflow 正确解包 .data
    const wf = (await fetchPilotWorkflow('wf-det-1')) as PilotWorkflow
    expect(wf.id).toBe('wf-det-1')
    expect(wf.product_name).toBe('阿奇霉素结晶中试')
    expect(wf.steps).toHaveLength(1)

    recorder.clear()

    // RSC Render Entry
    const ui = await PilotWorkflowDetailPage({ params: Promise.resolve({ id: 'wf-det-1' }) })
    renderWithProviders(ui)

    expect(screen.getByRole('heading', { name: '阿奇霉素结晶中试' })).toBeInTheDocument()
    expect(screen.getByText(/结晶釜 300L/)).toBeInTheDocument()
    expect(screen.getByText('azithromycin_process.pdf')).toBeInTheDocument()
    expect(screen.getByText('放大传热计算')).toBeInTheDocument()
    expect(screen.getByText('结晶粒度 D90 符合制剂要求')).toBeInTheDocument()
    expect(screen.getByText('反应放热处于冷却能力范围内')).toBeInTheDocument()

    expect(recorder.byPath('/api/v1/research/pilot/workflow/wf-det-1').length).toBeGreaterThanOrEqual(1)
  })
})
