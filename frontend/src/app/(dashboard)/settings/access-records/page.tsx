import { getCurrentUser } from '@/actions/auth'
import { AccessRecordsClient, NoAccessResult, SettingsPageHeader } from '@/components/settings'
import { PERM } from '@/lib/permissions/codes'
import { hasPermission } from '@/lib/permissions/server'
import { PageContainer } from '@/components/ui'

export const dynamic = 'force-dynamic'

export default async function SettingsAccessRecordsPage() {
  const user = await getCurrentUser()

  if (!user) {
    return <NoAccessResult title="请先登录" subTitle="登录后即可查看访问记录。" />
  }

  if (!(await hasPermission(PERM.auditRead))) {
    return (
      <NoAccessResult subTitle="查看访问记录需要「操作记录查看」权限，请联系管理员为你的账号分配。" />
    )
  }

  return (
    <PageContainer variant="list">
      <SettingsPageHeader
        title="访问记录"
        description="记录谁在何时访问了哪个页面的哪个功能栏、导出了哪些数据、哪些访问被拒绝，用于行为追溯与数据外带审计。"
      />
      <AccessRecordsClient />
    </PageContainer>
  )
}