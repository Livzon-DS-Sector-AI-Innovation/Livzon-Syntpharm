import { beforeEach, describe, expect, it } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import KnowledgeBasePage from '@/app/(dashboard)/safety/knowledge-base/page'
import OccupationalHealthPage from '@/app/(dashboard)/safety/occupational-health/page'
import TrainingPage from '@/app/(dashboard)/safety/training/page'
import {
  getKnowledgeArticle,
  getKnowledgeArticles,
  getOhHazardMonitor,
  getOhHazardMonitors,
  getOhHealthExam,
  getOhHealthExams,
  getPptHistory,
  getTraining,
  getTrainingCertificates,
  getTrainingRecords,
  getTrainings,
} from '@/actions/safety'
import { useKnowledgeStore, useTrainingStore } from '@/stores/safety'
import { server } from '../../mocks/server'
import {
  buildKnowledgeArticle,
  buildOhHazardMonitor,
  buildOhHealthExam,
  buildSafetyTraining,
  buildTrainingRecord,
  createSafetyHandlers,
} from '../../mocks/handlers/safety'
import { createRequestRecorder, mockHttpError } from '../../utils/typed-msw'
import { renderWithProviders } from '../../utils/render'

describe('safety 知识库、职业健康与安全培训数据接线（#127）', () => {
  beforeEach(() => {
    useKnowledgeStore.setState({
      queryParams: { page: 1, page_size: 200 },
      selectedRowKeys: [],
    })
    useTrainingStore.setState({ queryParams: { page: 1, page_size: 20 } })
  })

  it('KnowledgeBasePage (/safety/knowledge-base)：加载知识文档卡片、透传搜索参数，并覆盖空态与 500 错误诊断条', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createSafetyHandlers(recorder, {
        knowledgeArticles: [
          buildKnowledgeArticle({
            id: 'kb-10',
            title: '受限空间作业安全技术规程（2026修订版）',
            summary: '明确气体检测频次与应急救援装备配置',
          }),
        ],
        knowledgeArticlesTotal: 1,
      }),
    )

    const { unmount } = renderWithProviders(<KnowledgeBasePage />)

    expect(await screen.findByText('受限空间作业安全技术规程（2026修订版）')).toBeInTheDocument()
    const initReqs = recorder.byPath('/api/v1/safety/knowledge-articles')
    expect(initReqs.length).toBeGreaterThanOrEqual(1)
    expect(initReqs[0].searchParams.get('page_size')).toBe('200')

    const input = screen.getByPlaceholderText('搜索标题/内容/标签')
    await user.type(input, '受限空间{enter}')

    await waitFor(() => {
      expect(
        recorder
          .byPath('/api/v1/safety/knowledge-articles')
          .some((r) => r.searchParams.get('keyword') === '受限空间'),
      ).toBe(true)
    })

    unmount()

    // 空态验证
    server.use(...createSafetyHandlers(recorder, { knowledgeArticles: [], knowledgeArticlesTotal: 0 }))
    const emptyRender = renderWithProviders(<KnowledgeBasePage />)
    expect(await screen.findByText('暂无文档')).toBeInTheDocument()
    emptyRender.unmount()

    // 500 故障态：必须展示持久化错误诊断条，不能静默伪装成空表
    server.use(...createSafetyHandlers(recorder))
    server.use(
      mockHttpError('/api/v1/safety/knowledge-articles', 500, {
        code: 500,
        message: '知识库检索服务暂不可用',
      }),
    )
    renderWithProviders(<KnowledgeBasePage />)
    expect(await screen.findByText(/API 请求失败/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '重试' })).toBeInTheDocument()

    // Function Entry：单条详情与 PPT 历史
    const detail = await getKnowledgeArticle('kb-10')
    expect(detail.data?.title).toContain('GB 30871')
    const history = await getPptHistory('kb-10')
    expect(history.data?.total).toBe(0)
    const errRes = await getKnowledgeArticles({ page: 1, page_size: 20 })
    expect(errRes.code).toBe(500)
  })

  it('OccupationalHealthPage (/safety/occupational-health)：加载危害监测与健康体检双表，且正确展示两表分页总数', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createSafetyHandlers(recorder, {
        ohMonitors: [
          buildOhHazardMonitor({
            id: 'ohm-11',
            monitor_no: 'OHM-2026-011',
            workplace: '原料药干燥车间',
            detection_agency: '广东省职业病防治院',
          }),
        ],
        ohMonitorsTotal: 28,
        ohExams: [
          buildOhHealthExam({
            id: 'ohe-21',
            exam_no: 'OHE-2026-021',
            employee_name: '林检验',
            department: '原料药干燥车间',
          }),
        ],
        ohExamsTotal: 42,
      }),
    )

    renderWithProviders(<OccupationalHealthPage />)

    // Tab 1：职业危害因素监测（断言修复后的分页总数 共 28 条）
    expect(await screen.findByText('OHM-2026-011')).toBeInTheDocument()
    expect(screen.getByText('原料药干燥车间')).toBeInTheDocument()
    expect(screen.getByText('共 28 条')).toBeInTheDocument()

    expect(recorder.byPath('/api/v1/safety/oh-hazard-monitors').length).toBeGreaterThanOrEqual(1)
    expect(recorder.byPath('/api/v1/safety/oh-health-exams').length).toBeGreaterThanOrEqual(1)

    // 切换到 Tab 2：职业健康体检（断言修复后的分页总数 共 42 条）
    await user.click(screen.getByRole('tab', { name: /职业健康体检/ }))
    expect(await screen.findByText('OHE-2026-021')).toBeInTheDocument()
    expect(screen.getByText('林检验')).toBeInTheDocument()
    expect(screen.getByText('共 42 条')).toBeInTheDocument()

    // Function Entry：单条详情与 500 响应
    expect((await getOhHazardMonitor('ohm-11')).data?.monitor_no).toBe('OHM-2026-011')
    expect((await getOhHealthExam('ohe-21')).data?.exam_no).toBe('OHE-2026-021')

    server.use(mockHttpError('/api/v1/safety/oh-hazard-monitors', 500, { code: 500, message: '监测异常' }))
    server.use(mockHttpError('/api/v1/safety/oh-health-exams', 500, { code: 500, message: '体检异常' }))
    expect((await getOhHazardMonitors()).code).toBe(500)
    expect((await getOhHealthExams()).code).toBe(500)
  })

  it('TrainingPage (/safety/training)：加载培训计划并点击签到拉取培训记录', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createSafetyHandlers(recorder, {
        trainings: [
          buildSafetyTraining({
            id: 'trn-51',
            training_no: 'TRN-2026-051',
            training_name: '危险化学品泄漏应急处置演练',
            trainer_name: '周总工',
          }),
        ],
        trainingsTotal: 1,
        trainingRecords: [
          buildTrainingRecord({
            id: 'tr-51',
            training_id: 'trn-51',
            employee_name: '郑签到员',
            certificate_no: 'CERT-SIGN-051',
          }),
        ],
      }),
    )

    renderWithProviders(<TrainingPage />)

    // 培训计划 Tab
    expect(await screen.findByText('危险化学品泄漏应急处置演练')).toBeInTheDocument()
    expect(screen.getByText('TRN-2026-051')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/safety/trainings').length).toBeGreaterThanOrEqual(1)

    // 点击「签到」触发 GET /api/v1/safety/trainings/trn-51/records
    await user.click(screen.getByRole('button', { name: /签\s*到/ }))
    expect(await screen.findByText('郑签到员')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/safety/trainings/trn-51/records')).toHaveLength(1)

    // Function Entry：校验详情与 500 抛错
    expect((await getTraining('trn-51')).data?.training_no).toBe('TRN-2026-051')
    expect((await getTrainingRecords('trn-51')).data?.[0]?.employee_name).toBe('郑签到员')
    server.use(mockHttpError('/api/v1/safety/trainings', 500, { code: 500, message: '培训服务异常' }))
    await expect(getTrainings({ page: 1, page_size: 20 })).rejects.toThrow()
  })

  it('TrainingPage (/safety/training)：切换到证书管理 Tab 自动触发证书查询（防切 Tab 静默空白回归）', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createSafetyHandlers(recorder, {
        trainings: [],
        trainingsTotal: 0,
        trainingCertificates: [
          buildTrainingRecord({
            id: 'cert-61',
            employee_name: '何持证人',
            certificate_no: 'CERT-2026-661',
            certificate_status: 'valid',
          }),
        ],
        trainingCertificatesTotal: 15,
      }),
    )

    renderWithProviders(<TrainingPage />)

    await waitFor(() => {
      expect(recorder.byPath('/api/v1/safety/trainings').length).toBeGreaterThanOrEqual(1)
    })

    // 切换到「证书管理」Tab：必须自动触发 /training-certificates
    await user.click(screen.getByRole('tab', { name: '证书管理' }))

    expect(await screen.findByText('CERT-2026-661')).toBeInTheDocument()
    expect(screen.getByText('何持证人')).toBeInTheDocument()
    expect(screen.getByText('共 15 条')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/safety/training-certificates').length).toBeGreaterThanOrEqual(1)

    // Function Entry：证书接口透传参数
    expect((await getTrainingCertificates({ page: 1, page_size: 20 })).data?.[0]?.certificate_no).toBe('CERT-2026-661')
  })
})
