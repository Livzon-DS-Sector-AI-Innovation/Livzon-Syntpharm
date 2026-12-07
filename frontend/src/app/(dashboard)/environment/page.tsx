import { fetchModuleInfo } from '@/lib/api/server/environment'
import { loadPageData } from '@/lib/api/server/page-data'
import { PageBoundary } from '@/components/common/PageBoundary'

export const dynamic = 'force-dynamic'

export default async function EnvironmentPage() {
  // 统一失败态：403/401 渲染权限/登录边界页，其它错误渲染统一异常页，
  // 不再把 error.message（可能是英文或状态码）直接印在页面上。
  const result = await loadPageData(() => fetchModuleInfo())

  return (
    <div>
      <h1 className="text-[22px] font-semibold text-[var(--color-charcoal)] mb-2">
        环保管理
      </h1>
      <PageBoundary result={result} level="block">
        {(moduleInfo) => (
          <div className="bg-white p-4 rounded shadow">
            <p>模块代码: {moduleInfo?.code}</p>
            <p>模块名称: {moduleInfo?.name}</p>
            <p>描述: {moduleInfo?.description}</p>
          </div>
        )}
      </PageBoundary>
    </div>
  )
}