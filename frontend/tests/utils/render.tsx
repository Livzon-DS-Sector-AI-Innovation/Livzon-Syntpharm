import type { ReactElement } from 'react'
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

  const result = render(ui, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={queryClient}>
        <ConfigProvider locale={zhCN} warning={{ strict: false }}>
          <App>
            <AppErrorProvider>{children}</AppErrorProvider>
          </App>
        </ConfigProvider>
      </QueryClientProvider>
    ),
    ...renderOptions,
  })

  return { ...result, queryClient }
}
