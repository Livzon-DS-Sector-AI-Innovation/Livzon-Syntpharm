import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import AIAnalysisPage from '@/app/(dashboard)/energy/ai-analysis/page'
import { getTarget } from '@/lib/api/client/energy'
import { server } from '../../mocks/server'
import {
  buildEnergyWorkshop,
  buildTarget,
  createEnergyHandlers,
} from '../../mocks/handlers/energy'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder, mockHttpError } from '../../utils/typed-msw'

describe('energy/ai-analysis/page.tsx（AI 能耗智能分析）数据接线测试', () => {
  it('挂载时携带 production_only=true 请求车间列表，并渲染到车间下拉选项', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createEnergyHandlers(recorder, {
        workshops: [
          buildEnergyWorkshop({ id: 'ws-prod-1', name: '101原料合成车间' }),
          buildEnergyWorkshop({ id: 'ws-prod-2', code: 'WS102', name: '102烘干精制车间' }),
        ],
      }),
    )

    renderWithProviders(<AIAnalysisPage />)

    await waitFor(() => {
      expect(recorder.byPath('/api/v1/energy/workshops')).toHaveLength(1)
    })

    const call = recorder.byPath('/api/v1/energy/workshops')[0]
    expect(call.searchParams.get('production_only')).toBe('true')

    // 打开 antd Select 验证下拉选项由接口数据渲染
    const combobox = screen.getByRole('combobox')
    await user.click(combobox)
    expect(await screen.findByText('101原料合成车间')).toBeInTheDocument()
    expect(screen.getByText('102烘干精制车间')).toBeInTheDocument()
  })

  it('Function Entry：getTarget 请求指定车间与月份的单耗目标并解包信封', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createEnergyHandlers(recorder, {
        target: buildTarget({
          id: 'target-101',
          workshop_id: 'ws-prod-1',
          target_month: '2026-11',
          target_unit_consumption: 15.6789,
        }),
      }),
    )

    const target = await getTarget('ws-prod-1', '2026-11')

    expect(target?.target_unit_consumption).toBe(15.6789)
    expect(recorder.byPath('/api/v1/energy/targets/ws-prod-1/2026-11')).toHaveLength(1)
  })

  it('Function Entry：目标不存在（404）时 getTarget 安全返回 null', async () => {
    const recorder = createRequestRecorder()
    server.use(
      mockHttpError(
        '/api/v1/energy/targets/{workshop_id}/{target_month}',
        404,
        { code: 404, message: '未找到目标' },
        'get',
        recorder,
      ),
    )

    const target = await getTarget('ws-prod-1', '2026-12')

    expect(target).toBeNull()
    expect(recorder.byPath('/api/v1/energy/targets/ws-prod-1/2026-12')).toHaveLength(1)
  })
})
