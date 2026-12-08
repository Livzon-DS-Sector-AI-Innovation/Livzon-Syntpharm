# 智合 · IntelliOne 前端设计系统规范

> 本文件为全站 UI 设计与公共组件样式库的单一事实源，配套实现位于 `frontend/src/lib/theme-tokens.ts`、`frontend/src/app/globals.css`、`frontend/src/lib/antd-theme.ts` 与 `frontend/src/components/ui/`。

## 1. 品牌视觉识别

- **中文品牌名**：智合
- **英文标识**：IntelliOne
- **公司全称**：珠海保税区丽珠合成制药有限公司（固定排版于 Logo 正下方）
- **组件入口**：`@/components/layout/BrandMark`（含 `IntelliOneLogoMark` 极简红蓝矢量徽标与 `BrandMark` 组合标）；浏览器标签页图标位于 `frontend/src/app/icon.svg` 与 `frontend/src/app/favicon.ico`
- **视觉意象**：极简红蓝双形互锁几何徽标（丽珠蓝主体折形 + 丽珠红右上切块，负空间构成「合 / 1」意象），仅由两块纯色面片构成，确保 30px 顶栏、40px 登录页及标签页 favicon 均清晰锐利
- **站内壳层红蓝规范**：顶栏保持清爽表面底色（浅色纯白 / 深色暗石），顶部配 2px 蓝→红品牌标识线，激活模块配蓝浅底 + 蓝→红渐变下划线；侧栏选中态为浅蓝底 + 左侧 3px 丽珠红竖条；页面 `<h1>` 左侧配蓝→红竖标；Ant Design `Tabs` 采用蓝字 + 红条，`Table` 表头采用微冷蓝底色

## 2. 色彩体系（丽珠蓝 × 丽珠红 + Light / Dark / System 三态）

全站采用 **丽珠蓝主色 + 丽珠红品牌强调色（约 75/25 蓝主红辅）**，通过 `stores/theme.ts` 与 `<head>` 首帧防闪烁脚本原生支持 **浅色 / 深色 / 跟随系统** 三态切换：

| 语义 | CSS 变量 | 亮色 (Light) | 深色 (Dark) |
|---|---|---|---|
| 品牌主色（丽珠蓝） | `--brand-primary` | `#0D6EC8` | `#3B9BF5` |
| 品牌悬停（丽珠蓝） | `--brand-hover` | `#0A59A5` | `#5EB0F8` |
| 品牌浅底（丽珠蓝） | `--brand-tint` | `#EAF4FD` | `rgba(59, 155, 245, 0.14)` |
| 品牌强调色（丽珠红） | `--brand-crimson` | `#D92D3A` | `#F25C68` |
| 品牌红浅底 | `--brand-crimson-tint` | `#FEF1F2` | `rgba(242, 92, 104, 0.14)` |
| 品牌红蓝渐变 | `--brand-dual-gradient` | `#0D6EC8 → #D92D3A` | `#3B9BF5 → #F25C68` |
| 画布底色 | `--bg-canvas` | `#F4F6F9` | `#0B111A` |
| 表面卡片 | `--bg-surface` | `#FFFFFF` | `#121B29` |
| 抬升浮层 | `--bg-elevated` | `#FFFFFF` | `#182436` |
| 次级表面 / 表头 | `--bg-subtle` | `#F6F8FB` | `#162030` |
| 主边框 | `--border-default` | `rgba(15, 23, 42, 0.068)` | `rgba(148, 163, 184, 0.12)` |
| 主文字 | `--text-primary` | `#0F172A` | `#E6EDF5` |
| 次文字 | `--text-secondary` | `#475569` | `#94A3B8` |
| 成功 / 警告 / 错误 | `--sem-success` / `--sem-warning` / `--sem-error` | `#15803D` / `#B45309` / `#DC2626` | `#34D399` / `#FBBF24` / `#F87171` |

### 暗色模式编码铁律
- **禁止**在业务组件中硬编码 `bg-white`、`bg-gray-50`、`bg-slate-50` 或 `#FFFFFF` / `#F8FAFC` 背景色，一律使用语义 CSS 变量（`var(--bg-surface)`、`var(--bg-canvas)`、`var(--bg-subtle)`）。
- ECharts / 图表组件使用 `@/hooks/useChartTheme` 获取亮/暗模式联动的坐标轴、网格与 Tooltip 配色。

## 3. 克制美学与「去提示语」原则

- **简洁不单调**：通过画布与表面的微阶对比、1px 清晰边框、`tabular-nums-strict` 等宽数字排版、克制的丽珠蓝焦点交互建立品质感；禁止堆砌大面积彩色渐变横幅、网格点阵、装饰斜纹或无业务价值的徽标。
- **减少页面提示语**：
  - 页头不写冗长两行说明文案；
  - 不放置纯引导/教学类的 `<Alert type="info">` 横幅；
  - 确需解释口径的表单字段，使用字段旁 `?` Tooltip 按需展示；
  - 保留所有真实报错（`ErrorAlert` / `DataUnavailable`）、权限提示与危险操作确认。

## 4. 公共组件样式库（`@/components/ui`）

| 组件 | 用途 |
|---|---|
| `PageContainer` | 统一页面容器与宽度策略（`list` / `dashboard` / `detail` / `form` / `full`） |
| `PageHeader` | 极简骨架页头（强制语义 `<h1>`、面包屑、右侧操作区） |
| `DataTable` | **全站统一数据列表**：自动列排序、声明式 `FilterBar` 筛选、已选筛选 Chip、一键重置、列头快速筛选、列显隐、行高密度切换、失败自动降级 `DataUnavailable` |
| `FilterBar` | 统一搜索与多维度筛选工具条（支持高级筛选折叠） |
| `StatCard` / `StatRow` | 极简等宽数字 KPI 指标卡组 |
| `SectionCard` | 统一内容区块卡片（1px 边框 + 标题栏 + 暗色原生适配） |
| `StatusBadge` | 统一语义状态胶囊（`success` / `warning` / `error` / `info` / `brand` / `neutral`） |
| `SplitLayout` | 左树右表 / 左右分栏通用布局 |
| `DetailDrawer` | 统一详情与表单抽屉（吸底取消/保存操作栏） |
| `EmptyState` | 统一极简空状态 |
