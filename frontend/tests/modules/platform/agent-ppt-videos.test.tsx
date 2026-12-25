import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { PptVideoTable } from '@/components/agent/ppt-video'
import {
  fetchAiConfigs,
  fetchPptVideoProject,
  fetchPptVideoProjects,
  fetchVoiceCatalog,
} from '@/lib/api/server/agent'
import { server } from '../../mocks/server'
import {
  buildProjectDetail,
  buildProjectSummary,
  buildVoiceOption,
  createPlatformHandlers,
} from '../../mocks/handlers/platform'
import { createSharedAuthHandlers } from '../../mocks/handlers/shared'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder, mockHttpError } from '../../utils/typed-msw'

describe('agent/ppt-videos（列表页 + [id] 详情页）数据接线测试', () => {
  it('Function Entry：列表页与详情页服务端取数函数正确传参并解包信封', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createPlatformHandlers(recorder, {
        projects: [buildProjectSummary({ id: 'proj-42', name: 'GMP 2026 年度培训' })],
        projectDetail: buildProjectDetail({ id: 'proj-42', name: 'GMP 2026 年度培训' }),
        voices: [buildVoiceOption({ voice_id: 'zf_xiaobei', display_name: '小贝（中文女声）' })],
      }),
    )

    const [pageRes, voices, aiConfigs, detail] = await Promise.all([
      fetchPptVideoProjects({ page: 1, page_size: 20, keyword: 'GMP' }),
      fetchVoiceCatalog('zh'),
      fetchAiConfigs(),
      fetchPptVideoProject('proj-42'),
    ])

    expect(pageRes.items).toHaveLength(1)
    expect(pageRes.items[0].name).toBe('GMP 2026 年度培训')
    expect(pageRes.total).toBe(1)
    expect(voices[0].voice_id).toBe('zf_xiaobei')
    expect(aiConfigs.global_default_model).toBe('deepseek-chat')
    expect(detail.id).toBe('proj-42')
    expect(detail.slides).toHaveLength(1)

    const listCall = recorder.byPath('/api/v1/agent/ppt-videos')[0]
    expect(listCall.searchParams.get('keyword')).toBe('GMP')
    expect(listCall.searchParams.get('page_size')).toBe('20')
    expect(recorder.byPath('/api/v1/agent/voices')[0].searchParams.get('language')).toBe('zh')
    expect(recorder.byPath('/api/v1/agent/ai-configs')).toHaveLength(1)
    expect(recorder.byPath('/api/v1/agent/ppt-videos/proj-42')).toHaveLength(1)
  })

  it('Function Entry：详情页项目不存在（404）时向上抛出可读异常供页面转 notFound', async () => {
    const recorder = createRequestRecorder()
    server.use(
      mockHttpError('/api/v1/agent/ppt-videos/{project_id}', 404, { code: 404, message: '项目不存在' }, 'get', recorder),
    )

    await expect(fetchPptVideoProject('missing-id')).rejects.toThrow(/不存在|未找到/)
    expect(recorder.byPath('/api/v1/agent/ppt-videos/missing-id')).toHaveLength(1)
  })

  it('Render Entry：PptVideoTable 展示首屏数据并在点击查询后请求 /api/v1/agent/ppt-videos', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createSharedAuthHandlers(recorder),
      ...createPlatformHandlers(recorder, {
        projects: [buildProjectSummary({ id: 'proj-99', name: '新员工安全宣导视频' })],
      }),
    )

    renderWithProviders(
      <PptVideoTable
        initialItems={[buildProjectSummary({ id: 'proj-1', name: 'GMP 初始课件' })]}
        initialTotal={1}
        voices={[buildVoiceOption()]}
      />,
    )

    expect(await screen.findByText('GMP 初始课件')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /查\s*询/ }))

    expect(await screen.findByText('新员工安全宣导视频')).toBeInTheDocument()
    await waitFor(() => {
      expect(recorder.byPath('/api/v1/agent/ppt-videos').length).toBeGreaterThanOrEqual(1)
    })
  })
})
