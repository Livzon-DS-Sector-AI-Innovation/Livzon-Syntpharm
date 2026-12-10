'use client'

import { useQuery } from '@tanstack/react-query'
import { Skeleton } from 'antd'

import { getWarehouseFeishuConfig, getWarehouseFeishuTables } from '@/actions/warehouse'
import { FeishuConfigClient } from '@/components/warehouse'
import type { WarehouseFeishuConfig, WarehouseFeishuTable } from '@/types/warehouse'

/** 原 /warehouse/feishu-config 页面的空配置降级值，迁移后行为保持一致 */
const EMPTY_CONFIG: WarehouseFeishuConfig = {
  id: null,
  config_name: '仓储飞书配置',
  app_id: '',
  bitable_app_token: null,
  finished_product_app_token: null,
  materials_packaging_app_token: null,
  hardware_app_token: null,
  is_active: true,
  remark: null,
  app_secret_configured: false,
  app_secret_masked: '',
  created_at: null,
  updated_at: null,
}

const SETTINGS_QUERY_KEY = ['warehouse', 'module-settings', 'feishu-config'] as const

/**
 * 仓储「飞书配置」迁移为模块配置页签后的容器。
 *
 * 配置页签挂在客户端页签容器里，拿不到服务端 props，因此经 server action 取数；
 * 任一接口失败都降级为空配置，不阻塞页签渲染（与旧页面一致）。
 * 取数走 React Query（见 frontend/AGENTS.md「React Hooks 与 React Compiler」第 1 条）。
 */
export default function WarehouseFeishuSettings() {
  const configQuery = useQuery<WarehouseFeishuConfig>({
    queryKey: [...SETTINGS_QUERY_KEY, 'config'],
    queryFn: () => getWarehouseFeishuConfig(),
    retry: false,
    staleTime: 30_000,
  })

  const tablesQuery = useQuery<WarehouseFeishuTable[]>({
    queryKey: [...SETTINGS_QUERY_KEY, 'tables'],
    queryFn: () => getWarehouseFeishuTables(),
    retry: false,
    staleTime: 30_000,
  })

  // 两个请求都结束（成功或失败）再渲染：FeishuConfigClient 用 props 初始化本地 state，
  // 提前挂载会让后到的表目录被丢弃。失败分支降级为空配置 / 空列表。
  if (configQuery.isPending || tablesQuery.isPending) {
    return (
      <div className="py-8">
        <Skeleton active paragraph={{ rows: 6 }} />
      </div>
    )
  }

  const config = configQuery.data ?? EMPTY_CONFIG
  const tables = tablesQuery.data ?? []

  return <FeishuConfigClient initialConfig={config} initialTables={tables} embedded />
}