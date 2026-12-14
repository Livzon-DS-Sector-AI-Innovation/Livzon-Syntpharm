import {
  getHazards,
  getExpiringCertificates,
  getSpecialOperationReports,
  getDailyRiskReports,
} from '@/actions/safety'
import SafetyDashboardWrapper from '@/components/safety/SafetyDashboardWrapper'
import type { SpecialOperationReport, DailyRiskReport, TrainingRecord } from '@/types/safety'

export const dynamic = 'force-dynamic'
export const revalidate = 60

function isToday(dateStr?: string): boolean {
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

  const [
    hazardsRes,
    expiringCertsRes,
    specialOpReportsRes,
    dailyRiskReportsRes,
  ] = await Promise.all([
    getHazards({ page_size: 200 }),
    getExpiringCertificates().catch(() => ({ data: [] })),
    getSpecialOperationReports({ page_size: 50 }).catch(() => ({ data: [], meta: { total: 0 } })),
    getDailyRiskReports({ page_size: 50, report_date: todayStr }).catch(() => ({ data: [], meta: { total: 0 } })),
  ])

  const hazardsAll = Array.isArray((hazardsRes as { data?: unknown[] }).data)
    ? (hazardsRes as { data: { status: string }[] }).data
    : []
  const openHazardCount = hazardsAll.filter(
    (h) => h.status !== 'closed' && h.status !== 'verified'
  ).length

  const expiringCerts = (Array.isArray(expiringCertsRes?.data) ? expiringCertsRes.data : []) as TrainingRecord[]

  const specialOpReports = (Array.isArray((specialOpReportsRes as { data?: SpecialOperationReport[] }).data)
    ? (specialOpReportsRes as { data: SpecialOperationReport[] }).data
    : []) as SpecialOperationReport[]
  const todaySpecialOps = specialOpReports.filter((r) => isToday(r.planned_start_time))

  const dailyRiskReports = (Array.isArray((dailyRiskReportsRes as { data?: DailyRiskReport[] }).data)
    ? (dailyRiskReportsRes as { data: DailyRiskReport[] }).data
    : []) as DailyRiskReport[]

  return {
    openHazardCount,
    expiringCerts,
    todaySpecialOps,
    todayDailyRisks: dailyRiskReports,
  }
}

export default async function SafetyPage() {
  const data = await fetchDashboardData()

  return <SafetyDashboardWrapper data={data} />
}
