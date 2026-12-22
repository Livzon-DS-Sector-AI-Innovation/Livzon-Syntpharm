import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import MobileReagentCreatePage from '@/app/(mobile)/quality/reagent/create/page'
import { getNextIncomingLotNo } from '@/lib/api/server/quality-reagent'
import { server } from '../../mocks/server'
import { createMobileReagentHandlers } from '../../mocks/handlers/platform'
import { renderWithProviders } from '../../utils/render'
import { createRequestRecorder } from '../../utils/typed-msw'

describe('(mobile)/quality/reagent/create/page.tsx 数据接线测试', () => {
  it('Render Entry：挂载时经 Server Action 请求下一入库批号并自动填入表单输入框', async () => {
    const recorder = createRequestRecorder()
    server.use(...createMobileReagentHandlers(recorder, 'RG-20261222-007'))

    renderWithProviders(<MobileReagentCreatePage />)

    await waitFor(() => {
      expect(recorder.byPath('/api/v1/quality/reagent/next-lot-no')).toHaveLength(1)
    })
    expect(await screen.findByDisplayValue('RG-20261222-007')).toBeInTheDocument()
  })

  it('Function Entry：getNextIncomingLotNo 支持透传 date_str 参数并解包信封', async () => {
    const recorder = createRequestRecorder()
    server.use(...createMobileReagentHandlers(recorder, 'RG-20261201-003'))

    const res = await getNextIncomingLotNo('2026-12-01')

    expect(res.data?.incoming_lot_no).toBe('RG-20261201-003')
    const call = recorder.byPath('/api/v1/quality/reagent/next-lot-no')[0]
    expect(call.searchParams.get('date_str')).toBe('2026-12-01')
  })
})
