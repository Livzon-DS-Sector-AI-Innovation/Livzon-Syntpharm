import type { Metadata, Viewport } from "next"
import { AntdRegistry } from "@ant-design/nextjs-registry"
import "./globals.css"
import "@/lib/design/brand-vars.css"
import "@/lib/design/avatar.css"
import "@/styles/antd-overrides.css"
import "@/styles/industrial-theme.css"
import { Providers } from "@/components/Providers"
import { BRAND } from "@/lib/design"
import { buildThemeBootstrapScript } from "@/lib/theme-tokens"

export const metadata: Metadata = {
  title: "智合 IntelliOne · 珠海保税区丽珠合成制药有限公司",
  description: "珠海保税区丽珠合成制药有限公司综合业务管理平台",
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: BRAND.primary,
}

const THEME_BOOTSTRAP_SCRIPT = buildThemeBootstrapScript()

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="zh-CN" className="h-full" suppressHydrationWarning>
      <head>
        {/* 首帧绘制前同步恢复外观模式（亮色 / 深色 / 跟随系统），杜绝闪白/闪黑 */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP_SCRIPT }} />
      </head>
      <body className="h-full antialiased">
        {/* antd 的 CSS-in-JS 必须在 SSR 阶段抽取并内联，避免首屏排版闪动 */}
        <AntdRegistry>
          <Providers>
            {children}
          </Providers>
        </AntdRegistry>
      </body>
    </html>
  )
}
