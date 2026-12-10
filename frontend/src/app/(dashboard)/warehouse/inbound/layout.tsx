import type { ReactNode } from 'react'

export const dynamic = 'force-dynamic'

// 页头与页签放在各子页内（frontend/AGENTS.md「新增页面的步骤」要求每个 page 有独立 h1），
// layout 只负责统一容器间距
export default function WarehouseInboundLayout({ children }: { children: ReactNode }) {
  return <div className="space-y-4">{children}</div>
}