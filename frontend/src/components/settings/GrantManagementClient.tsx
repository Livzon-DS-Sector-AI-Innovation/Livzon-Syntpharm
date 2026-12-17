'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import { useState,
  type Key } from 'react'
import { useRouter } from 'next/navigation'
import { useQuery,
  useQueryClient } from '@tanstack/react-query'
import {
  Button,
  Checkbox,
  Form,
  Modal,
  Popconfirm,
  Select,
  Space,
  Tag,
  Typography,
} from 'antd'
import { EyeOutlined, PlusOutlined } from '@ant-design/icons'
import {
  batchCreateGrants,
  batchDeleteGrants,
  batchUpdateGrantStatus,
  createGrant,
  deleteGrant,
  fetchDepartmentOptions,
  fetchGrants,
  fetchRoles,
  fetchUserPreview,
  grantAllUsers,
  updateGrant,
} from '@/actions/permission'
import type { BatchResult, DepartmentOption, GrantItem, ScopeType } from '@/types/permission'
import { usePermission } from '@/hooks/usePermission'
import { PERM } from '@/lib/permissions/codes'
import { UserLabel } from '@/components/common/UserAvatar'
import { PersonMultiSelect, PersonSelect } from '@/components/common/PersonSelect'
import { DataTable, FieldHint, StatusBadge, type DataTableColumn } from '@/components/ui'
import { ACCOUNT_STATUS } from './statusMeta'
import { BatchActionBar, BatchDeleteConfirmModal, BatchResultModal } from './BatchOperations'
import { moduleMenus } from '@/lib/menu-config'
import { MODULE_ACCESS_PERMS, SUBMENU_ACCESS_PERMS, canAccess } from '@/lib/permissions/modules'

const { Text } = Typography

const scopeOptions: Array<{ value: ScopeType; label: string }> = [
  { value: 'all', label: '全部数据都能看' },
  { value: 'self', label: '只能看自己录入或负责的' },
  { value: 'department', label: '只能看指定部门的' },
  { value: 'department_and_children', label: '只能看指定部门及其下级的（当前等同上一项）' },
]

export default function GrantManagementClient() {
  const { message, modal } = useAppError()

  // 权限：无「授权管理」权限时隐藏全部写操作入口
  // （前端隐藏只是体验优化，后端 require_permission 仍会拦截绕过前端的调用）
  // 注意：必须放在任何 early return 之前
  const { can, user: currentUser, isSuperuser, loading: permissionLoading } = usePermission()
  const canManage = !permissionLoading && can(PERM.grantManage)
  const queryClient = useQueryClient()
  const router = useRouter()
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<GrantItem | null>(null)
  const [saving, setSaving] = useState(false)
  const [form] = Form.useForm()
  // 默认不限制可见数据（固定 all），需要限制时才展开范围选择
  const [limitScope, setLimitScope] = useState(false)
  // 全员授权：仅新建状态可用，且只允许系统管理员（后端同一口径）
  const [grantAllMode, setGrantAllMode] = useState(false)
  const [keyword, setKeyword] = useState('')
  // 生效预览：选一个用户，看其当前权限下能进哪些模块/页面
  const [previewOpen, setPreviewOpen] = useState(false)
  const [previewUserId, setPreviewUserId] = useState<string | undefined>()
  // 批量操作：选中项 + 结果汇总 + 删除强确认
  const [selectedRowKeys, setSelectedRowKeys] = useState<Key[]>([])
  const [batching, setBatching] = useState(false)
  const [batchResult, setBatchResult] = useState<BatchResult | null>(null)
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false)
  const scopeType = Form.useWatch('scope_type', form)

  const { data: grants = [], isLoading } = useQuery({
    queryKey: ['permission-grants'],
    queryFn: () => fetchGrants(),
  })

  const { data: roles = [] } = useQuery({
    queryKey: ['permission-roles'],
    queryFn: () => fetchRoles(),
  })

  // 用户下拉不再一次性全量拉取（旧实现写死 limit=100，523 个账号里大半选不到），
  // 改由 PersonSelect 分页 + 服务端搜索按需取数。
  const { data: departments = [] } = useQuery<DepartmentOption[]>({
    queryKey: ['permission-department-options'],
    queryFn: fetchDepartmentOptions,
    staleTime: 5 * 60_000,
  })

  // 数据范围存的是「部门编码」（hr.departments.code），DepartmentTreeSelect 只写 id/name，
  // 因此这里保留按 code 取值的受限下拉，不做替换。
  const departmentOptions = departments.map((d) => ({ value: d.code, label: `${d.name}（${d.code}）` }))

  // 模块代表：系统管理员可在本页直接授予/移除（2026-11-30 口径）；
  // 非超管的平台管理员仍禁用（后端 can_assign_delegates 不认这类身份）。
  // 全员授权会一次性写给全部账号：超管角色、模块负责人、模块代表角色一律
  // 不可选（后端同一口径硬拒），避免点到才报错。
  const allModeBlocked = grantAllMode && !editing
  const roleOptions = roles
    .filter(
      (r) =>
        !allModeBlocked ||
        (!r.is_superuser && r.role_type !== 'owner' && r.role_type !== 'delegate'),
    )
    .map((r) => ({
      value: r.id,
      label: `${r.name}（${r.code}）`,
      disabled: r.role_type === 'delegate' && !isSuperuser,
    }))

  // 生效预览：选定用户后拉其权限，算出可见模块/页面
  const { data: previewData } = useQuery({
    queryKey: ['permission-preview', previewUserId],
    queryFn: () => fetchUserPreview(previewUserId as string),
    enabled: !!previewUserId,
  })
  const previewGranted = new Set(previewData?.permissions ?? [])
  const previewIsSuper = previewData?.is_superuser ?? false
  const previewVisibleModules = moduleMenus
    .filter((m) => canAccess(previewGranted, previewIsSuper, MODULE_ACCESS_PERMS[m.key]))
    .map((m) => m.label)
  const previewVisibleSubmenus = moduleMenus
    .flatMap((m) => m.children ?? [])
    .filter((c) => canAccess(previewGranted, previewIsSuper, SUBMENU_ACCESS_PERMS[c.key]))
    .map((c) => c.label)

  // 列表搜索：用户（姓名/ID）/ 角色（名称/编码）（授权量小，前端过滤即可）
  const query = keyword.trim().toLowerCase()
  const visibleGrants = query
    ? grants.filter((grant) =>
        [grant.user_name, grant.user_id, grant.role_name, grant.role_code].some((value) =>
          (value ?? '').toLowerCase().includes(query),
        ),
      )
    : grants

  const handleCreate = () => {
    setEditing(null)
    form.resetFields()
    form.setFieldsValue({ user_ids: [], scope_type: 'all', scope_dept_codes: [] })
    setLimitScope(false)
    setGrantAllMode(false)
    setModalOpen(true)
  }

  const handleEdit = (record: GrantItem) => {
    setEditing(record)
    // 编辑 = 调整该用户当前生效的全部角色（预填已授角色，可增可减）
    const ownedRoleIds = grants
      .filter((g) => g.user_id === record.user_id && g.status === 'active')
      .map((g) => g.role_id)
    form.setFieldsValue({
      user_id: record.user_id,
      role_ids: ownedRoleIds,
      scope_type: record.scope_type,
      scope_dept_codes: record.scope_dept_codes ?? [],
      status: record.status,
    })
    setLimitScope(record.scope_type !== 'all')
    setModalOpen(true)
  }

  const handleSave = async () => {
    try {
      const values = (await form.validateFields()) as {
        user_id?: string
        user_ids?: string[]
        role_ids: string[]
        scope_type: ScopeType
        scope_dept_codes: string[]
        status?: string
      }
      setSaving(true)
      // 全员授权：目标人群由后端取，先 dry-run 拿到真实人数再二次确认
      if (!editing && grantAllMode) {
        if (!isSuperuser) {
          message.error('全员授权仅限系统管理员')
          return
        }
        const roleIds = values.role_ids ?? []
        const roleNames = roleIds.map((id) => roles.find((r) => r.id === id)?.name ?? id)
        const preflight = await grantAllUsers({ role_ids: roleIds, scope_type: 'all', dry_run: true })
        if (!preflight.ok) {
          message.error(formatError(preflight))
          return
        }
        const summary = preflight.data
        const failures = summary.failed ?? []
        if (failures.length > 0) {
          message.error(
            `以下角色不能用于全员授权：${failures
              .map((item) => `${item.label || item.key}：${item.reason}`)
              .join('；')}`,
          )
          return
        }
        if (summary.created === 0) {
          message.info('所选角色已授给全部账号，无需重复授权')
          setModalOpen(false)
          return
        }
        setModalOpen(false)
        modal.confirm({
          title: '确认给「全员」授予所选角色？',
          width: 520,
          content: (
            <div className="space-y-2 text-[length:var(--fs-body)]">
              <p className="m-0">角色：{roleNames.join('、')}</p>
              <p className="m-0">
                将给全部启用账号授权（HR 在册且已有系统账号，未建号员工不参与）。 命中{' '}
                {summary.target_total} 人：本次将新建 {summary.created} 条，已拥有{' '}
                {summary.existing} 条；跳过本人 {summary.skipped_self} 人、超管{' '}
                {summary.skipped_superadmin} 人。
              </p>
              <Text type="secondary" className="text-[length:var(--fs-caption)]">
                不会自动跟随后续新入职账号；如需撤销，可在授权列表按角色搜索后批量停用或删除。
              </Text>
            </div>
          ),
          okText: '确认全员授权',
          cancelText: '取消',
          okButtonProps: { danger: true },
          onOk: async () => {
            const result = await grantAllUsers({ role_ids: roleIds, scope_type: 'all', dry_run: false })
            if (!result.ok) {
              message.error(formatError(result))
              return
            }
            message.success(
              `全员授权完成：新建 ${result.data.created} 条，已拥有 ${result.data.existing} 条`,
            )
            queryClient.invalidateQueries({ queryKey: ['permission-grants'] })
            queryClient.invalidateQueries({ queryKey: ['users'] })
            router.refresh()
          },
        })
        return
      }
      // 未勾选「限制可见数据」＝ 不限范围（固定 all）
      const scopeTypeValue: ScopeType = limitScope ? values.scope_type : 'all'
      const scopeCodes = limitScope ? values.scope_dept_codes : []
      if (editing) {
        // 编辑：把该用户的角色集合调整成勾选结果 —— 多出的移除、新勾的新增、保留的更新范围/状态
        const targetUserId = editing.user_id
        const userGrants = grants.filter((g) => g.user_id === targetUserId && g.status === 'active')
        const currentRoleIds = new Set(userGrants.map((g) => g.role_id))
        const picked = new Set(values.role_ids ?? [])

        const toAdd = [...picked].filter((id) => !currentRoleIds.has(id))
        // 取消勾选即移除；模块代表同样适用（超管在本页即可移除，2026-11-30）
        const toRemove = userGrants.filter((g) => !picked.has(g.role_id))
        const toKeep = userGrants.filter((g) => picked.has(g.role_id))

        const roleNameOf = (id: string) => roles.find((r) => r.id === id)?.name ?? id
        const failures: string[] = []
        let added = 0
        let removed = 0
        let updated = 0

        for (const g of toRemove) {
          try {
            await deleteGrant(g.id)
            removed += 1
          } catch (error) {
            failures.push(`移除「${g.role_name || roleNameOf(g.role_id)}」：${formatError(error, '失败')}`)
          }
        }

        for (const roleId of toAdd) {
          try {
            await createGrant({
              user_id: targetUserId,
              role_id: roleId,
              scope_type: scopeTypeValue,
              scope_dept_codes: scopeCodes,
            })
            added += 1
          } catch (error) {
            failures.push(`新增「${roleNameOf(roleId)}」：${formatError(error, '失败')}`)
          }
        }

        for (const g of toKeep) {
          const scopeChanged =
            g.scope_type !== scopeTypeValue ||
            JSON.stringify(g.scope_dept_codes ?? []) !== JSON.stringify(scopeCodes)
          const statusChanged = values.status !== undefined && g.status !== values.status
          if (!scopeChanged && !statusChanged) continue
          try {
            await updateGrant(g.id, {
              scope_type: scopeTypeValue,
              scope_dept_codes: scopeCodes,
              status: values.status,
            })
            updated += 1
          } catch (error) {
            failures.push(`更新「${g.role_name || roleNameOf(g.role_id)}」：${formatError(error, '失败')}`)
          }
        }

        if (added + removed + updated === 0 && failures.length > 0) {
          message.error(`保存失败：${failures.join('；')}`)
          return
        }
        const summary = `新增 ${added}，移除 ${removed}，更新 ${updated}`
        if (failures.length > 0) {
          message.warning(`已保存（${summary}）；失败 ${failures.length} 项：${failures.join('；')}`)
        } else {
          message.success(`已保存（${summary}）`)
        }
      } else {
        // 批量授权：多用户 × 多角色一次提交；已拥有的组合由后端幂等跳过
        const result = await batchCreateGrants({
          user_ids: values.user_ids ?? [],
          role_ids: values.role_ids ?? [],
          scope_type: scopeTypeValue,
          scope_dept_codes: scopeCodes,
        })
        if (!result.ok) {
          message.error(formatError(result))
          return
        }
        if (!result.data.succeeded.length && result.data.failed.length) {
          // 全部失败：保留弹窗方便调整（失败原因逐条列出）
          message.error(
            `授权创建失败：${result.data.failed
              .map((item) => `${item.label || item.key}：${item.reason}`)
              .join('；')}`,
          )
          return
        }
        setBatchResult(result.data)
        if (!result.data.failed.length) {
          message.success(`已处理 ${result.data.succeeded.length} 条授权（已拥有的角色不重复创建）`)
        }
      }
      setModalOpen(false)
      queryClient.invalidateQueries({ queryKey: ['permission-grants'] })
      // 授权变更会同时影响两处，这里一并刷新，避免用户还要手动刷页面：
      // ① 用户管理页的「角色」列（同一个 QueryClient，跨页失效）；
      // ② 该用户的可见菜单（dashboard layout 是 RSC，必须 refresh 才会重新下发权限视图）。
      queryClient.invalidateQueries({ queryKey: ['users'] })
      router.refresh()
    } catch (error) {
      if (error instanceof Error) message.error(formatError(error))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (record: GrantItem) => {
    try {
      await deleteGrant(record.id)
      message.success('授权已删除')
      queryClient.invalidateQueries({ queryKey: ['permission-grants'] })
    } catch (error) {
      if (error instanceof Error) message.error(formatError(error))
    }
  }

  const clearSelection = () => setSelectedRowKeys([])

  /** 批量启用 / 停用授权：自己 / 越级 / 最后超管由后端逐条拒绝并返回原因。 */
  const handleBatchStatus = async (status: 'active' | 'disabled') => {
    if (!selectedRowKeys.length) return
    setBatching(true)
    try {
      const result = await batchUpdateGrantStatus(selectedRowKeys.map(String), status)
      if (!result.ok) {
        message.error(formatError(result))
        return
      }
      setBatchResult(result.data)
      clearSelection()
      queryClient.invalidateQueries({ queryKey: ['permission-grants'] })
      if (!result.data.failed.length) {
        message.success(`已${status === 'active' ? '启用' : '停用'} ${result.data.succeeded.length} 条授权`)
      }
    } finally {
      setBatching(false)
    }
  }

  /** 批量删除授权：弹窗列出影响项 + 输入「删除」确认。 */
  const handleBatchDelete = async () => {
    if (!selectedRowKeys.length) return
    setBatching(true)
    try {
      const result = await batchDeleteGrants(selectedRowKeys.map(String))
      if (!result.ok) {
        message.error(formatError(result))
        return
      }
      setDeleteConfirmOpen(false)
      setBatchResult(result.data)
      clearSelection()
      queryClient.invalidateQueries({ queryKey: ['permission-grants'] })
    } finally {
      setBatching(false)
    }
  }

  // 不能操作自己的授权（后端同样会拒绝），前端直接禁止勾选
  const rowSelection = canManage
    ? {
        selectedRowKeys,
        onChange: (keys: Key[]) => setSelectedRowKeys(keys),
        getCheckboxProps: (record: GrantItem) => ({ disabled: record.user_id === currentUser?.id }),
      }
    : undefined

  const selectedGrants = grants.filter((grant) => selectedRowKeys.some((key) => String(key) === grant.id))

  const columns: DataTableColumn<GrantItem>[] = [
    {
      title: '用户',
      key: 'user',
      width: 210,
      // 头像来自 identity.users（授权列表接口已带回 avatar_url），缺失时回退首字
      render: (_: unknown, r: GrantItem) => (
        <UserLabel name={r.user_name} src={r.avatar_url} secondary={r.username} fallback={r.user_id} />
      ),
    },
    {
      title: '角色',
      key: 'role',
      width: 200,
      render: (_: unknown, r: GrantItem) => (
        <div>
          <div className="font-medium text-[var(--color-charcoal)]">{r.role_name || '-'}</div>
          <Text className="text-[length:var(--fs-caption)] text-[var(--color-steel)]">{r.role_code || '-'}</Text>
        </div>
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 90,
      render: (v: string) => {
        const meta = ACCOUNT_STATUS[v as keyof typeof ACCOUNT_STATUS]
        return <StatusBadge tone={meta?.tone ?? 'neutral'}>{meta?.label ?? v}</StatusBadge>
      },
    },
    // 操作列：无管理权限时整列不出现
    ...(canManage
      ? [
          {
            title: '操作',
            key: 'actions',
            width: 160,
            fixed: 'right' as const,
            render: (_: unknown, r: GrantItem) => (
              <Space>
                <Button size="small" onClick={() => handleEdit(r)}>
                  编辑
                </Button>
                <Popconfirm title="确认删除该授权？" onConfirm={() => handleDelete(r)}>
                  <Button size="small" danger>
                    删除
                  </Button>
                </Popconfirm>
              </Space>
            ),
          },
        ]
      : []),
  ]

  return (
    <div className="space-y-4">
      <div>
        <h2 className="m-0 text-[length:var(--fs-title)] font-semibold text-[var(--color-charcoal)]">授权管理</h2>
        <FieldHint className="m-0 mt-1">
          给用户发角色，他就拥有该角色的全部权限；新建授权可一次选多个用户、多个角色。默认不限制可见数据；需要限制时勾选「限制可见数据」。
        </FieldHint>
      </div>

      <DataTable<GrantItem>
        tableId="settings-grants"
        columns={columns}
        dataSource={visibleGrants}
        rowKey="id"
        loading={isLoading}
        rowSelection={rowSelection}
        scroll={{ x: 1000 }}
        search={{ value: keyword, onChange: setKeyword, placeholder: '搜索用户或角色' }}
        onResetFilters={() => setKeyword('')}
        onRefresh={() => void queryClient.invalidateQueries({ queryKey: ['permission-grants'] })}
        toolbarExtra={
          <>
            <BatchActionBar count={selectedRowKeys.length} loading={batching} onClear={clearSelection}>
              <Button size="small" loading={batching} onClick={() => handleBatchStatus('active')}>
                批量启用
              </Button>
              <Button size="small" loading={batching} onClick={() => handleBatchStatus('disabled')}>
                批量停用
              </Button>
              <Button size="small" danger loading={batching} onClick={() => setDeleteConfirmOpen(true)}>
                批量删除
              </Button>
            </BatchActionBar>
            <Button icon={<EyeOutlined />} onClick={() => setPreviewOpen(true)}>
              生效预览
            </Button>
            {canManage && (
              <Button type="primary" icon={<PlusOutlined />} onClick={handleCreate}>
                新建授权
              </Button>
            )}
          </>
        }
        pagination={{ pageSize: 20 }}
      />

      <BatchResultModal result={batchResult} onClose={() => setBatchResult(null)} />
      <BatchDeleteConfirmModal
        open={deleteConfirmOpen}
        items={selectedGrants.map((grant) => ({
          key: grant.id,
          label: (
            <span className="inline-flex min-w-0 items-center gap-2">
              <UserLabel name={grant.user_name} src={grant.avatar_url} fallback={grant.user_id} avatarSize={22} />
              <span className="shrink-0 text-[var(--color-steel)]">
                · {grant.role_name || grant.role_code || '-'}
              </span>
            </span>
          ),
        }))}
        loading={batching}
        onCancel={() => setDeleteConfirmOpen(false)}
        onConfirm={handleBatchDelete}
      />

      <Modal
        title={editing ? '编辑该用户的角色授权' : '批量授权'}
        open={modalOpen}
        onOk={handleSave}
        onCancel={() => {
          setModalOpen(false)
          setGrantAllMode(false)
        }}
        confirmLoading={saving}
        okText="保存"
        cancelText="取消"
        width="min(640px, calc(100vw - 24px))"
      >
        <Form form={form} layout="vertical" style={{ marginTop: 16 }}>
          {editing ? (
            <>
              <Form.Item label="用户">
                <div className="flex min-h-[32px] items-center rounded-md border border-[var(--color-hairline)] px-3 py-1">
                  <UserLabel
                    name={editing.user_name}
                    src={editing.avatar_url}
                    fallback={editing.user_id}
                    avatarSize={24}
                    secondary={
                      [editing.department_name, editing.position_name].filter(Boolean).join(' · ') || undefined
                    }
                  />
                </div>
              </Form.Item>
              <Text className="text-[length:var(--fs-caption)] text-[var(--color-steel)]">
                这里调整的是该用户的全部角色授权：勾选＝新增角色，取消勾选＝移除角色。
              </Text>
            </>
          ) : (
            <>
              {isSuperuser && (
                <Form.Item label="授权范围">
                  <Checkbox
                    checked={grantAllMode}
                    onChange={(event) => setGrantAllMode(event.target.checked)}
                  >
                    授予全部启用账号（全员）
                  </Checkbox>
                </Form.Item>
              )}
              {grantAllMode ? (
                <Text type="secondary" className="block -mt-2 mb-4 text-[length:var(--fs-caption)]">
                  全员 = 当前全部启用账号（HR 在册且已有系统账号，未建号员工不参与）。不会自动跟随
                  后续新入职账号；超管角色、模块负责人 / 代表角色不可全员授予，数据范围固定为全部。
                </Text>
              ) : (
                <Form.Item
                  name="user_ids"
                  label="用户（可多选）"
                  rules={[{ required: true, message: '请选择用户' }]}
                  style={{ width: '100%', maxWidth: 420 }}
                  // 组件回传 { id, name } 数组，表单里只存 id 数组：授权接口只认 id
                  getValueFromEvent={(persons: { id: string }[] | undefined) =>
                    (persons ?? []).map((p) => p.id)
                  }
                >
                  <PersonMultiSelect
                    // 授权要覆盖未绑定飞书的本地账号，故不限制 feishu_bound_only
                    feishuBoundOnly={false}
                    showUsername
                    placeholder="搜索姓名，可一次选多个用户"
                  />
                </Form.Item>
              )}
            </>
          )}
          <Form.Item
            name="role_ids"
            label="角色（可多选）"
            rules={[{ required: true, message: '请选择角色' }]}
          >
            {/* 不设 maxTagCount：已选角色全部显示（标签自动换行），不折叠成 +N */}
            <Select
              mode="multiple"
              showSearch
              optionFilterProp="label"
              options={roleOptions}
              placeholder="可一次选择多个角色"
            />
          </Form.Item>
          <Text type="secondary" className="block -mt-2 mb-4 text-[length:var(--fs-caption)]">
            模块代表可由系统管理员在本页授予/移除，模块负责人也可在「模块配置 → 权限管理」维护。
          </Text>
          {!grantAllMode && (
          <Form.Item
            label="可见数据"
            extra="默认不限制（能看全部数据）。该限制会在各业务模块接入数据权限后生效。"
          >
            <Space orientation="vertical" size={8} style={{ width: '100%' }}>
              <Checkbox
                checked={limitScope}
                onChange={(event) => setLimitScope(event.target.checked)}
              >
                限制可见数据
              </Checkbox>
              {limitScope && (
                <Form.Item
                  name="scope_type"
                  noStyle
                  rules={[{ required: true, message: '请选择可见数据范围' }]}
                >
                  <Select options={scopeOptions} style={{ width: '100%', maxWidth: 360 }} />
                </Form.Item>
              )}
            </Space>
          </Form.Item>
          )}
          {!grantAllMode && limitScope && (scopeType === 'department' || scopeType === 'department_and_children') && (
            <Form.Item name="scope_dept_codes" label="范围部门">
              <Select
                mode="multiple"
                showSearch
                allowClear
                optionFilterProp="label"
                placeholder="选择数据范围部门（可多选）"
                options={departmentOptions}
              />
            </Form.Item>
          )}
          {editing && (
            <Form.Item name="status" label="状态">
              <Select
                options={[
                  { value: 'active', label: '启用' },
                  { value: 'disabled', label: '禁用' },
                ]}
              />
            </Form.Item>
          )}
        </Form>
      </Modal>

      <Modal
        title="授权生效预览"
        open={previewOpen}
        onCancel={() => setPreviewOpen(false)}
        footer={null}
        width="min(560px, calc(100vw - 24px))"
      >
        <PersonSelect
          allowClear
          feishuBoundOnly={false}
          showUsername
          placeholder="选择用户，查看其当前权限下能访问的模块 / 页面"
          value={previewUserId}
          onChange={(person) => setPreviewUserId(person?.id)}
        />
        <div className="mt-4">
          {previewData && (
            <>
              {previewIsSuper && (
                <Tag color="gold" className="mb-2">超级管理员（拥有全部权限）</Tag>
              )}
              <Text strong className="text-[length:var(--fs-body)]">可见模块：</Text>
              <div className="mt-1">
                {previewVisibleModules.length ? (
                  previewVisibleModules.map((m) => (
                    <Tag key={m} color="blue" className="mb-1">{m}</Tag>
                  ))
                ) : (
                  <span className="text-[length:var(--fs-caption)] text-[var(--color-steel)]">无</span>
                )}
              </div>
              <Text strong className="mt-3 block text-[length:var(--fs-body)]">可见后台页面：</Text>
              <div className="mt-1">
                {previewVisibleSubmenus.length ? (
                  previewVisibleSubmenus.map((s) => (
                    <Tag key={s} color="green" className="mb-1">{s}</Tag>
                  ))
                ) : (
                  <span className="text-[length:var(--fs-caption)] text-[var(--color-steel)]">无</span>
                )}
              </div>
            </>
          )}
        </div>
      </Modal>
    </div>
  )
}
