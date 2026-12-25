import { InspectionPage } from '@/components/equipment/inspection'
import { unwrapPaginated, unwrapResponse } from '@/lib/api/server/base'
import { fetchInspectionTemplates, fetchEquipments, fetchCategories, fetchLocationTree } from '@/lib/api/server/equipment'
import type { InspectionTemplate, EquipmentCategory } from '@/types/equipment/generated-bridge'

export const dynamic = 'force-dynamic'

export default async function InspectionPageWrapper() {
  let templates: InspectionTemplate[] = []
  let equipments: { id: string; name: string; equipment_no: string }[] = []
  let categories: EquipmentCategory[] = []
  let locations: { id: string; name: string; code: string }[] = []

  try {
    const [templatesResult, equipmentsResult, categoriesResult, locationsResult] = await Promise.all([
      fetchInspectionTemplates({ is_active: true, page: 1, page_size: 200 }),
      fetchEquipments({ page: 1, page_size: 200 }),
      fetchCategories(),
      fetchLocationTree(),
    ])
    templates = templatesResult.items || []
    equipments = (unwrapPaginated<{ id: string; name: string; equipment_no: string }>(equipmentsResult).items || []).map(
      (eq) => ({ id: eq.id, name: eq.name, equipment_no: eq.equipment_no }),
    )
    categories = unwrapResponse<EquipmentCategory[]>(categoriesResult) || []
    locations = (unwrapResponse<{ id: string; name: string; code?: string; location_code?: string }[]>(locationsResult) || []).map(
      (loc) => ({ id: loc.id, name: loc.name, code: loc.code || loc.location_code || '' }),
    )
  } catch (error) {
    console.warn('巡检页面数据加载失败，使用空数据:', error)
  }

  return (
    <InspectionPage
      initialTemplates={templates}
      initialEquipments={equipments}
      initialCategories={categories}
      initialLocations={locations}
    />
  )
}
