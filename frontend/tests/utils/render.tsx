import type { ReactElement } from 'react'
import { AntdRegistry } from '@ant-design/nextjs-registry'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, type RenderOptions, type RenderResult } from '@testing-library/react'
import { App, ConfigProvider } from 'antd'
import zhCN from 'antd/locale/zh_CN'
import { AppErrorProvider } from '@/components/common/AppErrorProvider'

export interface RenderWithProvidersResult extends RenderResult {
  queryClient: QueryClient
}

export function createTestQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        gcTime: 0,
      },
      mutations: {
        retry: false,
      },
    },
  })
}

export function renderWithProviders(
  ui: ReactElement,
  options?: Omit<RenderOptions, 'wrapper'> & { queryClient?: QueryClient },
): RenderWithProvidersResult {
  const queryClient = options?.queryClient ?? createTestQueryClient()
  const { queryClient: _ignored, ...renderOptions } = options ?? {}
  // 将 Ant Design CSS-in-JS 样式隔离到离线容器（不注入 document.head），
  // 避免 jsdom 的 getComputedStyle / nwsapi 在每次 getByRole / userEvent 时遍历数千条 AntD CSS 规则导致超时。
  const styleContainer = typeof document !== 'undefined' ? document.createElement('div') : undefined

  const result = render(ui, {
    wrapper: ({ children }) => (
      <AntdRegistry mock="server" container={styleContainer}>
        <QueryClientProvider client={queryClient}>
          <ConfigProvider locale={zhCN} warning={{ strict: false }} wave={{ disabled: true }}>
            <App>
              <AppErrorProvider>{children}</AppErrorProvider>
            </App>
          </ConfigProvider>
        </QueryClientProvider>
      </AntdRegistry>
    ),
    ...renderOptions,
  })

  return { ...result, queryClient }
}
