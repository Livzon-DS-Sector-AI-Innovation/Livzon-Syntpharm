import type { Metadata } from 'next'
import { QcEquipmentWorkspace } from '@/components/quality/qc-equipment'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'QC设备台账',
}

export default function QcEquipmentPage() {
  return <QcEquipmentWorkspace />
}
