'use client'

import { useQuery } from '@tanstack/react-query'
import { Button } from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import { useEnergyStore } from '@/stores/energy'
import { DeviceTable, DeviceDrawer } from '@/components/energy'
import { getEnergyDevices } from '@/actions/energy'
import { PageContainer, PageHeader } from '@/components/ui'

export default function DevicesPage() {
  const { deviceFilters, openDeviceDrawer } = useEnergyStore()

  const { data: queryData, isLoading, refetch } = useQuery({
    queryKey: ['energy-devices', deviceFilters],
    queryFn: () => getEnergyDevices(deviceFilters),
  })

  const data = queryData || {
    items: [],
    total: 0,
    page: 1,
    page_size: 10,
  }

  return (
    <PageContainer variant="list">
      <PageHeader
        title="数据源配置"
        actions={
          <Button type="primary" icon={<PlusOutlined />} onClick={() => openDeviceDrawer('create')}>
            新增数据源
          </Button>
        }
      />

      <DeviceTable
        data={data.items}
        loading={isLoading}
        total={data.total}
        onRefresh={() => void refetch()}
      />

      <DeviceDrawer onRefresh={() => void refetch()} />
    </PageContainer>
  )
}
