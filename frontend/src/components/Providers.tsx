'use client'

import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { App, ConfigProvider } from 'antd'
import zhCN from 'antd/locale/zh_CN'
import dayjs from 'dayjs'
import 'dayjs/locale/zh-cn'
import { useEffect, useMemo, useState } from 'react'
import { AppErrorProvider } from '@/components/common/AppErrorProvider'
import { createAntdTheme } from '@/lib/antd-theme'
import { notifyGlobalError } from '@/lib/errors/notifier'
import { applyThemeToDocument } from '@/lib/theme-tokens'
import { useThemeMode } from '@/stores/theme'

dayjs.locale('zh-cn')

export function Providers({ children }: { children: React.ReactNode }) {
  const { resolved } = useThemeMode()
  const antdTheme = useMemo(() => createAntdTheme(resolved), [resolved])

  // 客户端挂载与主题切换时，确保 html[data-theme] / .dark / meta[name="theme-color"] 与 Antd 主题严格一致
  useEffect(() => {
    applyThemeToDocument(resolved)
  }, [resolved])

  const [queryClient] = useState(
    () =>
      new QueryClient({
        // 全局错误出口：漏写 catch 的取数/写操作也会走统一中文提示，不再静默。
        queryCache: new QueryCache({
          onError: (error) => notifyGlobalError(error, 'query'),
        }),
        mutationCache: new MutationCache({
          onError: (error) => notifyGlobalError(error, 'mutation'),
        }),
        defaultOptions: {
          queries: {
            staleTime: 5 * 60 * 1000,
            refetchOnWindowFocus: false,
            retry: 1,
          },
        },
      })
  )

  return (
    <QueryClientProvider client={queryClient}>
      <ConfigProvider theme={antdTheme} locale={zhCN} warning={{ strict: false }}>
        <App>
          <AppErrorProvider>{children}</AppErrorProvider>
        </App>
      </ConfigProvider>
    </QueryClientProvider>
  )
}
