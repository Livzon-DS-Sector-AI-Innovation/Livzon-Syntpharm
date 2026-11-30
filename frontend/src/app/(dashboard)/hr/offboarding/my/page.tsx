import { MyOffboardingClient, OffboardingTabs } from '@/components/hr'

export const dynamic = 'force-dynamic'

export default function MyOffboardingPage() {
  return (
    <div className="space-y-4">
      <OffboardingTabs />
      <MyOffboardingClient />
    </div>
  )
}