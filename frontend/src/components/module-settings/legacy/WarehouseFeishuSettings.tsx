'use client'

import { useEffect, useState } from 'react'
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

/**
 * 仓储「飞书配置」迁移为模块配置页签后的容器。
 *
 * 配置页签挂在客户端页签容器里，拿不到服务端 props，因此经 server action 取数；
 * 任一接口失败都降级为空配置，不阻塞页签渲染（与旧页面一致）。
 */
export default function WarehouseFeishuSettings() {
  const [config, setConfig] = useState<WarehouseFeishuConfig | null>(null)
  const [tables, setTables] = useState<WarehouseFeishuTable[]>([])

  useEffect(() => {
    let cancelled = false

    async function load() {
      const [configResult, tablesResult] = await Promise.allSettled([
        getWarehouseFeishuConfig(),
        getWarehouseFeishuTables(),
      ])
      if (cancelled) return

      if (configResult.status === 'fulfilled') {
        setConfig(configResult.value)
      } else {
        console.warn('仓储飞书配置加载失败，使用空配置降级:', configResult.reason)
        setConfig(EMPTY_CONFIG)
      }
      if (tablesResult.status === 'fulfilled') {
        setTables(tablesResult.value)
      } else {
        console.warn('仓储飞书表目录加载失败，使用空列表降级:', tablesResult.reason)
      }
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [])

  if (config === null) {
    return (
      <div className="py-8">
        <Skeleton active paragraph={{ rows: 6 }} />
      </div>
    )
  }

  return <FeishuConfigClient initialConfig={config} initialTables={tables} embedded />
}