'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import { useState,
  type Key,
  type PointerEvent as ReactPointerEvent } from 'react'
import Link from 'next/link'
import { useQuery,
  useQueryClient } from '@tanstack/react-query'
import {
  Alert,
  Button,
  Dropdown,
  Empty,
  Form,
  Input,
  Modal,
  Popconfirm,
  Select,
  Space,
  Switch,
  Tag,
  Tooltip,
  Typography,
} from 'antd'
import type { MenuProps } from 'antd'
import {
  KeyOutlined,
  LogoutOutlined,
  MoreOutlined,
  PlusOutlined,
  ProfileOutlined,
  UserSwitchOutlined,
} from '@ant-design/icons'
import {
  batchDeleteUsers,
  batchUpdateUserStatus,
  createUser,
  deleteUser,
  getUsers,
  listSessions,
  resetUserPassword,
  revokeSession,
  revokeUserSessions,
  unbindFeishuUser,
  updateUser,
} from '@/actions/users'
import { createGrant, fetchRoles } from '@/actions/permission'
import { UserAvatar, UserLabel } from '@/components/common/UserAvatar'
import { DataUnavailable } from '@/components/common/DataUnavailable'
import { DataTable, StatusBadge, type DataTableColumn } from '@/components/ui'
import { ACCOUNT_STATUS } from './statusMeta'
import type {
  LocalUserCreate,
  UserBatchStatusResult,
  UserManagementItem,
  UserManagementListResponse,
  UserManagementUpdate,
  UserSession,
} from '@/types/users'
import type { RoleDetail } from '@/types/permission'
import { usePermission } from '@/hooks/usePermission'
import { PERM } from '@/lib/permissions/codes'
import { invalidateUserDirectoryQueries } from '@/lib/query/userDirectory'
import { BatchActionBar, BatchDeleteConfirmModal } from './BatchOperations'

const { Text } = Typography

const statusOptions = [
  { value: 'active', label: '启用' },
  { value: 'disabled', label: '禁用' },
]

// 登录来源：值由后端登录链路写入（本地建号 = local、飞书首次登录自动建号 = feishu），
// 属代码决定的技术字段，这里只做显示层中文映射，不做成可配字典。
const AUTH_SOURCE_LABEL: Record<string, string> = {
  local: '本地账号',
  feishu: '飞书',
}

type AuthSourceValue = 'local' | 'feishu'

/** 统一时间展示：YYYY-MM-DD HH:mm（避免 toLocaleString 在不同环境格式不一致）。 */
function formatDateTime(value: string | null | undefined): string {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

// 选项从上面的映射派生，中文名只写一份
const authSourceOptions = (['local', 'feishu'] as const).map((value) => ({
  value,
  label: AUTH_SOURCE_LABEL[value],
}))

export default function UserManagementClient() {
  const { message } = useAppError()
  const queryClient = useQueryClient()

  // 权限：无「用户管理」权限时隐藏全部写操作入口
  // （前端隐藏只是体验优化，后端 require_permission 仍会拦截绕过前端的调用）
  // 注意：必须放在任何 early return 之前，否则违反 Hooks 调用顺序规则
  const { can, isSuperuser, user: currentUser, loading: permissionLoading } = usePermission()
  const canManage = !permissionLoading && can(PERM.userManage)
  // 删除账号仅限超级管理员：普通账号管理员有 platform:user:manage，但不能删除
  const canDelete = !permissionLoading && isSuperuser

  const [modalOpen, setModalOpen] = useState(false)
  const [editingUser, setEditingUser] = useState<UserManagementItem | null>(null)
  const [saving, setSaving] = useState(false)
  // 编辑弹窗内的「账号操作」：生成随机密码 / 解绑飞书
  const [resetting, setResetting] = useState(false)
  const [unbinding, setUnbinding] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  // 一次性展示的随机密码：后端不落库明文，关掉弹窗就再也看不到
  const [oneTimePassword, setOneTimePassword] = useState<{
    name: string
    username: string
    password: string
    /** 头像地址：创建/重置密码两处都取当前用户记录里的飞书头像 */
    avatarSrc: string | null
  } | null>(null)
  const [keyword, setKeyword] = useState('')
  // 输入态与查询态分离：搜索框只在回车/清空时提交，避免每敲一个字就请求后端
  const [keywordInput, setKeywordInput] = useState('')
  const [authSource, setAuthSource] = useState<AuthSourceValue | undefined>()
  // 运营筛选：待改密 / 未绑定飞书（互斥单选）
  const [pendingFilter, setPendingFilter] = useState<'pending_change' | 'unbound' | undefined>()
  // 服务端分页：页码与页长要进 queryKey，翻页/切条数才会重新请求后端
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  // 在线会话管理：查看某用户的会话列表 + 单条踢下线
  // 删除账号：仅超级管理员，弹窗内需输入用户名二次确认
  const [deleteTarget, setDeleteTarget] = useState<UserManagementItem | null>(null)
  const [deleteConfirmText, setDeleteConfirmText] = useState('')
  const [deleting, setDeleting] = useState(false)
  // 批量启用/禁用：选中行 + 结果汇总（失败项逐条列原因）
  const [selectedRowKeys, setSelectedRowKeys] = useState<Key[]>([])
  const [batching, setBatching] = useState(false)
  const [batchResult, setBatchResult] = useState<UserBatchStatusResult | null>(null)
  // 批量删除：强确认弹窗（列出待删账号 + 输入「删除」）
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false)
  const [sessionUser, setSessionUser] = useState<UserManagementItem | null>(null)
  const [sessions, setSessions] = useState<UserSession[]>([])
  const [sessionsLoading, setSessionsLoading] = useState(false)
  const [form] = Form.useForm()

  const { data, isLoading: loading, error, refetch: refetchUsers } = useQuery({
    queryKey: ['users', keyword, authSource, pendingFilter, page, pageSize],
    queryFn: async (): Promise<UserManagementListResponse> => {
      const result = await getUsers({
        keyword: keyword || undefined,
        auth_source: authSource,
        must_change_password: pendingFilter === 'pending_change' ? true : undefined,
        unbound_only: pendingFilter === 'unbound' ? true : undefined,
        offset: (page - 1) * pageSize,
        limit: pageSize,
      })
      // total 必须一起带出来：它是分页器算页数的唯一依据（以前只取 items，
      // 表格于是只能按 dataSource.length 算成 1 页，翻不到第 2 页）
      return { items: result.items ?? [], total: result.total ?? 0 }
    },
    // 每次进入页面都取最新（在「授权管理」改了角色后回到本页，不该看到旧角色）
    refetchOnMount: 'always',
    staleTime: 0,
  })
  const users = data?.items ?? []
  const total = data?.total ?? 0

  // 新建用户时可「同时授予角色」：拉角色列表供多选
  const { data: roles = [] } = useQuery<RoleDetail[]>({
    queryKey: ['permission-roles'],
    queryFn: () => fetchRoles(),
    staleTime: 5 * 60_000,
  })

  // 批量选择：自己 / 超管 / 系统内置账号不可选。只是体验层，后端批量接口会逐条校验
  // （当前用户来自 usePermission，避免重复请求 ['current-user']）
  const rowSelection = canManage
    ? {
        selectedRowKeys,
        onChange: (keys: Key[]) => setSelectedRowKeys(keys),
        getCheckboxProps: (record: UserManagementItem) => ({
          disabled:
            record.id === currentUser?.id ||
            !!record.is_superuser ||
            (record.username || '').toLowerCase() === 'system_admin',
        }),
      }
    : undefined

  if (error) {
    return <DataUnavailable title="用户列表加载失败" error={error} onRetry={() => void loadUsers()} />
  }

  // 批量删除强确认：按当前页解析姓名；跨页选中时回退 id，避免弹窗出现空白项
  const selectedUserLabels = selectedRowKeys.map((key) => {
    const found = users.find((user) => user.id === String(key))
    return {
      key: String(key),
      label: found ? (
        <UserLabel
          name={found.name}
          src={found.avatar_thumb || found.avatar_url}
          secondary={found.username || undefined}
          avatarSize={22}
        />
      ) : (
        String(key)
      ),
    }
  })

  const loadUsers = () => {
    // 刷新后行可能已变化，清掉选择避免批量操作指向旧数据
    setSelectedRowKeys([])
    refetchUsers()
  }

  /** 筛选条件变化：回到第 1 页并清空跨页选中（否则会对着看不见的行做批量操作）。 */
  const resetPaging = () => {
    setPage(1)
    setSelectedRowKeys([])
  }

  /**
   * 按住表格拖动横向滚动（列多时不必再去拖底部滚动条）。
   *
   * - 只在横向确实溢出的容器上生效；
   * - 移动超过 4px 才认定为拖拽，避免影响单元格点击（编辑 / 启停 / 勾选）；
   * - 按钮、输入框、复选框、开关、下拉等交互元素上不启动，防止抢事件。
   */
  const handleTablePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return

    const target = event.target as HTMLElement
    if (
      target.closest(
        'button, a, input, textarea, select, [role="checkbox"], .ant-checkbox-wrapper, .ant-switch, .ant-select, .ant-dropdown-trigger, .ant-pagination',
      )
    ) {
      return
    }

    // 向上找最近的可横向滚动容器，不依赖 antd 内部类名
    let node: HTMLElement | null = target
    while (node && node !== document.body) {
      const overflowX = getComputedStyle(node).overflowX
      if (node.scrollWidth > node.clientWidth + 1 && (overflowX === 'auto' || overflowX === 'scroll')) break
      node = node.parentElement
    }
    if (!node || node === document.body) return

    const scroller = node
    const startX = event.clientX
    const startScrollLeft = scroller.scrollLeft
    let dragging = false

    const onMove = (ev: PointerEvent) => {
      const delta = ev.clientX - startX
      if (!dragging && Math.abs(delta) < 4) return
      dragging = true
      scroller.scrollLeft = startScrollLeft - delta
      document.body.style.userSelect = 'none'
      document.body.style.cursor = 'grabbing'
    }
    const stop = () => {
      document.removeEventListener('pointermove', onMove)
      document.removeEventListener('pointerup', stop)
      document.removeEventListener('pointercancel', stop)
      document.body.style.userSelect = ''
      document.body.style.cursor = ''
    }

    document.addEventListener('pointermove', onMove)
    document.addEventListener('pointerup', stop)
    document.addEventListener('pointercancel', stop)
  }

  const handleCreate = () => {
    setEditingUser(null)
    form.resetFields()
    form.setFieldsValue({ status: 'active' })
    setModalOpen(true)
  }

  const handleEdit = (record: UserManagementItem) => {
    setEditingUser(record)
    form.setFieldsValue({
      username: record.username,
      name: record.name,
      email: record.email,
      mobile: record.mobile,
      employee_no: record.employee_no,
      department: record.department,
      position: record.position,
      status: record.status,
    })
    setModalOpen(true)
  }

  const handleSave = async () => {
    const values = await form.validateFields().catch(() => null)
    if (!values) return // 表单校验失败：antd 已在字段上提示
    setSaving(true)
    try {
      if (editingUser) {
        const boundToFeishu = !!(editingUser.feishu_open_id || editingUser.feishu_user_id)
        const updateData: UserManagementUpdate = {
          // 账号创建后不可修改：不提交 username
          status: values.status,
          // 已绑定飞书的账号：人员资料以飞书为准，不提交（后端同样会拒绝修改）
          ...(boundToFeishu
            ? {}
            : {
                name: values.name,
                email: values.email || null,
                mobile: values.mobile || null,
                employee_no: values.employee_no || null,
                department: values.department || null,
                position: values.position || null,
              }),
        }
        const result = await updateUser(editingUser.id, updateData)
        if (!result.ok) {
          message.error(formatError(result))
          return
        }
        message.success('用户已更新')
      } else {
        // 一站式授权：表单里「同时授予角色」不作为用户字段提交，单独走 create_grant
        const roleIds: string[] = values.role_ids ?? []
        // 显式构造载荷：表单值里混着 UI 字段（role_ids），不能整体 spread 成 API 请求体
        const createData: LocalUserCreate = {
          username: values.username,
          password: values.password || null,
          name: values.name,
          email: values.email || null,
          mobile: values.mobile || null,
          employee_no: values.employee_no || null,
          department: values.department || null,
          position: values.position || null,
          status: values.status,
        }
        const result = await createUser(createData)
        if (!result.ok) {
          message.error(formatError(result))
          return
        }
        let grantFailed = false
        for (const roleId of roleIds) {
          try {
            await createGrant({
              user_id: result.data.id,
              role_id: roleId,
              scope_type: 'all',
              scope_dept_codes: [],
            })
          } catch (e) {
            grantFailed = true
            message.error(formatError(e, '授权失败'))
          }
        }
        message.success(grantFailed ? '用户已创建，但部分角色授权失败' : '用户已创建')
        // 自动生成的初始密码只在创建响应里出现一次：立刻弹窗展示，关掉后就无法再查看
        if (result.data.initial_password) {
          setOneTimePassword({
            name: result.data.name,
            username: result.data.username || '-',
            password: result.data.initial_password,
            avatarSrc: result.data.avatar_thumb || result.data.avatar_url || null,
          })
        }
      }
      setModalOpen(false)
      invalidateUserDirectoryQueries(queryClient)
    } finally {
      setSaving(false)
    }
  }

  const handleStatus = async (record: UserManagementItem) => {
    const nextStatus = record.status === 'active' ? 'disabled' : 'active'
    const result = await updateUser(record.id, { status: nextStatus })
    if (!result.ok) {
      message.error(formatError(result))
      return
    }
    message.success(nextStatus === 'active' ? '用户已启用' : '用户已禁用')
    invalidateUserDirectoryQueries(queryClient)
  }

  /** 批量启用 / 禁用：逐条校验由后端完成，失败项在结果弹窗里列原因。 */
  const handleBatchStatus = async (status: 'active' | 'disabled') => {
    if (!selectedRowKeys.length) return
    setBatching(true)
    try {
      const result = await batchUpdateUserStatus({
        user_ids: selectedRowKeys.map(String),
        status,
      })
      if (!result.ok) {
        message.error(formatError(result))
        return
      }
      setBatchResult(result.data)
      setSelectedRowKeys([])
      invalidateUserDirectoryQueries(queryClient)
      if (!result.data.failed.length) {
        message.success(`已${status === 'active' ? '启用' : '禁用'} ${result.data.succeeded.length} 个账号`)
      }
    } finally {
      setBatching(false)
    }
  }

  /** 批量删除账号：仅超级管理员；弹窗列出待删账号并输入「删除」二次确认。 */
  const handleBatchDelete = async () => {
    if (!selectedRowKeys.length) return
    setBatching(true)
    try {
      const result = await batchDeleteUsers({ user_ids: selectedRowKeys.map(String) })
      if (!result.ok) {
        message.error(formatError(result))
        return
      }
      setBatchDeleteOpen(false)
      setBatchResult(result.data)
      const deletedCount = result.data.succeeded.length
      setSelectedRowKeys([])
      // 本页的行被删空：回到上一页，避免停在空表（第 1 页保持不动）
      if (deletedCount >= users.length && page > 1) {
        setPage(page - 1)
      }
      invalidateUserDirectoryQueries(queryClient)
      if (!result.data.failed.length) {
        message.success(`已删除 ${deletedCount} 个账号`)
      }
    } finally {
      setBatching(false)
    }
  }

  /** 删除账号：软删除不可恢复，需在弹窗里输入用户名二次确认。 */
  const handleDelete = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      const result = await deleteUser(deleteTarget.id)
      if (!result.ok) {
        message.error(formatError(result))
        return
      }
      message.success(`账号「${deleteTarget.username || deleteTarget.name}」已删除`)
      setDeleteTarget(null)
      setDeleteConfirmText('')
      // 删掉的是本页最后一行：留在当前页只会看到空表，回退一页（第 1 页保持不动）
      if (users.length <= 1 && page > 1) {
        setPage(page - 1)
      }
      invalidateUserDirectoryQueries(queryClient)
    } finally {
      setDeleting(false)
    }
  }

  /** 生成随机初始密码：明文只在本响应里返回一次，必须当场展示。 */
  const handleGeneratePassword = async () => {
    if (!editingUser) return
    setResetting(true)
    try {
      const result = await resetUserPassword(editingUser.id, {})
      if (!result.ok) {
        message.error(formatError(result))
        return
      }
      const generated = result.data.password
      if (!generated) {
        // 后端未回传明文（理论上只在「指定密码」时发生）→ 不要假装看到了密码
        message.warning(result.data.message || '密码已重置')
        return
      }
      setOneTimePassword({
        name: editingUser.name,
        username: editingUser.username || '-',
        password: generated,
        avatarSrc: editingUser.avatar_thumb || editingUser.avatar_url || null,
      })
      invalidateUserDirectoryQueries(queryClient)
    } finally {
      setResetting(false)
    }
  }

  const handleUnbind = async () => {
    if (!editingUser) return
    const userId = editingUser.id
    setUnbinding(true)
    try {
      const result = await unbindFeishuUser(userId)
      if (!result.ok) {
        message.error(formatError(result))
        return
      }
      message.success(
        result.data.account_deleted ? '已解绑并删除该飞书账号' : '已解绑飞书账号',
      )
      // 先把后端返回的最新行写回当前列表缓存，弹窗关闭后表格立即反映结果：
      // 飞书创建的账号已被软删 → 移除该行；本地账号 → 更新为「未绑定」。
      // 缓存形状是 { items, total }（服务端分页），key 必须与 useQuery 完全一致才命得中。
      const listKey = ['users', keyword, authSource, pendingFilter, page, pageSize] as const
      queryClient.setQueryData<UserManagementListResponse>(listKey, (prev) => {
        if (!prev) return prev
        const items = result.data.account_deleted
          ? prev.items.filter((row) => row.id !== userId)
          : prev.items.map((row) => (row.id === userId ? { ...row, ...result.data } : row))
        return {
          items,
          // 账号被软删后总行数同步减一，否则页码会多出一页空页
          total: result.data.account_deleted ? Math.max(prev.total - 1, 0) : prev.total,
        }
      })
      setModalOpen(false)
      setEditingUser(null)
      await invalidateUserDirectoryQueries(queryClient)
    } finally {
      setUnbinding(false)
    }
  }

  const handleForceLogout = async () => {
    if (!editingUser) return
    setLoggingOut(true)
    try {
      const result = await revokeUserSessions(editingUser.id)
      if (!result.ok) {
        message.error(formatError(result))
        return
      }
      message.success(
        result.data.revoked > 0 ? `已强制下线 ${result.data.revoked} 个会话` : '该用户当前无在线会话',
      )
    } finally {
      setLoggingOut(false)
    }
  }

  /** 打开某用户的在线会话列表（拉全量会话后按 user_id 过滤）。 */
  const handleOpenSessions = async (record: UserManagementItem) => {
    setSessionUser(record)
    setSessions([])
    setSessionsLoading(true)
    try {
      const result = await listSessions()
      if (!result.ok) {
        message.error(formatError(result))
        return
      }
      setSessions(result.data.filter((session) => session.user_id === record.id))
    } finally {
      setSessionsLoading(false)
    }
  }

  /** 踢掉单个会话。 */
  const handleKickSession = async (jti: string) => {
    const result = await revokeSession(jti)
    if (!result.ok) {
      message.error(formatError(result))
      return
    }
    message.success('已踢下线')
    setSessions((prev) => prev.filter((s) => s.jti !== jti))
  }

  /** 会话弹窗内的「全部下线」。 */
  const handleKickAllSessions = async () => {
    if (!sessionUser) return
    const result = await revokeUserSessions(sessionUser.id)
    if (!result.ok) {
      message.error(formatError(result))
      return
    }
    message.success(
      result.data.revoked > 0 ? `已强制下线 ${result.data.revoked} 个会话` : '该用户当前无在线会话',
    )
    setSessions([])
  }

  // 已绑定飞书的账号：人员资料由飞书同步，编辑时置灰
  const isFeishuUser = !!(editingUser?.feishu_open_id || editingUser?.feishu_user_id)
  // 角色只读展示：真实角色来自「授权管理」，不在此处编辑
  const editingRoles = editingUser?.roles ?? []

  const columns: DataTableColumn<UserManagementItem>[] = [
    {
      title: '姓名 / 账号',
      key: 'name',
      width: 220,
      // 姓名与账号合并为一列：姓名来自 HR 档案（优先级最高），账号是登录凭据。
      // 姓名同时是「查看档案」入口（链接而非按钮）：只读管理员没有 canManage，
      // 但看档案是只读操作，不应被操作列的权限连带挡住。
      render: (_: unknown, record: UserManagementItem) => {
        const profileHref =
          record.has_profile && record.feishu_open_id
            ? `/hr/profile?open_id=${encodeURIComponent(record.feishu_open_id)}`
            : null
        const label = (
          <UserLabel name={record.name} src={record.avatar_thumb ?? record.avatar_url} avatarSize={26} />
        )
        return (
          <Tooltip title={record.name || '-'} placement="topLeft">
            <div className="min-w-0">
              <span className="block max-w-full truncate">
                {profileHref ? (
                  <Link
                    href={profileHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex max-w-full items-center text-[var(--color-primary)] hover:underline"
                  >
                    {label}
                  </Link>
                ) : (
                  label
                )}
              </span>
              <span className="mt-0.5 block truncate text-[length:var(--fs-caption)] text-[var(--color-steel)]">
                {record.username || '未分配账号'}
              </span>
            </div>
          </Tooltip>
        )
      },
    },
    {
      title: '部门',
      dataIndex: 'department',
      key: 'department',
      width: 150,
      ellipsis: true,
      render: (department: string | null) => <span className="text-[length:var(--fs-body)]">{department || '-'}</span>,
    },
    {
      title: '角色',
      key: 'roles',
      width: 220,
      // 角色来自权限管理的授权（含模块归属），空值显示「—」而不是空白
      render: (_: unknown, record: UserManagementItem) => {
        const details = record.role_details ?? []
        if (details.length === 0) return <span className="text-[length:var(--fs-body)] text-[var(--color-steel)]">—</span>
        return (
          <Space size={[4, 4]} wrap>
            {details.map((role) => (
              <Tooltip key={role.id} title={role.module_name ? `模块：${role.module_name}` : '平台角色'}>
                <Tag color={role.module_code ? undefined : 'blue'}>{role.name}</Tag>
              </Tooltip>
            ))}
          </Space>
        )
      },
    },
    {
      title: '是否在职',
      key: 'employment',
      width: 120,
      // 口径：实时取 HR 档案的 is_current（在册 = 在职）；与账号启用/停用是两个概念
      render: (_: unknown, record: UserManagementItem) => {
        if (!record.has_profile) {
          return (
            <Tooltip title="该账号未匹配到 HR 员工档案（按飞书 open_id 关联）">
              <Tag>未建档案</Tag>
            </Tooltip>
          )
        }
        return record.employment_status === 'active' ? (
          <StatusBadge tone="success">在职</StatusBadge>
        ) : (
          <StatusBadge tone="neutral">已离职/调出</StatusBadge>
        )
      },
    },
    {
      title: '账号状态',
      dataIndex: 'status',
      width: 130,
      // 账号自身的启用/停用，与「是否在职」分列，避免把离职当成停用去操作
      render: (status: string, record: UserManagementItem) => (
        <Space size={4}>
          {/* 只有「启用」用绿色；「禁用」是正常业务状态，不用红色制造紧张感 */}
          <StatusBadge tone={ACCOUNT_STATUS[status as keyof typeof ACCOUNT_STATUS]?.tone ?? 'neutral'}>
            {ACCOUNT_STATUS[status as keyof typeof ACCOUNT_STATUS]?.label ?? status}
          </StatusBadge>
          {/* 管理员重置过密码但用户还没改 → 提示该账号仍在用初始密码 */}
          {record.must_change_password && <StatusBadge tone="warning">待改密</StatusBadge>}
        </Space>
      ),
    },
    {
      title: '上次登录',
      dataIndex: 'last_login_at',
      key: 'last_login_at',
      width: 170,
      render: (value: string | null) => (
        <span className="text-[length:var(--fs-caption)] text-[var(--color-steel)]">
          {value ? formatDateTime(value) : '从未登录'}
        </span>
      ),
    },
    // 操作列：行内只留高频的「编辑 + 启停」；会话 / 删除收进「⋯」菜单
    ...(canManage
      ? [
          {
            title: '操作',
            key: 'actions',
            width: 180,
            fixed: 'right' as const,
            render: (_: unknown, record: UserManagementItem) => {
              const menuItems: MenuProps['items'] = []
              // 人员资料以 HR 档案为准：直接跳档案页定位，不在本地弹窗重复展示
              if (record.has_profile && record.feishu_open_id) {
                menuItems.push({
                  key: 'profile',
                  icon: <ProfileOutlined />,
                  label: '查看档案',
                  onClick: () => {
                    window.open(
                      `/hr/profile?open_id=${encodeURIComponent(record.feishu_open_id ?? '')}`,
                      '_blank',
                      'noopener,noreferrer',
                    )
                  },
                })
              }
              menuItems.push({
                key: 'sessions',
                icon: <LogoutOutlined />,
                label: '查看会话',
                onClick: () => handleOpenSessions(record),
              })
              if (canDelete) {
                menuItems.push({ type: 'divider' })
                menuItems.push({
                  key: 'delete',
                  danger: true,
                  label: '删除账号',
                  onClick: () => {
                    setDeleteConfirmText('')
                    setDeleteTarget(record)
                  },
                })
              }
              return (
                <Space size={4} wrap={false} className="whitespace-nowrap">
                  <Button size="small" onClick={() => handleEdit(record)}>
                    编辑
                  </Button>
                  <Popconfirm
                    title={
                      record.status === 'active'
                        ? '确认禁用该用户？禁用后无法登录。'
                        : '确认启用该用户？'
                    }
                    onConfirm={() => handleStatus(record)}
                    okText="确定"
                    cancelText="取消"
                  >
                    <Switch
                      size="small"
                      checked={record.status === 'active'}
                      checkedChildren="启用"
                      unCheckedChildren="禁用"
                    />
                  </Popconfirm>
                  <Dropdown trigger={['click']} menu={{ items: menuItems }}>
                    <Button size="small" icon={<MoreOutlined />} aria-label="更多操作" />
                  </Dropdown>
                </Space>
              )
            },
          },
        ]
      : []),
  ]

  return (
    <>
      <div className="cursor-grab" onPointerDown={handleTablePointerDown}>
        <DataTable<UserManagementItem>
          tableId="settings-users"
          serverSide
          columns={columns}
          dataSource={users}
          rowKey="id"
          loading={loading}
          rowSelection={rowSelection}
          // 固定操作列需要明确的滚动宽度，否则「编辑 / 启停 / ⋯」会被挤断
          // 列宽合计：多选 50 + 姓名账号 220 + 部门 150 + 是否在职 120 + 账号状态 130 + 上次登录 170 + 操作 180
          scroll={{ x: 1020 }}
          search={{
            value: keywordInput,
            onChange: (value) => {
              setKeywordInput(value)
              if (!value) {
                setKeyword('')
                resetPaging()
              }
            },
            onSearch: (value) => {
              setKeyword(value)
              resetPaging()
            },
            placeholder: '搜索姓名、账号、邮箱',
          }}
          filters={[
            { key: 'authSource', label: '登录来源', type: 'select', options: authSourceOptions },
            {
              key: 'pendingFilter',
              label: '账号属性',
              type: 'select',
              options: [
                { value: 'pending_change', label: '待改密' },
                { value: 'unbound', label: '未绑定飞书' },
              ],
            },
          ]}
          filterValues={{ authSource, pendingFilter }}
          onFilterChange={(key, value) => {
            if (key === 'authSource') setAuthSource(value as AuthSourceValue | undefined)
            if (key === 'pendingFilter') {
              setPendingFilter(value as 'pending_change' | 'unbound' | undefined)
            }
            resetPaging()
          }}
          onResetFilters={() => {
            setKeyword('')
            setKeywordInput('')
            setAuthSource(undefined)
            setPendingFilter(undefined)
            resetPaging()
          }}
          onRefresh={loadUsers}
          toolbarExtra={
            <>
              {canManage && (
                <BatchActionBar count={selectedRowKeys.length} loading={batching} onClear={() => setSelectedRowKeys([])}>
                  <Button size="small" loading={batching} onClick={() => handleBatchStatus('active')}>
                    批量启用
                  </Button>
                  <Button size="small" loading={batching} onClick={() => handleBatchStatus('disabled')}>
                    批量禁用
                  </Button>
                  {canDelete && (
                    <Button size="small" danger loading={batching} onClick={() => setBatchDeleteOpen(true)}>
                      批量删除
                    </Button>
                  )}
                </BatchActionBar>
              )}
              {canManage && (
                <Button type="primary" icon={<PlusOutlined />} onClick={handleCreate}>
                  新建用户
                </Button>
              )}
            </>
          }
          pagination={{
            current: page,
            pageSize,
            total,
            onChange: (nextPage, nextPageSize) => {
              // 每页条数变了就回第 1 页，避免落在超出范围的空页上
              setPage(nextPageSize === pageSize ? nextPage : 1)
              setPageSize(nextPageSize)
            },
          }}
          locale={{
            emptyText:
              keyword || authSource || pendingFilter ? (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有符合筛选条件的账号" />
              ) : (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有账号，飞书同步或新建后会出现在这里" />
              ),
          }}
        />
      </div>

      <Modal
        title={editingUser ? '编辑用户' : '新建本地用户'}
        open={modalOpen}
        onOk={handleSave}
        onCancel={() => setModalOpen(false)}
        confirmLoading={saving}
        okText="保存"
        cancelText="取消"
        width="min(640px, calc(100vw - 24px))"
      >
        <Form form={form} layout="vertical" style={{ marginTop: 16 }}>
          {isFeishuUser && (
            <Text type="warning" className="text-[length:var(--fs-body)]">
              该账号已绑定飞书：姓名 / 邮箱 / 手机号 / 工号 / 部门 / 职位由飞书自动同步，不能手工编辑；
              状态仍可修改。
            </Text>
          )}
          <Form.Item
            name="username"
            label="账号"
            rules={
              editingUser
                ? []
                : [
                    { required: true, message: '请输入账号' },
                    {
                      pattern: /^[A-Za-z][A-Za-z0-9]{1,63}$/,
                      message: '只能使用字母和数字，且必须以字母开头（2-64 位）',
                    },
                  ]
            }
            extra={editingUser ? '账号创建后不可修改' : '仅支持字母和数字，需以字母开头'}
          >
            <Input placeholder="请输入登录账号" disabled={!!editingUser} />
          </Form.Item>
          {!editingUser && (
            <Text type="secondary" className="block -mt-2 mb-4 text-[length:var(--fs-caption)]">
              初始密码由系统自动生成，创建成功后只显示一次，该用户首次登录需自行修改密码。
            </Text>
          )}
          <Form.Item
            name="name"
            label="姓名"
            rules={[{ required: true, message: '请输入姓名' }]}
          >
            <Input placeholder="用户姓名" disabled={isFeishuUser} />
          </Form.Item>
          <Space size="large" align="start" wrap>
            <Form.Item label="角色">
              <Space orientation="vertical" size={4}>
                <Space size={4} wrap>
                  {editingRoles.length ? (
                    editingRoles.map((name) => (
                      <Tag color="purple" key={name}>
                        {name}
                      </Tag>
                    ))
                  ) : (
                    <Tag>未授权</Tag>
                  )}
                </Space>
                <Text className="text-[length:var(--fs-caption)] text-[var(--color-steel)]">
                  角色由「权限管理 → 授权管理」分配，此处不可修改 ·{' '}
                  <Link
                    href="/settings/permission?tab=grants"
                    className="text-[var(--color-primary)] hover:underline"
                  >
                    前往授权管理
                  </Link>
                </Text>
              </Space>
            </Form.Item>
            <Form.Item name="status" label="状态" style={{ width: '100%', maxWidth: 160 }}>
              <Select options={statusOptions} />
            </Form.Item>
          </Space>
          {editingUser && (
            // 来源/飞书绑定/创建时间不再占列表列，收敛到这里只读展示（背景信息）
            <Text type="secondary" className="mb-4 block -mt-2 text-[length:var(--fs-caption)]">
              登录来源：{AUTH_SOURCE_LABEL[editingUser.auth_source ?? ''] ?? editingUser.auth_source ?? '-'}
              {' · '}飞书：{editingUser.feishu_open_id || editingUser.feishu_user_id ? '已绑定' : '未绑定'}
              {' · '}创建时间：{formatDateTime(editingUser.created_at)}
              {' · '}上次登录：
              {editingUser.last_login_at ? formatDateTime(editingUser.last_login_at) : '从未登录'}
            </Text>
          )}
          {!editingUser && (
            <Form.Item name="role_ids" label="同时授予角色" className="mb-1">
              <Select
                mode="multiple"
                allowClear
                placeholder="选择角色"
                options={roles
                  .filter((r) => !r.is_superuser)
                  .map((r) => ({ value: r.id, label: `${r.name}（${r.code}）` }))}
              />
            </Form.Item>
          )}
          <Form.Item name="email" label="邮箱">
            <Input placeholder="name@example.com" disabled={isFeishuUser} />
          </Form.Item>
          <Space size="large" align="start" wrap>
            <Form.Item name="mobile" label="手机号" style={{ width: '100%', maxWidth: 180 }}>
              <Input disabled={isFeishuUser} />
            </Form.Item>
            <Form.Item name="employee_no" label="工号" style={{ width: '100%', maxWidth: 180 }}>
              <Input disabled={isFeishuUser} />
            </Form.Item>
          </Space>
          <Space size="large" align="start" wrap>
            <Form.Item name="department" label="部门" style={{ width: '100%', maxWidth: 220 }}>
              <Input disabled={isFeishuUser} />
            </Form.Item>
            <Form.Item name="position" label="职位" style={{ width: '100%', maxWidth: 220 }}>
              <Input disabled={isFeishuUser} />
            </Form.Item>
          </Space>

          {/* 账号操作：随机密码 / 飞书解绑（仅编辑已有用户时） */}
          {editingUser && (
            <div className="mt-2 rounded-md border border-[var(--color-hairline)] p-3">
              <Text strong className="text-[length:var(--fs-body)]">
                账号操作
              </Text>
              <div className="mt-3 space-y-3">
                <div>
                  <Space>
                    <Button
                      icon={<KeyOutlined />}
                      onClick={handleGeneratePassword}
                      loading={resetting}
                      type={editingUser.must_change_password ? 'primary' : 'default'}
                    >
                      生成随机密码
                    </Button>
                    {editingUser.must_change_password && <StatusBadge tone="warning">待改密</StatusBadge>}
                  </Space>
                  <div className="mt-2 text-[length:var(--fs-caption)] text-[var(--color-steel)]">
                    飞书首次登录只自动分配账号（
                    <Text code>{editingUser.username || '未分配'}</Text>
                    ），不发密码；需要账号密码登录时点这里生成。随机密码
                    <Text strong className="text-[length:var(--fs-caption)]">
                      只显示一次
                    </Text>
                    ，请当场复制并发给本人；本人首次登录会被要求修改。
                  </div>
                </div>
                <div>
                  {isFeishuUser ? (
                    <Space>
                      <StatusBadge tone="success">已绑定飞书</StatusBadge>
                      <Popconfirm
                        title={
                          editingUser.auth_source === 'feishu'
                            ? '该账号由飞书首次登录自动创建。解绑将删除此账号及其角色授权，且无法再用飞书登录。确认删除？'
                            : '解绑后该账号将无法用飞书登录，账号本体与角色授权保留。确认解绑？'
                        }
                        onConfirm={handleUnbind}
                        okText={editingUser.auth_source === 'feishu' ? '删除并解绑' : '解绑'}
                        okButtonProps={{ danger: editingUser.auth_source === 'feishu' }}
                        cancelText="取消"
                      >
                        <Button danger loading={unbinding} icon={<UserSwitchOutlined />}>
                          解绑飞书
                        </Button>
                      </Popconfirm>
                    </Space>
                  ) : (
                    <Text className="text-[length:var(--fs-caption)] text-[var(--color-steel)]">
                      未绑定飞书。用户本人首次用飞书登录时自动绑定，管理员不代绑。
                    </Text>
                  )}
                </div>
                <div>
                  <Popconfirm
                    title="强制下线会使其所有登录会话立即失效，确认？"
                    onConfirm={handleForceLogout}
                    okText="强制下线"
                    cancelText="取消"
                  >
                    <Button danger loading={loggingOut} icon={<LogoutOutlined />}>
                      强制下线
                    </Button>
                  </Popconfirm>
                </div>
              </div>
            </div>
          )}
        </Form>
      </Modal>

      {/* 批量启用/禁用结果：成功数 + 失败项逐条原因 */}
      <Modal
        title="批量操作结果"
        open={!!batchResult}
        onCancel={() => setBatchResult(null)}
        footer={[
          <Button key="ok" type="primary" onClick={() => setBatchResult(null)}>
            知道了
          </Button>,
        ]}
        width="min(520px, calc(100vw - 24px))"
      >
        {batchResult && (
          <>
            <Alert
              type={batchResult.failed.length ? 'warning' : 'success'}
              showIcon
              title={
                batchResult.failed.length
                  ? `成功 ${batchResult.succeeded.length} 项，失败 ${batchResult.failed.length} 项`
                  : `成功 ${batchResult.succeeded.length} 项`
              }
              className="mb-3"
            />
            {batchResult.failed.length > 0 && (
              <ul className="max-h-[280px] space-y-1 overflow-auto text-[length:var(--fs-body)]">
                {batchResult.failed.map((item) => (
                  <li key={item.id}>
                    <Text code>{item.username || item.id}</Text>：{item.reason}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </Modal>

      {/* 批量删除账号：仅超级管理员；列出待删账号并要求输入「删除」确认 */}
      <BatchDeleteConfirmModal
        open={batchDeleteOpen}
        items={selectedUserLabels}
        loading={batching}
        onCancel={() => setBatchDeleteOpen(false)}
        onConfirm={handleBatchDelete}
      />

      {/* 删除账号：仅超级管理员；软删除且本人飞书登录可自动恢复，需输入用户名确认 */}
      <Modal
        title="删除账号"
        open={!!deleteTarget}
        onCancel={() => setDeleteTarget(null)}
        onOk={handleDelete}
        okText="确认删除"
        okButtonProps={{
          danger: true,
          disabled:
            !deleteConfirmText || deleteConfirmText !== (deleteTarget?.username || deleteTarget?.name || ''),
          loading: deleting,
        }}
        cancelText="取消"
        width="min(520px, calc(100vw - 24px))"
      >
        <Alert
          type="error"
          showIcon
          title="删除后该账号的角色授权会被清空、在线会话被强制下线"
          description="该账号本人再次用飞书登录时，系统会自动恢复这个账号，但不再有任何权限，需管理员重新授予角色。如需彻底禁止登录，请改用「禁用」。历史单据仍保留其姓名，账号名不会被释放。"
          className="mb-4"
        />
        <div className="flex flex-wrap items-center gap-1 text-[length:var(--fs-body)]">
          <span>请输入{deleteTarget?.username ? '账号' : '姓名'}</span>
          {!deleteTarget?.username && deleteTarget?.name ? (
            <UserAvatar
              name={deleteTarget.name}
              src={deleteTarget.avatar_thumb || deleteTarget.avatar_url}
              size={18}
            />
          ) : null}
          <Text code>{deleteTarget?.username || deleteTarget?.name || '-'}</Text>
          <span>以确认删除：</span>
        </div>
        <Input
          className="mt-2"
          value={deleteConfirmText}
          onChange={(e) => setDeleteConfirmText(e.target.value)}
          placeholder="输入账号"
          autoComplete="off"
        />
      </Modal>

      {/* 一次性密码展示：明文只存在这一刻，后端不落库，关闭后无法查看 */}
      <Modal
        title="随机密码已生成"
        open={!!oneTimePassword}
        onCancel={() => setOneTimePassword(null)}
        footer={[
          <Button key="close" type="primary" onClick={() => setOneTimePassword(null)}>
            我已保存
          </Button>,
        ]}
        mask={{ closable: false }}
        width="min(480px, calc(100vw - 24px))"
      >
        <Alert
          type="warning"
          showIcon
          title="此密码只显示这一次，关闭后无法再次查看"
          description="数据库只保存密码哈希，管理员也无法再看到明文。请立即复制并通过可靠渠道发给本人。"
          className="mb-4"
        />
        {oneTimePassword && (
          <div className="space-y-2">
            <div className="text-[length:var(--fs-body)] text-[var(--color-steel)]">
              <span className="mr-1">账号：</span>
              <UserAvatar name={oneTimePassword.name} src={oneTimePassword.avatarSrc} size={22} />
              <Text strong className="ml-1.5">
                {oneTimePassword.name}
              </Text>
              <Text className="ml-2" code>
                {oneTimePassword.username}
              </Text>
            </div>
            <div className="rounded-md border border-[var(--color-hairline)] bg-[var(--color-surface-soft)] p-3 text-center">
              <Text
                strong
                className="text-[length:var(--fs-dialog)] tracking-wider"
                copyable={{ text: oneTimePassword.password }}
              >
                {oneTimePassword.password}
              </Text>
            </div>
            <div className="text-[length:var(--fs-caption)] text-[var(--color-steel)]">
              该用户首次登录后会被要求立即修改密码（账号 / 邮箱 / 手机号 / 工号均可登录）。
            </div>
          </div>
        )}
      </Modal>

      {/* 在线会话管理：会话列表 + 单条踢下线 */}
      <Modal
        title={
          sessionUser ? (
            <span className="inline-flex items-center gap-2">
              <UserAvatar
                name={sessionUser.name}
                src={sessionUser.avatar_thumb || sessionUser.avatar_url}
                size={22}
              />
              在线会话 — {sessionUser.name}
            </span>
          ) : (
            '在线会话'
          )
        }
        open={!!sessionUser}
        onCancel={() => setSessionUser(null)}
        footer={[
          <Button key="close" onClick={() => setSessionUser(null)}>
            关闭
          </Button>,
          <Popconfirm
            key="kickall"
            title="强制下线其全部会话？"
            onConfirm={handleKickAllSessions}
            okText="全部下线"
            cancelText="取消"
          >
            <Button danger>全部下线</Button>
          </Popconfirm>,
        ]}
        width="min(720px, calc(100vw - 24px))"
      >
        <DataTable<UserSession>
          tableId="settings-user-sessions"
          showTools={false}
          rowKey="jti"
          dataSource={sessions}
          loading={sessionsLoading}
          pagination={false}
          locale={{ emptyText: '该用户当前无在线会话' }}
          scroll={{ x: 'max-content' }}
          columns={[
            {
              title: '登录 IP',
              dataIndex: 'ip_address',
              width: 140,
              render: (v: string | null) => v || '-',
            },
            {
              title: '设备 / 浏览器',
              dataIndex: 'user_agent',
              ellipsis: true,
              render: (v: string | null) => v || '-',
            },
            {
              title: '登录时间',
              dataIndex: 'created_at',
              width: 180,
              render: (v: string) => new Date(v).toLocaleString(),
            },
            {
              title: '操作',
              key: 'action',
              width: 100,
              render: (_: unknown, record: UserSession) => (
                <Popconfirm
                  title="确认踢下线该会话？对应设备将立即失效。"
                  onConfirm={() => handleKickSession(record.jti)}
                  okText="踢下线"
                  cancelText="取消"
                >
                  <Button size="small" danger>
                    踢下线
                  </Button>
                </Popconfirm>
              ),
            },
          ]}
        />
      </Modal>
    </>
  )
}
