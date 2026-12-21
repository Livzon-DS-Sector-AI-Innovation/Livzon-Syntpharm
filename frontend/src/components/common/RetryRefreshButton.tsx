'use client'

import { Button } from 'antd'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { RETRY_LABEL } from '@/lib/errors'

/**
 * 服务端渲染失败后的「重试」按钮。
 *
 * Server Component 不能把回调函数当 prop 传给客户端组件，
 * 因此服务端降级态统一用本组件：点击后 `router.refresh()` 重新执行取数。
 */
export function RetryRefreshButton() {
  const router = useRouter()
  const [loading, setLoading] = useState(false)

  return (
    <Button
      type="primary"
      loading={loading}
      onClick={() => {
        setLoading(true)
        router.refresh()
        // refresh 是异步的，没有完成回调；给一个短缓冲避免用户连点
        setTimeout(() => setLoading(false), 1200)
      }}
    >
      {RETRY_LABEL}
    </Button>
  )
}