'use client'

import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { App, ConfigProvider } from 'antd'
import zhCN from 'antd/locale/zh_CN'
import { useState } from 'react'
import { AppErrorProvider } from '@/components/common/AppErrorProvider'
import { notifyGlobalError } from '@/lib/errors/notifier'

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        // 全局错误出口：漏写 catch 的取数/写操作也会走统一中文提示，不再静默。
        // 具体展示由 AppErrorProvider 注册（antd message 只能在组件内获取）。
        queryCache: new QueryCache({
          onError: (error) => notifyGlobalError(error, 'query'),
        }),
        mutationCache: new MutationCache({
          onError: (error) => notifyGlobalError(error, 'mutation'),
        }),
        defaultOptions: {
          queries: {
            staleTime: 5 * 60 * 1000, // 5 minutes
            refetchOnWindowFocus: false,
            retry: 1,
          },
        },
      })
  )

  return (
    <QueryClientProvider client={queryClient}>
      <ConfigProvider locale={zhCN}>
        <App>
          <AppErrorProvider>{children}</AppErrorProvider>
        </App>
      </ConfigProvider>
    </QueryClientProvider>
  )
}