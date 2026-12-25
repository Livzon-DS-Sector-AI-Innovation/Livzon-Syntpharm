import { describe, expect, it } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import DepartmentsPage from '@/app/(dashboard)/hr/departments/page'
import EmployeeProfilePage from '@/app/(dashboard)/hr/profile/page'
import { fetchDirectoryDepartments, fetchDirectoryPeople } from '@/lib/api/client/hr'
import { server } from '../../mocks/server'
import {
  buildDirectoryDepartmentNode,
  buildDirectoryPersonItem,
  buildEmployeeProfileDetail,
  buildEmployeeProfileListItem,
  buildOrgDepartmentNode,
  buildOrgSyncStatus,
  createHrHandlers,
} from '../../mocks/handlers/hr'
import { createRequestRecorder, mockHttpError, mockTypedGet } from '../../utils/typed-msw'
import { renderWithProviders } from '../../utils/render'

describe('hr 组织架构与员工档案双波数据接线（#128 / TC-013）', () => {
  it('DepartmentsPage (/hr/departments)：Wave 1 服务端初始取数 + Wave 2 客户端同步状态重取 + 详情抽屉与故障降级', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createHrHandlers(recorder, {
        orgDepartments: [
          buildOrgDepartmentNode({
            id: 'dept-root',
            name: '丽珠合成制药',
            level: 0,
            leader_names: ['总负责人'],
            leader_display: '总负责人',
            children: [
              buildOrgDepartmentNode({
                id: 'dept-qa',
                name: '质量保证部',
                level: 1,
                leader_names: ['周总监'],
                leader_display: '周总监',
                recursive_members_count: 42,
              }),
            ],
          }),
        ],
        orgSyncStatus: buildOrgSyncStatus({
          status: 'success',
          department_count: 8,
          people_count: 120,
        }),
      }),
    )

    // Wave 1：RSC 服务端并发拉取部门树与同步状态
    const ui = await DepartmentsPage()
    expect(recorder.byPath('/api/v1/hr/org/departments')).toHaveLength(1)
    expect(recorder.byPath('/api/v1/hr/org/sync-status')).toHaveLength(1)

    // 切换后端状态响应，钉住 Wave 2 客户端 React Query 重取
    server.use(
      ...createHrHandlers(recorder, {
        orgSyncStatus: buildOrgSyncStatus({
          status: 'success',
          department_count: 11,
          people_count: 158,
        }),
      }),
    )

    const { unmount } = renderWithProviders(ui)

    expect(screen.getByText('丽珠合成制药')).toBeInTheDocument()
    expect(screen.getByText('质量保证部')).toBeInTheDocument()

    // Wave 2 重取生效，更新同步统计
    expect(await screen.findByText(/部门 11 · 人员 158/)).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/hr/org/sync-status').length).toBeGreaterThanOrEqual(2)

    // 点击查看打开部门详情抽屉
    const viewButtons = screen.getAllByRole('button', { name: '查看' })
    await user.click(viewButtons[1])
    expect(await screen.findByText('质量保证部 · 部门详情')).toBeInTheDocument()
    expect(screen.getByText('42 人')).toBeInTheDocument()

    unmount()

    // 500 故障降级：Promise.allSettled 返回空树 + 不可用同步状态，不白屏
    server.use(
      mockHttpError('/api/v1/hr/org/departments', 500),
      mockHttpError('/api/v1/hr/org/sync-status', 500),
    )
    const fallbackUi = await DepartmentsPage()
    renderWithProviders(fallbackUi)
    expect(await screen.findByText('没有匹配的部门')).toBeInTheDocument()
    expect(screen.getByText('同步状态暂时不可用')).toBeInTheDocument()
  })

  it('EmployeeProfilePage (/hr/profile)：Wave 1 三并发 RSC 取数 + Wave 2 部门筛选/搜索重取 + 详情抽屉', async () => {
    const user = userEvent.setup()
    const recorder = createRequestRecorder()
    server.use(
      ...createHrHandlers(recorder, {
        peopleDepartments: [
          buildOrgDepartmentNode({
            id: 'dept-qa',
            name: '质量保证部',
            level: 1,
          }),
          buildOrgDepartmentNode({
            id: 'dept-rd',
            name: '合成研发中心',
            level: 1,
          }),
        ],
        employeeProfiles: [
          buildEmployeeProfileListItem({
            id: 'person-wave1',
            name: '初屏林工',
            department_level1_name: '质量保证部',
            job_title_name: '质量主管',
          }),
        ],
        employeeProfilesTotal: 2,
        orgSyncStatus: buildOrgSyncStatus({ department_count: 9, people_count: 130 }),
        employeeProfileDetail: buildEmployeeProfileDetail({
          id: 'person-wave2',
          name: '重取王工',
          employee_no: 'E202699',
          mobile: '13988887777',
        }),
      }),
    )

    // Wave 1：RSC 服务端并发取部门树、在职员工首屏与同步状态
    const ui = await EmployeeProfilePage({ searchParams: Promise.resolve({}) })
    expect(recorder.byPath('/api/v1/hr/people/departments')).toHaveLength(1)
    const wave1PeopleReqs = recorder.byPath('/api/v1/hr/people')
    expect(wave1PeopleReqs).toHaveLength(1)
    expect(wave1PeopleReqs[0].searchParams.get('status')).toBe('1')
    expect(wave1PeopleReqs[0].searchParams.get('page')).toBe('1')
    expect(wave1PeopleReqs[0].searchParams.get('page_size')).toBe('20')
    expect(recorder.byPath('/api/v1/hr/org/sync-status')).toHaveLength(1)

    // 切换列表返回，校验 Wave 2 客户端按部门筛选与关键词重取
    server.use(
      ...createHrHandlers(recorder, {
        employeeProfiles: [
          buildEmployeeProfileListItem({
            id: 'person-wave2',
            name: '重取王工',
            department_level1_name: '合成研发中心',
            job_title_name: '高级研究员',
          }),
        ],
        employeeProfilesTotal: 1,
        employeeProfileDetail: buildEmployeeProfileDetail({
          id: 'person-wave2',
          name: '重取王工',
          employee_no: 'E202699',
          mobile: '13988887777',
        }),
      }),
    )

    renderWithProviders(ui)

    // Wave 2 首次挂载重取生效
    expect(await screen.findByText('重取王工')).toBeInTheDocument()
    expect(screen.getByText('共 1 人')).toBeInTheDocument()

    // 点击左侧部门树节点，验证 department_id query 参数
    const treeNode = screen.getAllByText('合成研发中心')[0]
    await user.click(treeNode)
    await waitFor(() => {
      const deptReqs = recorder
        .byPath('/api/v1/hr/people')
        .filter((r) => r.searchParams.get('department_id') === 'dept-rd')
      expect(deptReqs.length).toBeGreaterThanOrEqual(1)
      expect(deptReqs[0].searchParams.get('status')).toBe('1')
    })

    // 输入关键词筛选，验证 keyword query 参数
    const searchInput = screen.getByPlaceholderText('搜索姓名、工号、职务、部门')
    await user.type(searchInput, '王工')
    await waitFor(() => {
      const kwReqs = recorder
        .byPath('/api/v1/hr/people')
        .filter((r) => r.searchParams.get('keyword') === '王工')
      expect(kwReqs.length).toBeGreaterThanOrEqual(1)
    })

    // 点击「查看」拉取员工详情抽屉
    await user.click(screen.getByRole('button', { name: '查看' }))
    expect(await screen.findByText('重取王工 · 员工详情')).toBeInTheDocument()
    expect(screen.getByText('E202699')).toBeInTheDocument()
    expect(screen.getByText('13988887777')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/hr/people/person-wave2')).toHaveLength(1)
  })

  it('EmployeeProfilePage (/hr/profile?open_id=...)：支持 open_id 自动开抽屉及 403/500 故障降级', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createHrHandlers(recorder, {
        employeeProfiles: [],
        employeeProfilesTotal: 0,
      }),
    )
    server.use(
      // 保留 /people/departments 静态路由优先于 /people/{person_id} 的 403 覆盖
      mockTypedGet(
        '/api/v1/hr/people/departments',
        () => ({ code: 200, message: 'success', data: { items: [] } }),
        recorder,
      ),
      mockHttpError('/api/v1/hr/people/{person_id}', 403, undefined, 'get', recorder),
    )

    const ui = await EmployeeProfilePage({
      searchParams: Promise.resolve({ open_id: 'ou_no_perm' }),
    })
    renderWithProviders(ui)

    expect(
      await screen.findByText('档案加载失败（可能无查看权限，或该员工已移出目录）'),
    ).toBeInTheDocument()
    expect(screen.getByText('没有匹配的员工')).toBeInTheDocument()
    expect(recorder.byPath('/api/v1/hr/people/ou_no_perm')).toHaveLength(1)
  })

  it('Function Entry：HR 公共目录（fetchDirectoryDepartments / fetchDirectoryPeople）请求与信封解包', async () => {
    const recorder = createRequestRecorder()
    server.use(
      ...createHrHandlers(recorder, {
        directoryDepartments: [
          buildDirectoryDepartmentNode({ id: 'dept-1', name: '质量保证部', code: 'QA' }),
        ],
        directoryPeople: [
          buildDirectoryPersonItem({ id: 'p-1', name: '林质检', employee_no: 'E202601' }),
        ],
        directoryPeopleTotal: 1,
      }),
    )

    const depts = await fetchDirectoryDepartments()
    expect(depts).toHaveLength(1)
    expect(depts[0].name).toBe('质量保证部')

    const peoplePage = await fetchDirectoryPeople({
      keyword: '林',
      department_id: 'dept-1',
      offset: 0,
      limit: 20,
    })
    expect(peoplePage.total).toBe(1)
    expect(peoplePage.items?.[0]?.name).toBe('林质检')

    const peopleReqs = recorder.byPath('/api/v1/hr/directory/people')
    expect(peopleReqs).toHaveLength(1)
    expect(peopleReqs[0].searchParams.get('keyword')).toBe('林')
    expect(peopleReqs[0].searchParams.get('department_id')).toBe('dept-1')
    expect(peopleReqs[0].searchParams.get('limit')).toBe('20')

    server.use(mockHttpError('/api/v1/hr/directory/departments', 500))
    await expect(fetchDirectoryDepartments()).rejects.toThrow()
  })
})
