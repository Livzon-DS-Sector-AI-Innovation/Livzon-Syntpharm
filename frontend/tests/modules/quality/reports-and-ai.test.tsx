import { Suspense } from 'react'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import MaterialReportPage from '@/app/(dashboard)/quality/material-report/page'
import CreateReportPage from '@/app/(dashboard)/quality/material-report/create/page'
import ReportDetailPage from '@/app/(dashboard)/quality/material-report/[id]/page'
import TemplateManagePage from '@/app/(dashboard)/quality/material-report/template/page'
import DocCheckPage from '@/app/(dashboard)/quality/doc-check/page'
import DocCheckDetailPage from '@/app/(dashboard)/quality/doc-check/[id]/page'
import AiLogPage from '@/app/(dashboard)/quality/ai-log/page'
import SopAiRecordsPage from '@/app/(dashboard)/quality/sop-ai/records/page'
import { server } from '../../mocks/server'
import {
  createQualityHandlers,
  DEFAULT_AI_LOGS,
  DEFAULT_MATERIAL_REPORTS,
  DEFAULT_SOP_AI_RECORDS,
} from '../../mocks/handlers/quality'
import { createRequestRecorder } from '../../utils/typed-msw'
import { renderWithProviders } from '../../utils/render'

function createResolvedParams<T>(value: T): Promise<T> {
  return Object.assign(Promise.resolve(value), { status: 'fulfilled' as const, value })
}

describe('原料报告单（4 页）、文档审查（2 页）、AI 日志（1 页）与 SOP AI 记录（1 页）数据接线', () => {
  it('quality/material-report 列表页：验证尾斜杠路径修复、并发取统计与模板并支持翻页', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createQualityHandlers(recorder, {
        materialReports: DEFAULT_MATERIAL_REPORTS,
        materialReportsTotal: 30,
      }),
    )

    renderWithProviders(<MaterialReportPage />)

    expect(await screen.findByText('MR-202603-001')).toBeInTheDocument()
    expect(screen.getByText('原料药检验报告模板')).toBeInTheDocument()

    // 验证指向 OpenAPI 规范路径 /api/v1/quality/material-report/
    expect(recorder.byPath('/api/v1/quality/material-report/').length).toBeGreaterThanOrEqual(1)
    expect(recorder.byPath('/api/v1/quality/material-report/statistics').length).toBeGreaterThanOrEqual(1)
    expect(recorder.byPath('/api/v1/quality/material-report/template').length).toBeGreaterThanOrEqual(1)

    const user = userEvent.setup()
    await user.click(screen.getByTitle('2'))
    await waitFor(() => {
      expect(
        recorder
          .byPath('/api/v1/quality/material-report/')
          .some((r) => r.searchParams.get('page') === '2'),
      ).toBe(true)
    })
  })

  it('quality/material-report/create 新建页：挂载加载启用模板列表', async () => {
    const recorder = createRequestRecorder()
    server.use(...createQualityHandlers(recorder))

    renderWithProviders(<CreateReportPage />)

    await waitFor(() => {
      const tplReqs = recorder.byPath('/api/v1/quality/material-report/template')
      expect(tplReqs.length).toBeGreaterThanOrEqual(1)
      expect(tplReqs[0].searchParams.get('is_active')).toBe('true')
    })
  })

  it('quality/material-report/[id] 详情页：并发取报告详情、模板列表与图片列表并渲染明细', async () => {
    const recorder = createRequestRecorder()
    server.use(...createQualityHandlers(recorder))

    renderWithProviders(
      <Suspense fallback={<div>loading</div>}>
        <ReportDetailPage params={createResolvedParams({ id: 'mr-1' })} />
      </Suspense>,
    )

    expect((await screen.findAllByText('MR-202603-001')).length).toBeGreaterThanOrEqual(1)
    expect(recorder.byPath('/api/v1/quality/material-report/mr-1').length).toBeGreaterThanOrEqual(1)
    expect(recorder.byPath('/api/v1/quality/material-report/mr-1/images').length).toBeGreaterThanOrEqual(1)
    expect(recorder.byPath('/api/v1/quality/material-report/template').length).toBeGreaterThanOrEqual(1)
  })

  it('quality/material-report/template 模板管理页：请求模板列表并渲染行数据', async () => {
    const recorder = createRequestRecorder()
    server.use(...createQualityHandlers(recorder))

    renderWithProviders(<TemplateManagePage />)

    expect(await screen.findByText('原料药检验报告模板')).toBeInTheDocument()
    const reqs = recorder.byPath('/api/v1/quality/material-report/template')
    expect(reqs.length).toBeGreaterThanOrEqual(1)
    expect(reqs[0].searchParams.get('page')).toBe('1')
  })

  it('quality/doc-check 与 [id] 详情页：验证 /api/v1/quality/records 数组信封请求与详情问题渲染', async () => {
    const recorder = createRequestRecorder()
    server.use(...createQualityHandlers(recorder))

    const { unmount } = renderWithProviders(<DocCheckPage />)

    await waitFor(() => {
      const reqs = recorder.byPath('/api/v1/quality/records')
      expect(reqs.length).toBeGreaterThanOrEqual(1)
      expect(reqs[0].searchParams.get('page')).toBe('1')
      expect(reqs[0].searchParams.get('page_size')).toBe('10')
    })

    unmount()

    renderWithProviders(
      <Suspense fallback={<div>loading</div>}>
        <DocCheckDetailPage params={createResolvedParams({ id: 'dc-rec-1' })} />
      </Suspense>,
    )

    expect(await screen.findByText('高效液相色谱仪操作规程.docx')).toBeInTheDocument()
    expect(screen.getByText('与 SOP-QC-002 柱温平衡步骤高度重复')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/quality/records/dc-rec-1').length).toBeGreaterThanOrEqual(1)
  })

  it('quality/ai-log 页（TC-014 分页）：请求 AI 交互日志、渲染统计与列表并支持翻页到第 2 页', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createQualityHandlers(recorder, {
        aiLogs: DEFAULT_AI_LOGS,
        aiLogsTotal: 30,
      }),
    )

    renderWithProviders(<AiLogPage />)

    expect(await screen.findByText('REAG-2026-009')).toBeInTheDocument()
    expect(screen.getByText('领用事由生成')).toBeInTheDocument()

    const user = userEvent.setup()
    await user.click(screen.getByTitle('2'))
    await waitFor(() => {
      expect(
        recorder.byPath('/api/v1/quality/ai/logs').some((r) => r.searchParams.get('page') === '2'),
      ).toBe(true)
    })
  })

  it('quality/sop-ai/records 页（TC-014 交互分页与详情）：渲染记录、点击查看加载详情并支持翻页', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createQualityHandlers(recorder, {
        sopAiRecords: DEFAULT_SOP_AI_RECORDS,
        sopAiTotal: 30,
      }),
    )

    renderWithProviders(<SopAiRecordsPage />)

    expect(await screen.findByText('偏差调查管理规程.docx')).toBeInTheDocument()

    const user = userEvent.setup()
    await user.click(screen.getByTitle('2'))
    await waitFor(() => {
      expect(
        recorder
          .byPath('/api/v1/quality/sop-ai/records')
          .some((r) => r.searchParams.get('page') === '2'),
      ).toBe(true)
    })

    await user.click(screen.getByRole('button', { name: /eye/i }))
    expect(await screen.findByText(/偏差关闭时限与主规程不一致/)).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/quality/sop-ai/records/sop-rec-1').length).toBeGreaterThanOrEqual(1)
  })
})
