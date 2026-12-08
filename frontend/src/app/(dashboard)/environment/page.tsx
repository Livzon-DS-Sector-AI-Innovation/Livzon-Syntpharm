import { fetchModuleInfo } from '@/lib/api/server/environment'
import { loadPageData } from '@/lib/api/server/page-data'
import { PageBoundary } from '@/components/common/PageBoundary'
import { PageContainer, PageHeader, SectionCard } from '@/components/ui'

export const dynamic = 'force-dynamic'

export default async function EnvironmentPage() {
  const result = await loadPageData(() => fetchModuleInfo())

  return (
    <PageContainer variant="form">
      <PageHeader title="环保管理" />
      <PageBoundary result={result} level="block">
        {(moduleInfo) => (
          <SectionCard title="模块信息">
            <dl className="divide-y divide-[var(--border-subtle)] rounded-[8px] border border-[var(--border-subtle)] text-[13px]">
              <div className="grid grid-cols-[120px_1fr] items-center">
                <dt className="bg-[var(--bg-subtle)] px-3.5 py-2.5 font-medium text-[var(--text-secondary)]">
                  模块代码
                </dt>
                <dd className="px-3.5 py-2.5 font-mono text-[var(--text-primary)]">
                  {moduleInfo?.code || '—'}
                </dd>
              </div>
              <div className="grid grid-cols-[120px_1fr] items-center">
                <dt className="bg-[var(--bg-subtle)] px-3.5 py-2.5 font-medium text-[var(--text-secondary)]">
                  模块名称
                </dt>
                <dd className="px-3.5 py-2.5 text-[var(--text-primary)]">
                  {moduleInfo?.name || '—'}
                </dd>
              </div>
              <div className="grid grid-cols-[120px_1fr] items-center">
                <dt className="bg-[var(--bg-subtle)] px-3.5 py-2.5 font-medium text-[var(--text-secondary)]">
                  描述
                </dt>
                <dd className="px-3.5 py-2.5 text-[var(--text-primary)]">
                  {moduleInfo?.description || '—'}
                </dd>
              </div>
            </dl>
          </SectionCard>
        )}
      </PageBoundary>
    </PageContainer>
  )
}
