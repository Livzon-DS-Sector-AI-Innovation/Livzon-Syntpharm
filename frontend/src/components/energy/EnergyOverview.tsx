'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { useEffect, useMemo, useState } from 'react'
import { Button, Segmented, Select } from 'antd'
import { ReloadOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import { PageContainer, PageHeader } from '@/components/ui'
import { StatsCards } from './StatsCards'
import { TrendChart } from './TrendChart'
import { DistributionChart } from './DistributionChart'
import { useEnergyStore } from '@/stores/energy'
import { EnergyOverviewData, EnergyStatistics, EnergyType, TrendDataPoint } from '@/types/energy'
import { fetchEnergyOverviewClient } from '@/lib/api/client/energy'

type OverviewTimeRange = 'today' | 'week' | 'month'

const EMPTY_STATISTICS: EnergyStatistics = {
  total_electricity: 0,
  total_water: 0,
  total_steam: 0,
  total_natural_gas: 0,
}
const EMPTY_TREND: TrendDataPoint[] = []
const EMPTY_DISTRIBUTION: EnergyOverviewData['distribution'] = []

function resolveStartTime(range: OverviewTimeRange, now: Date): Date {
  if (range === 'today') {
    return new Date(new Date(now).setHours(0, 0, 0, 0))
  }
  const days = range === 'week' ? 7 : 30
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000)
}

export function EnergyOverview() {
  const { message } = useAppError()
  const {
    overviewTimeRange,
    setOverviewTimeRange,
    selectedEnergyType,
    setSelectedEnergyType,
  } = useEnergyStore()

  const [today] = useState(() => {
    const now = new Date()
    return `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`
  })

  const { data, isFetching, isLoading, refetch, error } = useQuery({
    queryKey: ['energy-overview', overviewTimeRange, selectedEnergyType, today],
    queryFn: () => {
      const endTime = new Date()
      return fetchEnergyOverviewClient({
        start_time: resolveStartTime(overviewTimeRange, endTime).toISOString(),
        end_time: endTime.toISOString(),
        energy_type: selectedEnergyType === 'all' ? undefined : selectedEnergyType,
      })
    },
  })

  useEffect(() => {
    if (error) message.error('获取能源数据失败')
  }, [error, message])

  const statistics = data?.summary ?? EMPTY_STATISTICS
  const trendData = data?.trend ?? EMPTY_TREND
  const distributionData = useMemo(
    () =>
      (data?.distribution ?? EMPTY_DISTRIBUTION).map((d) => ({
        name: d.group_key,
        value: d.total_value,
        unit: d.unit,
        energyType: d.energy_type as EnergyType,
      })),
    [data?.distribution],
  )

  return (
    <PageContainer variant="dashboard">
      <PageHeader
        title="能源总览"
        actions={
          <>
            <Segmented
              value={overviewTimeRange}
              onChange={(value) => setOverviewTimeRange(value as OverviewTimeRange)}
              options={[
                { label: '今日', value: 'today' },
                { label: '近7天', value: 'week' },
                { label: '近30天', value: 'month' },
              ]}
            />
            <Select
              value={selectedEnergyType}
              onChange={setSelectedEnergyType}
              style={{ width: 112 }}
              options={[
                { label: '全部能源', value: 'all' },
                { label: '电力', value: 'electricity' },
                { label: '自来水', value: 'water' },
                { label: '蒸汽', value: 'steam' },
                { label: '天然气', value: 'natural_gas' },
              ]}
            />
            <Button
              icon={<ReloadOutlined />}
              onClick={() => void refetch()}
              loading={isFetching}
            >
              刷新
            </Button>
          </>
        }
      />

      <StatsCards statistics={statistics} loading={isLoading} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <TrendChart data={trendData} loading={isLoading} />
        <DistributionChart data={distributionData} loading={isLoading} />
      </div>
    </PageContainer>
  )
}
