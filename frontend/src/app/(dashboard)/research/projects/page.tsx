import { ProjectListPage } from '@/components/research'
import { fetchRdProjects } from '@/lib/api/server/research/rd-project'
import type { RdProject } from '@/types/research/rd-project'

export const dynamic = 'force-dynamic'

/**
 * 列表页筛选参数（与客户端 useUrlFilterState 的 defaults 键一一对应）。
 * 概览页的「进行中」「已完成」卡片通过 ?status= 直达本列表，
 * 因此首屏 RSC 取数就要带上筛选条件，避免先渲染全量再由客户端二次请求。
 */
interface RdProjectsPageProps {
  params: Promise<Record<string, never>>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function RdProjectsPage(props: RdProjectsPageProps) {
  const searchParams = await props.searchParams
  const pick = (key: string) => {
    const value = searchParams[key]
    return typeof value === 'string' ? value : ''
  }


  let projects: RdProject[] = []
  let total = 0
  try {
    const result = await fetchRdProjects({
      page: 1,
      page_size: 20,
      stage: pick('stage'),
      status: pick('status'),
      keyword: pick('keyword'),
    })
    projects = result.items
    total = result.total
  } catch (error) {
    console.warn('加载项目列表失败:', error)
  }

  return <ProjectListPage initialProjects={projects} initialTotal={total} />
}
