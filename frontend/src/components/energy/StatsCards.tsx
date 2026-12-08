'use client'

import { Skeleton } from 'antd'
import {
  ThunderboltOutlined,
  CloudOutlined,
  FireOutlined,
} from '@ant-design/icons'
import { StatCard, StatRow, type StatTone } from '@/components/ui'
import { EnergyStatistics } from '@/types/energy'

interface StatCardDef {
  key: keyof EnergyStatistics
  title: string
  suffix: string
  icon: React.ReactNode
  tone: StatTone
}

const cards: StatCardDef[] = [
  {
    key: 'total_electricity',
    title: '电力消耗',
    suffix: 'kWh',
    icon: <ThunderboltOutlined />,
    tone: 'brand',
  },
  {
    key: 'total_water',
    title: '水消耗',
    suffix: 'm³',
    icon: <CloudOutlined />,
    tone: 'success',
  },
  {
    key: 'total_steam',
    title: '蒸汽消耗',
    suffix: 't',
    icon: <FireOutlined />,
    tone: 'warning',
  },
  {
    key: 'total_natural_gas',
    title: '天然气消耗',
    suffix: 'Nm³',
    icon: <FireOutlined />,
    tone: 'default',
  },
]

function formatValue(v: number | undefined | null): string {
  if (v == null || Number.isNaN(v)) return '0'
  if (Math.abs(v) >= 1_000_000) return (v / 1_000_000).toFixed(2) + 'M'
  if (Math.abs(v) >= 10_000) return (v / 1_000).toFixed(1) + 'k'
  return v.toLocaleString('zh-CN', { maximumFractionDigits: 2 })
}

interface StatsCardsProps {
  statistics: EnergyStatistics
  loading?: boolean
}

export function StatsCards({ statistics, loading = false }: StatsCardsProps) {
  return (
    <StatRow columns={4}>
      {cards.map((c) => (
        <StatCard
          key={c.key}
          label={c.title}
          icon={c.icon}
          tone={c.tone}
          value={
            loading ? (
              <Skeleton.Input active size="small" style={{ width: 92, height: 22 }} />
            ) : (
              formatValue(statistics[c.key])
            )
          }
          suffix={loading ? undefined : c.suffix}
        />
      ))}
    </StatRow>
  )
}
