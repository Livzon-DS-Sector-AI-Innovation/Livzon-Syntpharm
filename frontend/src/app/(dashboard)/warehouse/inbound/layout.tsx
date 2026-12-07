import type { ReactNode } from 'react'

import { InboundNav } from '@/components/warehouse/InboundNav'

export const dynamic = 'force-dynamic'

export default function WarehouseInboundLayout({ children }: { children: ReactNode }) {
  return (
    <div className="space-y-4">
      <InboundNav />
      {children}
    </div>
  )
}