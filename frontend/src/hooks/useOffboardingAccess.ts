'use client'

import { useMemo } from 'react'

import { usePermission } from '@/hooks/usePermission'
import { PERM } from '@/lib/permissions/codes'

export interface OffboardingAccess {
  loading: boolean
  /** 离职台账：hr:departure-records:read */
  canViewLedger: boolean
  /** 查看离职流程明细：hr:offboarding:read */
  canReadFlows: boolean
  /** 维护与办结（同步、催办、办结、归档、人员信息、补建）：hr:offboarding:manage */
  canManage: boolean
  /** 办理清退签字：hr:offboarding:clearance */
  canClearance: boolean
  /** 办理离职后手续：hr:offboarding:action */
  canAction: boolean
  /** 生成 / 作废离职证明：hr:offboarding:certificate */
  canCertificate: boolean
  /** 只有员工自助能力，没有任何管理能力 */
  isEmployeeOnly: boolean
  /** 任一管理页签可见 */
  hasManagementAccess: boolean
}

/**
 * 离职管理的访问能力聚合。
 *
 * 页签、按钮、区块显隐全部读同一份结果，避免各处重复判断造成口径漂移。
 * `loading` 期间调用方不要渲染页签 / 按钮，避免「先出现再消失」。
 */
export function useOffboardingAccess(): OffboardingAccess {
  const { can, loading } = usePermission()

  return useMemo(() => {
    const canViewLedger = can(PERM.departureRecordsRead)
    const canReadFlows = can(PERM.offboardingRead)
    const canManage = can(PERM.offboardingManage)
    const canClearance = can(PERM.offboardingClearance)
    const canAction = can(PERM.offboardingAction)
    const canCertificate = can(PERM.offboardingCertificate)
    const hasManagementAccess = canViewLedger || canReadFlows || canManage

    return {
      loading,
      canViewLedger,
      canReadFlows,
      canManage,
      canClearance,
      canAction,
      canCertificate,
      isEmployeeOnly: !hasManagementAccess,
      hasManagementAccess,
    }
  }, [can, loading])
}