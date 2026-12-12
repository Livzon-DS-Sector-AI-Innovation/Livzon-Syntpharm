'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Empty, Tabs, Tag } from 'antd'
import { fetchApiBindings, fetchPermissions } from '@/actions/permission'
import type { PermissionItem } from '@/types/permission'
import { DataTable, FieldHint, StatusBadge, type DataTableColumn } from '@/components/ui'
import { PERMISSION_STATUS } from './statusMeta'

interface ApiBindingItem {
  id: string
  method: string
  route_template: string
  permission_code: string | null
  scope_required: boolean
}

function PermissionTable() {
  const [keyword, setKeyword] = useState('')
  const { data: permissions = [], isLoading, error } = useQuery({
    queryKey: ['permission-catalog'],
    queryFn: fetchPermissions,
  })

  const columns: DataTableColumn<PermissionItem>[] = [
    { title: '权限码', dataIndex: 'code', width: 260, mono: true },
    { title: '名称', dataIndex: 'name', width: 160 },
    // 模块/资源/动作三列展示中文，中文由后端从注册表派生；
    // registry 已退役但库里仍存在的历史码没有中文，回退英文原值而不是留空
    {
      title: '模块',
      dataIndex: 'module_label',
      width: 120,
      render: (value: string | null, record: PermissionItem) => value ?? record.module,
    },
    {
      title: '资源',
      dataIndex: 'resource_label',
      width: 140,
      render: (value: string | null, record: PermissionItem) => value ?? record.resource,
    },
    {
      title: '动作',
      dataIndex: 'action_label',
      width: 100,
      render: (value: string | null, record: PermissionItem) => value ?? record.action,
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 100,
      render: (v: string) => {
        const meta = PERMISSION_STATUS[v as keyof typeof PERMISSION_STATUS]
        return <StatusBadge tone={meta?.tone ?? 'neutral'}>{meta?.label ?? v}</StatusBadge>
      },
    },
    { title: '说明', dataIndex: 'description', render: (v: string | null) => v || '-' },
  ]

  // 列表搜索：权限码 / 名称 / 模块 / 资源 / 动作 / 说明
  const query = keyword.trim().toLowerCase()
  const visiblePermissions = query
    ? permissions.filter((item) =>
        [item.code, item.name, item.module, item.resource, item.action, item.description].some(
          (value) => (value ?? '').toLowerCase().includes(query),
        ),
      )
    : permissions

  return (
    <DataTable<PermissionItem>
      tableId="settings-permission-catalog"
      columns={columns}
      dataSource={visiblePermissions}
      rowKey="id"
      loading={isLoading}
      error={error}
      search={{ value: keyword, onChange: setKeyword, placeholder: '搜索权限码、名称、模块、资源' }}
      headerMeta={`共 ${permissions.length} 条，筛选后 ${visiblePermissions.length} 条`}
      pagination={{ pageSize: 20 }}
      locale={{
        emptyText: query ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有匹配的权限码，换个关键词试试" />
        ) : (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="权限目录还没有数据" />
        ),
      }}
    />
  )
}

function ApiBindingTable() {
  const [keyword, setKeyword] = useState('')
  const { data: bindings = [], isLoading, error } = useQuery({
    queryKey: ['permission-api-bindings'],
    queryFn: fetchApiBindings,
  })

  const columns: DataTableColumn<ApiBindingItem>[] = [
    {
      title: '方法',
      dataIndex: 'method',
      width: 90,
      render: (v: string) => <Tag color="geekblue">{v}</Tag>,
    },
    { title: '路由模板', dataIndex: 'route_template', width: 360, mono: true },
    { title: '权限码', dataIndex: 'permission_code', width: 240, mono: true },
    {
      title: '需数据范围',
      dataIndex: 'scope_required',
      width: 110,
      render: (v: boolean) => (v ? <StatusBadge tone="warning">是</StatusBadge> : '-'),
    },
  ]

  // 列表搜索：方法 / 路由模板 / 权限码
  const query = keyword.trim().toLowerCase()
  const visibleBindings = query
    ? bindings.filter((item) =>
        [item.method, item.route_template, item.permission_code].some((value) =>
          (value ?? '').toLowerCase().includes(query),
        ),
      )
    : bindings

  return (
    <DataTable<ApiBindingItem>
      tableId="settings-permission-api-bindings"
      columns={columns}
      dataSource={visibleBindings}
      rowKey="id"
      loading={isLoading}
      error={error}
      search={{ value: keyword, onChange: setKeyword, placeholder: '搜索路由模板、权限码' }}
      headerMeta={`共 ${bindings.length} 条，筛选后 ${visibleBindings.length} 条`}
      pagination={{ pageSize: 20 }}
      locale={{
        emptyText: query ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有匹配的接口绑定" />
        ) : (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有登记接口绑定" />
        ),
      }}
    />
  )
}

export default function PermissionCatalogClient() {
  return (
    <div className="space-y-4">
      <div>
        <h2 className="m-0 text-[length:var(--fs-title)] font-semibold text-[var(--color-charcoal)]">权限目录</h2>
        <FieldHint className="mt-1">代码注册表为唯一权威，本页只读展示。权限码一经发布不可删除、只能退役。</FieldHint>
      </div>

      <Tabs
        defaultActiveKey="permissions"
        items={[
          { key: 'permissions', label: '权限码', children: <PermissionTable /> },
          { key: 'bindings', label: '接口绑定登记簿', children: <ApiBindingTable /> },
        ]}
      />
    </div>
  )
}