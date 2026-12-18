import {
  getHazards,
  getExpiringCertificates,
  getSpecialOperationReports,
  getDailyRiskReports,
} from '@/actions/safety'
import SafetyDashboardWrapper from '@/components/safety/SafetyDashboardWrapper'
import { PageHeader } from '@/components/ui/PageHeader'
import { unwrapResponse } from '@/lib/api/server/base'
import type { SpecialOperationReport, DailyRiskReport, TrainingRecord } from '@/types/safety'

export const dynamic = 'force-dynamic'

interface SectionData<T> {
  ok: boolean
  items: T[]
}

async function settle<T>(
  promise: Promise<{ code: number; data?: T[] | null }>,
  fallback: T[],
): Promise<SectionData<T>> {
  try {
    return { ok: true, items: unwrapResponse<T[]>(await promise) ?? fallback }
  } catch {
    return { ok: false, items: fallback }
  }
}

function isToday(dateStr?: string | null): boolean {
  if (!dateStr) return false
  const today = new Date()
  const d = new Date(dateStr)
  return (
    d.getFullYear() === today.getFullYear() &&
    d.getMonth() === today.getMonth() &&
    d.getDate() === today.getDate()
  )
}

async function fetchDashboardData() {
  const now = new Date()
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`

  const [hazardsRes, certs, specialOps, dailyRisks] = await Promise.all([
    getHazards({ page_size: 200 }),
    settle<TrainingRecord>(getExpiringCertificates(), []),
    settle<SpecialOperationReport>(getSpecialOperationReports({ page_size: 50 }), []),
    settle<DailyRiskReport>(getDailyRiskReports({ page_size: 50, report_date: todayStr }), []),
  ])

  const hazardsAll = unwrapResponse<{ status: string }[]>(hazardsRes) ?? []
  const openHazardCount = hazardsAll.filter(
    (h) => h.status !== 'closed' && h.status !== 'verified'
  ).length

  const todaySpecialOps = specialOps.items.filter((r) => isToday(r.planned_start_time))

  return {
    openHazardCount,
    expiringCerts: certs.items,
    certificatesUnavailable: !certs.ok,
    todaySpecialOps,
    specialOpsUnavailable: !specialOps.ok,
    todayDailyRisks: dailyRisks.items,
    dailyRisksUnavailable: !dailyRisks.ok,
    nowMs: Date.now(),
  }
}

export default async function SafetyPage() {
  const data = await fetchDashboardData()

  return (
    <div className="space-y-6">
      <PageHeader title="安全管理总览" subtitle="实时监控安全管理状态 · 保障安全生产" />
      <SafetyDashboardWrapper data={data} />
    </div>
  )
}
