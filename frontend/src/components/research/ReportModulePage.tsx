'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  Card,
  Select,
  Empty,
} from 'antd'
import { fetchRdProjects } from '@/lib/api/client/research/rd-project'
import { queryKeys } from '@/lib/query/keys'
import { ReportPage } from './ReportPage'

export function ReportModulePage() {
  const { message: msgApi } = useAppError()
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null)

  const { data: projectsData, isLoading: loading } = useQuery({
    queryKey: queryKeys.rdProjects(100),
    queryFn: async () => {
      try {
        return await fetchRdProjects({ page_size: 100 })
      } catch (e: unknown) {
        msgApi.error(formatError(e, '加载项目列表失败'))
        throw e
      }
    },
  })
  const projects = projectsData?.items ?? []

  return (
    <div>
      <div style={{ marginBottom: 16 }}>
        <h1 style={{ fontSize: 22, fontWeight: 600, margin: 0 }}>研发报告</h1>
        <p style={{ color: '#666', margin: '4px 0 0 0' }}>生成和管理研发总结报告、阶段报告、年度报告等</p>
      </div>

      <Card style={{ marginBottom: 16 }}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <span>选择项目：</span>
          <Select
            style={{ width: 300 }}
            placeholder="请选择研发项目"
            loading={loading}
            value={selectedProjectId}
            onChange={(v) => setSelectedProjectId(v)}
            options={projects.map(p => ({ value: p.id, label: `${p.name} (${p.api_name})` }))}
          />
        </div>
      </Card>

      {selectedProjectId ? (
        <ReportPage projectId={selectedProjectId} />
      ) : (
        <Card>
          <Empty description="请先选择一个项目" />
        </Card>
      )}
    </div>
  )
}
