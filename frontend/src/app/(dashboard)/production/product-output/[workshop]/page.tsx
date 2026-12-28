import { WorkshopProductsView } from '@/components/production'

export default async function WorkshopProductsPage({ params }: { params: Promise<{ workshop: string }> }) {
  const { workshop } = await params
  return <WorkshopProductsView workshop={decodeURIComponent(workshop)} />
}
