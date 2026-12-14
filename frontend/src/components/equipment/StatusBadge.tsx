'use client'

import { StatusBadge as UiStatusBadge } from '@/components/ui'
import type { StatusTone } from '@/lib/status'
import { EquipmentStatus } from '@/types/equipment/generated-bridge'

interface StatusBadgeProps {
  status: EquipmentStatus
}

/**
 * 设备状态徽标：保留设备域的展示文案，渲染统一委托 `components/ui/StatusBadge`。
 * 颜色只走全站语义 tone，不再维护模块内色板（原 #10b981 / #6366f1 等硬编码）。
 */
const STATUS_META: Record<EquipmentStatus, { tone: StatusTone; icon: string; label: string }> = {
  '在用': { tone: 'success', icon: '🟢', label: '运行中' },
  '备用': { tone: 'info', icon: '🔵', label: '待命' },
  '维修中': { tone: 'warning', icon: '🟠', label: '维护' },
  '停用': { tone: 'neutral', icon: '⚪', label: '离线' },
  '报废': { tone: 'error', icon: '🔴', label: '已报废' },
}

export function StatusBadge({ status }: StatusBadgeProps) {
  const meta = STATUS_META[status]

  // 后端新增枚举值时兜底：不崩、不猜语义，直接展示原值
  if (!meta) {
    return <UiStatusBadge tone="neutral">⚪ {status}</UiStatusBadge>
  }

  return (
    <UiStatusBadge tone={meta.tone}>
      {meta.icon} {meta.label}
    </UiStatusBadge>
  )
}
