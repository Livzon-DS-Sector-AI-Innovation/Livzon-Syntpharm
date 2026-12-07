'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

const ITEMS = [
  { href: '/warehouse/inbound/raw-materials', label: '原料入库台账' },
  { href: '/warehouse/inbound/tankers', label: '槽车专用表' },
  { href: '/warehouse/inbound/reports', label: '报告单识别' },
  { href: '/warehouse/inbound/tanker-rules', label: '槽车物料规则' },
]

export function InboundNav() {
  const pathname = usePathname()

  return (
    <nav className="flex flex-wrap items-center gap-1 rounded-xl border border-[var(--color-hairline)] bg-white p-1">
      {ITEMS.map((item) => {
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`)
        return (
          <Link
            key={item.href}
            href={item.href}
            className={`rounded-lg px-3 py-1.5 text-[13px] transition-colors ${
              active
                ? 'bg-[var(--color-primary)] text-white'
                : 'text-[var(--color-charcoal)] hover:bg-[var(--color-surface)]'
            }`}
          >
            {item.label}
          </Link>
        )
      })}
    </nav>
  )
}