import { redirect } from 'next/navigation'

export const dynamic = 'force-dynamic'

export default function WarehouseInboundPage() {
  redirect('/warehouse/inbound/raw-materials')
}