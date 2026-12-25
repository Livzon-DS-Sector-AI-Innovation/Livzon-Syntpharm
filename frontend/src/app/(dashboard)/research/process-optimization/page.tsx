import { PageHeader } from '@/components/ui'
import { ProcessOptimizationPage } from '@/components/research/process-optimization'
import { fetchOptimizations } from '@/lib/api/server/research/process-optimization'
import type { ProcessOptimization } from '@/types/research'

export const dynamic = 'force-dynamic'

export default async function ProcessOptimizationPageWrapper() {
  const result = await fetchOptimizations({ page: 1, page_size: 10 })

  return (
    <>
      <PageHeader title="工艺优化" />
      <ProcessOptimizationPage
        initialOptimizations={(result.items || []) as unknown as ProcessOptimization[]}
        initialTotal={result.total || 0}
      />
    </>
  )
}
