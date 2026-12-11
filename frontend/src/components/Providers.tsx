'use client'

import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { App, ConfigProvider, theme as antdTheme } from 'antd'
import zhCN from 'antd/locale/zh_CN'
import dayjs from 'dayjs'
import 'dayjs/locale/zh-cn'
import { useEffect, useMemo, useState } from 'react'
import { AppErrorProvider } from '@/components/common/AppErrorProvider'
import { buildAntdThemeComponents, buildAntdThemeToken } from '@/lib/design/antd-theme'
import { notifyGlobalError } from '@/lib/errors/notifier'
import { applyThemeToDocument } from '@/lib/theme-tokens'
import { useThemeMode } from '@/stores/theme'

dayjs.locale('zh-cn')

/**
 * 把 antd 注册在 `.ant-app` 上的 `--ant-*` CSS 变量镜像到 `:root`。
 *
 * 原因：`globals.css` 的兼容别名（--bg-surface / --text-primary …）声明在 `:root`，
 * 而 `--ant-*` 只在 `.ant-app` 作用域内存在。自定义属性在 `:root` 计算时若引用了
 * 不存在的变量会变成 guaranteed-invalid，并**以失效值继承到所有后代**，导致
 * 背景、边框、文字色集体丢失。镜像到根节点后别名可正常解析，弹窗/抽屉等 portal
 * 也能继承到同一套值；主题切换时按当前算法重新镜像。
 */
function AntdCssVarBridge({ theme }: { theme: string }) {
  useEffect(() => {
    let cancelled = false
    let raf = 0

    const copy = () => {
      if (cancelled) return
      const app = document.querySelector('.ant-app')
      if (!app) {
        raf = requestAnimationFrame(copy)
        return
      }
      const styles = getComputedStyle(app)
      const root = document.documentElement
      for (let i = 0; i < styles.length; i += 1) {
        const name = styles.item(i)
        if (name.startsWith('--ant-')) {
          root.style.setProperty(name, styles.getPropertyValue(name).trim())
        }
      }
    }

    raf = requestAnimationFrame(() => {
      raf = requestAnimationFrame(copy)
    })

    return () => {
      cancelled = true
      cancelAnimationFrame(raf)
    }
  }, [theme])

  return null
}

export function Providers({ children }: { children: React.ReactNode }) {
  const { resolved } = useThemeMode()

  // 全站唯一主题入口：算法 + token + 组件覆盖均来自 lib/design（DESIGN.md §2、§3.8、§9.1）
  const antdThemeConfig = useMemo(
    () => ({
      algorithm: resolved === 'dark' ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
      token: buildAntdThemeToken(resolved),
      components: buildAntdThemeComponents(resolved),
    }),
    [resolved],
  )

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
      }),
  )

  return (
    <QueryClientProvider client={queryClient}>
      <ConfigProvider theme={antdThemeConfig} locale={zhCN} warning={{ strict: false }}>
        <App>
          <AntdCssVarBridge theme={resolved} />
          <AppErrorProvider>{children}</AppErrorProvider>
        </App>
      </ConfigProvider>
    </QueryClientProvider>
  )
}