'use client'

import { EquipmentStatistics, EquipmentStatus } from '@/types/equipment/generated-bridge'
import { StatCard, StatRow, type StatTone } from '@/components/ui'

interface StatsCardsProps {
  statistics: EquipmentStatistics
  compact?: boolean
  statusFilter: string
  onStatusFilterChange: (status: string) => void
}

const STATUS_CONFIG: Array<{
  key: EquipmentStatus | ''
  label: string
  tone: StatTone
  activeColor: string
}> = [
  { key: '', label: '总数', tone: 'brand', activeColor: 'var(--brand-primary)' },
  { key: '在用', label: '在用', tone: 'success', activeColor: 'var(--sem-success)' },
  { key: '维修中', label: '维修中', tone: 'warning', activeColor: 'var(--sem-warning)' },
  { key: '停用', label: '停用', tone: 'default', activeColor: 'var(--text-secondary)' },
  { key: '报废', label: '报废', tone: 'error', activeColor: 'var(--sem-error)' },
]

export function StatsCards({
  statistics,
  compact = false,
  statusFilter,
  onStatusFilterChange,
}: StatsCardsProps) {
  if (compact) {
    return (
      <div className="flex flex-wrap gap-2">
        {STATUS_CONFIG.map(({ key, label, activeColor }) => {
          const isActive = statusFilter === key
          const value = key === '' ? statistics.total : (statistics.by_status[key] || 0)
          return (
            <button
              key={key}
              type="button"
              onClick={() => onStatusFilterChange(key)}
              className="cursor-pointer rounded-full px-3 py-1 text-[12px] font-medium transition-colors"
              style={{
                background: isActive ? activeColor : 'var(--bg-subtle)',
                border: `1px solid ${isActive ? activeColor : 'var(--border-default)'}`,
                color: isActive ? '#ffffff' : 'var(--text-secondary)',
              }}
            >
              {label}：<span className="tabular-nums-strict font-semibold">{value}</span>
            </button>
          )
        })}
      </div>
    )
  }

  return (
    <StatRow columns={5}>
      {STATUS_CONFIG.map(({ key, label, tone }) => {
        const value = key === '' ? statistics.total : (statistics.by_status[key] || 0)
        return (
          <StatCard
            key={key}
            label={label}
            value={value.toLocaleString()}
            tone={tone}
            active={statusFilter === key}
            onClick={() => onStatusFilterChange(key)}
          />
        )
      })}
    </StatRow>
  )
}
