import { describe, expect, it } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import TrainingLedgerPage, { generateMetadata } from '@/app/(dashboard)/hr/training/ledger/page'
import TrainingLedgerNewPage from '@/app/(dashboard)/hr/training/ledger/new/page'
import TrainingNotificationPage from '@/app/(dashboard)/hr/training/notification/page'
import SignInSheetPage from '@/app/(dashboard)/hr/training/sign-in/page'
import { setTestNavigation } from '../../setup'
import { server } from '../../mocks/server'
import {
  buildDepartment,
  buildEmployee,
  buildTrainingLedger,
  createHrHandlers,
} from '../../mocks/handlers/hr'
import { createRequestRecorder, mockHttpError } from '../../utils/typed-msw'
import { renderWithProviders } from '../../utils/render'

describe('hr 培训台账与通知/签到表单页面数据接线（#128）', () => {
  it('TrainingLedgerPage (/hr/training/ledger)：Wave 1 服务端工号查人 + Wave 2 客户端个人台账与空工号分支', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createHrHandlers(recorder, {
        employeeDetail: buildEmployee({
          id: 'emp-e001',
          employee_number: 'E001',
          name: '张工',
          department: '质量保证部',
          position: '高级质量工程师',
        }),
        trainingLedgers: [
          buildTrainingLedger({
            id: 'ledger-1',
            employee_number: 'E001',
            training_date: '2026-11-18',
            training_subject: '药品生产质量管理规范培训',
            training_method: '面授',
            trainer: '周总监',
            assessment_result: '合格',
          }),
        ],
      }),
    )

    // Wave 1：generateMetadata + RSC 按工号查员工姓名
    const meta = await generateMetadata({
      searchParams: Promise.resolve({ employee_number: 'E001' }),
    })
    expect(meta.title).toBe('张工培训台账')

    const ui = await TrainingLedgerPage({
      searchParams: Promise.resolve({ employee_number: 'E001' }),
    })
    expect(recorder.byPath('/api/v1/hr/employees/by-number/E001')).toHaveLength(2)

    // Wave 2：TrainingLedgerClient 拉取员工信息与培训台账记录并渲染
    const { unmount } = renderWithProviders(ui)
    expect(screen.getByText('张工培训台账')).toBeInTheDocument()
    expect(await screen.findByText('药品生产质量管理规范培训')).toBeInTheDocument()
    expect(screen.getByText('高级质量工程师')).toBeInTheDocument()
    expect(screen.getByText('周总监')).toBeInTheDocument()

    const ledgerReqs = recorder.byPath('/api/v1/hr/training-ledgers')
    expect(ledgerReqs).toHaveLength(1)
    expect(ledgerReqs[0].searchParams.get('employee_number')).toBe('E001')
    expect(ledgerReqs[0].searchParams.get('page_size')).toBe('100')

    unmount()

    // 无 employee_number 时不发台账请求
    recorder.clear()
    const emptyNoUi = await TrainingLedgerPage({ searchParams: Promise.resolve({}) })
    const { unmount: unmountEmpty } = renderWithProviders(emptyNoUi)
    expect(screen.getByText('员工培训教育台账记录管理 · 输入工号查看个人台账')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/hr/training-ledgers')).toHaveLength(0)
    unmountEmpty()

    // 404 时 generateMetadata 回退默认标题
    server.use(mockHttpError('/api/v1/hr/employees/by-number/{employee_number}', 404))
    const fallbackMeta = await generateMetadata({
      searchParams: Promise.resolve({ employee_number: 'E999' }),
    })
    expect(fallbackMeta.title).toBe('培训台账')
  })

  it('TrainingLedgerNewPage (/hr/training/ledger/new)：先拉取部门列表，选部门后级联拉取该部门员工', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createHrHandlers(recorder, {
        departments: [
          buildDepartment({ id: 'd-qa', name: '质量保证部', code: 'QA' }),
          buildDepartment({ id: 'd-prod', name: '生产一部', code: 'P1' }),
        ],
        employees: [
          buildEmployee({
            id: 'emp-qa-1',
            employee_number: 'E201',
            name: '陈质检',
            department: '质量保证部',
          }),
        ],
      }),
    )

    renderWithProviders(<TrainingLedgerNewPage />)

    expect(await screen.findByRole('button', { name: /创建培训台账/ })).toBeInTheDocument()
    const deptReqs = recorder.byPath('/api/v1/hr/departments')
    expect(deptReqs).toHaveLength(1)
    expect(deptReqs[0].searchParams.get('page_size')).toBe('200')

    // 展开部门下拉并选中「质量保证部」，触发级联员工查询
    const comboboxes = screen.getAllByRole('combobox')
    await user.click(comboboxes[0])
    const deptOptions = await screen.findAllByText('质量保证部')
    await user.click(deptOptions[deptOptions.length - 1])

    await waitFor(() => {
      const empReqs = recorder.byPath('/api/v1/hr/employees')
      expect(empReqs).toHaveLength(1)
      expect(empReqs[0].searchParams.get('department')).toBe('质量保证部')
      expect(empReqs[0].searchParams.get('page_size')).toBe('100')
    })
  })

  it('TrainingNotificationPage (/hr/training/notification)：拉取部门与带 dept URL 参数时自动拉取讲师员工并回填主题', async () => {
    const recorder = createRequestRecorder()
    setTestNavigation({
      search: 'dept=%E8%B4%A8%E9%87%8F%E4%BF%9D%E8%AF%81%E9%83%A8&subject=%E5%81%8F%E5%B7%AE%E8%B0%83%E6%9F%A5%E5%9F%B9%E8%AE%AD&method=%E9%9D%A2%E6%8E%88',
    })
    server.use(
      ...createHrHandlers(recorder, {
        departments: [buildDepartment({ id: 'd-qa', name: '质量保证部', code: 'QA' })],
        employees: [
          buildEmployee({
            id: 'emp-t1',
            employee_number: 'E301',
            name: '周讲师',
            department: '质量保证部',
          }),
        ],
      }),
    )

    renderWithProviders(<TrainingNotificationPage />)

    expect(await screen.findByDisplayValue('偏差调查培训')).toBeInTheDocument()

    await waitFor(() => {
      const deptReqs = recorder.byPath('/api/v1/hr/departments')
      expect(deptReqs).toHaveLength(1)
      expect(deptReqs[0].searchParams.get('page_size')).toBe('100')
    })

    await waitFor(() => {
      const empReqs = recorder.byPath('/api/v1/hr/employees')
      expect(empReqs).toHaveLength(1)
      expect(empReqs[0].searchParams.get('department')).toBe('质量保证部')
      expect(empReqs[0].searchParams.get('page_size')).toBe('200')
    })
  })

  it('SignInSheetPage (/hr/training/sign-in)：挂载并发拉取部门列表与员工列表', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createHrHandlers(recorder, {
        departments: [buildDepartment({ id: 'd-qa', name: '质量保证部', code: 'QA' })],
        employees: [
          buildEmployee({
            id: 'emp-s1',
            employee_number: 'E401',
            name: '马操作',
            department: '质量保证部',
          }),
        ],
      }),
    )

    renderWithProviders(<SignInSheetPage />)

    expect(screen.getByText('培训签到表')).toBeInTheDocument()

    await waitFor(() => {
      const deptReqs = recorder.byPath('/api/v1/hr/departments')
      expect(deptReqs).toHaveLength(1)
      expect(deptReqs[0].searchParams.get('page_size')).toBe('100')

      const empReqs = recorder.byPath('/api/v1/hr/employees')
      expect(empReqs).toHaveLength(1)
      expect(empReqs[0].searchParams.get('page_size')).toBe('200')
    })
  })
})
