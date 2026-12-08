'use client'

import { Descriptions } from 'antd'
import { UserAvatar } from '@/components/common/UserAvatar'
import { PageContainer, PageHeader, SectionCard, StatusBadge } from '@/components/ui'

export interface ProfileInfo {
  name: string
  username: string | null
  employeeNo: string | null
  department: string | null
  position: string | null
  email: string | null
  mobile: string | null
  authSource: 'local' | 'feishu'
  avatarUrl: string | null
  status?: 'active' | 'disabled'
  mustChangePassword: boolean
}

interface ProfileClientProps {
  user: ProfileInfo
  isSuperuser: boolean
  permissionCount: number
}

const EMPTY = '—'

/**
 * 个人信息（只读，极简双模式布局）。
 */
export function ProfileClient({ user, isSuperuser, permissionCount }: ProfileClientProps) {
  const fields = [
    { key: 'name', label: '姓名', children: user.name || EMPTY },
    { key: 'username', label: '账号', children: user.username || EMPTY },
    { key: 'employee_no', label: '工号', children: <span className="mono-code">{user.employeeNo || EMPTY}</span> },
    { key: 'department', label: '部门', children: user.department || EMPTY },
    { key: 'position', label: '职位', children: user.position || EMPTY },
    { key: 'email', label: '邮箱', children: user.email || EMPTY },
    { key: 'mobile', label: '手机号', children: <span className="mono-code">{user.mobile || EMPTY}</span> },
    {
      key: 'auth_source',
      label: '登录方式',
      children: user.authSource === 'feishu' ? '飞书登录' : '账号密码',
    },
  ]

  return (
    <PageContainer variant="form">
      <PageHeader title="个人信息" />

      <SectionCard>
        <div className="flex flex-wrap items-center gap-4 border-b border-[var(--border-subtle)] pb-5">
          <UserAvatar size={60} name={user.name} src={user.avatarUrl} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[18px] font-semibold text-[var(--text-primary)]">{user.name}</span>
              {user.status && (
                <StatusBadge tone={user.status === 'active' ? 'success' : 'error'}>
                  {user.status === 'active' ? '启用' : '禁用'}
                </StatusBadge>
              )}
              <StatusBadge tone={isSuperuser ? 'brand' : 'neutral'} hideDot>
                {isSuperuser ? '超级管理员' : '普通账号'}
              </StatusBadge>
              {user.mustChangePassword && <StatusBadge tone="warning">待改密</StatusBadge>}
            </div>
            <div className="mt-1 text-[13px] text-[var(--text-secondary)]">
              {user.username || user.email || EMPTY}
            </div>
          </div>
        </div>

        <Descriptions
          className="mt-5"
          column={{ xs: 1, sm: 1, md: 2 }}
          bordered
          size="small"
          items={fields}
        />
      </SectionCard>

      <SectionCard title="权限信息">
        <Descriptions
          column={{ xs: 1, sm: 1, md: 2 }}
          size="small"
          items={[
            {
              key: 'role',
              label: '角色类型',
              children: isSuperuser ? '超级管理员' : '普通账号',
            },
            {
              key: 'count',
              label: '已授权权限',
              children: <span className="tabular-nums-strict font-medium">{permissionCount} 项</span>,
            },
          ]}
        />
      </SectionCard>
    </PageContainer>
  )
}
