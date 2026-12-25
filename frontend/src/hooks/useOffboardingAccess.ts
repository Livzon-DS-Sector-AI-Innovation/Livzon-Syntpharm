'use client'

import { usePermission } from '@/hooks/usePermission'
import { HR_PERM } from '@/lib/permissions/codes'

/**
 * HR 离职流程权限聚合 Hook。
 * loading 为 true 时全部能力返回 false，避免受控按钮/页签闪烁。
 */
export function useOffboardingAccess() {
  const { can, loading } = usePermission()

  return {
    loading,
    canRead: !loading && can(HR_PERM.offboardingRead),
    canManage: !loading && can(HR_PERM.offboardingManage),
    canClearance: !loading && can(HR_PERM.offboardingClearance),
    canCertificate: !loading && can(HR_PERM.offboardingCertificate),
    canAction: !loading && can(HR_PERM.offboardingAction),
    canSelf: !loading && can(HR_PERM.offboardingSelf),
    canReadSettings: !loading && can(HR_PERM.systemSettingsRead),
    canReadDepartures: !loading && can(HR_PERM.departureRecordsRead),
  }
}
