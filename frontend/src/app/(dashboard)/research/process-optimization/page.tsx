import { ProcessOptimizationPage } from '@/components/research/process-optimization'
import { fetchOptimizations } from '@/lib/api/server/research/process-optimization'

export const dynamic = 'force-dynamic'

export default async function ProcessOptimizationPageWrapper() {
  const result = await fetchOptimizations({ page: 1, page_size: 10 })
  
  return (
    <>
      <h1 className="text-2xl font-semibold text-[var(--text-primary)] mb-4">工艺优化</h1>
      <ProcessOptimizationPage
        initialOptimizations={result.items || []}
        initialTotal={result.total || 0}
      />
    </>
  )
}
