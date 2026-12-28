'use client'

import Link from 'next/link'
import { Card, Spin } from 'antd'
import { useQuery } from '@tanstack/react-query'
import { DataUnavailable } from '@/components/common/DataUnavailable'
import { PageContainer, PageHeader, StatCard, StatRow } from '@/components/ui'
import { fetchEnvironmentOverview } from '@/lib/api/client/environment'
import { queryKeys } from '@/lib/query/keys'

export default function EnvironmentOverviewClient() {
  const query = useQuery({
    queryKey: queryKeys.envOverview,
    queryFn: fetchEnvironmentOverview,
  })

  const data = query.data

  return (
    <PageContainer variant="list">
      <PageHeader
        title="环保管理"
        subtitle="检测报告自动识别、危废入库台账、活性炭换炭提醒与自行监测计划对照。"
      />
      {query.isError ? (
        <DataUnavailable error={query.error} onRetry={() => query.refetch()} />
      ) : query.isLoading || !data ? (
        <div className="flex justify-center py-12">
          <Spin />
        </div>
      ) : (
        <div className="space-y-4">
          <StatRow>
            {data.can_view_reports && (
              <StatCard
                label="待核对废气记录"
                value={data.gas_pending_review}
                tone={data.gas_pending_review > 0 ? 'warning' : 'success'}
                hint={`已入账 ${data.gas_confirmed_total} 条`}
              />
            )}
            {data.can_view_reports && (
              <StatCard
                label="待核对废水记录"
                value={data.water_pending_review}
                tone={data.water_pending_review > 0 ? 'warning' : 'success'}
                hint={`已入账 ${data.water_confirmed_total} 条`}
              />
            )}
            {data.can_view_reports && (
              <StatCard
                label="待核对 LDAR 季度"
                value={data.ldar_pending_review}
                tone={data.ldar_pending_review > 0 ? 'warning' : 'default'}
              />
            )}
            {data.can_view_waste && (
              <StatCard
                label="待确认危废消息"
                value={data.waste_pending_count}
                tone={data.waste_pending_count > 0 ? 'warning' : 'success'}
                hint={`疑似重复 ${data.waste_duplicate_count} 条`}
              />
            )}
            {data.can_view_carbon && (
              <StatCard
                label="活性炭逾期 / 30天到期"
                value={`${data.carbon_overdue_count} / ${data.carbon_due_30d_count}`}
                tone={
                  data.carbon_overdue_count > 0
                    ? 'error'
                    : data.carbon_due_30d_count > 0
                      ? 'warning'
                      : 'success'
                }
              />
            )}
            {data.can_view_plan && (
              <StatCard
                label={`${data.plan_year}年自行监测完成率`}
                value={`${data.plan_completion_rate}%`}
                tone={data.plan_completion_rate >= 100 ? 'success' : 'brand'}
                hint={`已完成 ${data.plan_completed_items} / ${data.plan_total_items}`}
              />
            )}
          </StatRow>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {data.can_view_reports && (
              <Link href="/environment/gas">
                <Card hoverable size="small" title="废气检测台账">
                  <span className="text-xs text-[var(--text-secondary)]">批量上传 PDF 识别、核对入账与非甲烷总烃趋势汇总</span>
                </Card>
              </Link>
            )}
            {data.can_view_reports && (
              <Link href="/environment/water">
                <Card hoverable size="small" title="废水检测台账">
                  <span className="text-xs text-[var(--text-secondary)]">批量上传废水 PDF 报告、核对入账与条件导出</span>
                </Card>
              </Link>
            )}
            {data.can_view_reports && (
              <Link href="/environment/ldar">
                <Card hoverable size="small" title="LDAR 检测台账">
                  <span className="text-xs text-[var(--text-secondary)]">季度组件汇总、泄漏率与 VOCs 产生量自动计算</span>
                </Card>
              </Link>
            )}
            {data.can_view_waste && (
              <Link href="/environment/hazardous-waste">
                <Card hoverable size="small" title="危废入库台账">
                  <span className="text-xs text-[var(--text-secondary)]">群消息识别、名称对照表与多维表格双向同步</span>
                </Card>
              </Link>
            )}
            {data.can_view_carbon && (
              <Link href="/environment/activated-carbon">
                <Card hoverable size="small" title="活性炭换炭管理">
                  <span className="text-xs text-[var(--text-secondary)]">换炭周期管理、历史沉淀与到期前 30/15 天飞书提醒</span>
                </Card>
              </Link>
            )}
            {data.can_view_plan && (
              <Link href="/environment/monitoring-plan">
                <Card hoverable size="small" title="自行监测计划">
                  <span className="text-xs text-[var(--text-secondary)]">年度计划导入、自动对照已入账报告与未检清单</span>
                </Card>
              </Link>
            )}
          </div>
        </div>
      )}
    </PageContainer>
  )
}
