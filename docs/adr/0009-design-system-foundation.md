# ADR 0009: 前端 Design System 基座（智合 IntelliOne）

## Status

Accepted（2026-12-11）

决策人：项目负责人。本 ADR 只记录已确认的决策与实施边界，不含代码改动。

事实来源：

- `logs/frontend-audit-20261211/智合前端现状审计报告.md`、同目录 `统计附录.md`
- `logs/design-decisions-20261211/智合前端设计决策记录.md`（13 套候选、八项决策的备选与量化依据）
- 本次对仓库的复核（分支 `feat/ui-login-home`，HEAD `b7e8b84d`，工作区干净）

产出物：`frontend/DESIGN.md`（后台设计规范 v1.0）、`docs/draft/design-system.md`（草案）、`docs/reference/notion-tokens.md`（历史材料归档）。

## Context

前端当前不是"没有设计系统"，而是**三套视觉来源同时生效，且规范文件指向错误对象**：

| 事实 | 证据 |
|---|---|
| 同一时刻两个主色：全局 antd 默认蓝 `#1677ff`，设备模块 4 个入口局部切成 Notion 紫 `#5645d4` | `src/components/Providers.tsx:64-69`（只切 algorithm、不设 token）；`EquipmentPage`/`SparePartsPage`/`MaintenancePage`/`StatsDashboard` 4 处 `ConfigProvider` |
| 规范权威错位：`frontend/AGENTS.md` 要求"必须遵守 `frontend/DESIGN.md`"，而该文件是 Notion 官网营销页的令牌分析（`version: alpha`、hero 80px、section 48/64/96/120、定价表），与高密度后台无对应关系 | `frontend/DESIGN.md:1-4`；`frontend/AGENTS.md:7`；`app/globals.css:6-14` 又声明"视觉一律来自 antd 默认主题" |
| 公共 UI 层建了不用：`components/ui/` 12 个组件只被首页 3 个文件引用，`DataTable`/`FilterBar`/`StatusBadge` 业务引用为 0 | 全仓 `grep "@/components/ui"` = 3 |
| 样式写入零约束：hex 3795 处 / 273 文件、内联 `style` 4515 处、行内 `fontSize` 1224 处、Tailwind 任意色值 474 处、`!important` 101 处；`eslint.config.mjs` 无颜色/间距规则 | 统计附录 §3 |
| 图表两套库并存、无数据色板：echarts 7 个文件、`@ant-design/charts` 2 个文件；系列色手写数组以旧品牌紫打头，且把语义色当分类色 | `production/AnnualReviewTab.tsx` 的 10 色数组；`energy/TrendChart.tsx`、`energy/DistributionChart.tsx` |
| 主题能力完整但对用户暴露破损模式：三态基建（防闪脚本、算法切换、`--ant-*` 桥接）正确，但 273 文件的硬编码颜色不随算法翻转 | `lib/theme-tokens.ts`、`Providers.tsx:25-74`、`TopNav.tsx` 渲染 `ThemeSwitcher` |

规模前提：232 个 `page.tsx`，全量迁移不现实；`components/ui` 未经生产验证（引用 3 处），必须先在一个模块跑通再复制。

结论性判断：可以建 Design System，但必须先冻结四件事——主色、规范归属、深浅色范围、样板范围；且 Token 与写入闸门必须同批上线，否则会出现第 4 套并行视觉体系。

## Decision

八项决策如下，全部已由项目负责人确认。

### D1 全站品牌主色：`#0E7490`

从 13 套候选中选定（青蓝，色相 193°/饱和 82%/明度 31%）。筛选过程按硬门槛：

1. 按钮白字不达 WCAG AA（<4.5:1）→ A1 `#0D7DCB`(4.36)、A4 `#0E8A5F`(4.36) 出局；
2. 与固定语义色 RGB 距离 <40（图表/状态不可区分）→ A7(25)、A11(33)、A12(35) 出局；
3. 与旧 Notion 紫同域，导致"紫色残留是否清干净"无法肉眼验收 → A8、A9 出局；
4. 红/玫红域与错误色同域，业务系统风险提示多 → A10、A13 不采用。

选定值实测：白字于主色 **5.36:1**（AA 通过）；主色于侧栏底 `#F3F5F7` 上 **4.90:1**；与最近语义色（信息 `#245FC9`）距离 65，品牌与状态可区分。

派生角色（hover/pressed/dark/tint/页头 tint/渐变浅端/光晕/图表柱/焦点环）**不在本阶段推算**：原型色板文件不在本机，机械混色会与原型不一致。派生值由 S2 统一生成并回填 `frontend/DESIGN.md` §3.3。

### D2 语义色：沿用既定五组固定定义

成功 `#18764B`/`#E8F5ED`、警告 `#935609`/`#FFF1DD`、错误 `#B42318`/`#FDE8E8`、信息 `#245FC9`/`#E7EFFF`、停用 `#526477`/`#EDF0F3`。语义色不随品牌色变化。

现状是 Notion 语义色（`#1aae39`/`#dd5b00`/`#e03131`）与 antd 默认算法混用，且状态语义无单一来源（60+ 处色板字典、5 套 `statusPill()`、2 套 `StatusBadge`）。本次同时确立唯一字典（`defineStatusMap`）与唯一渲染器（`StatusBadge`）。

### D3 图表：统一 ECharts + 独立数据色板

- 库收敛到 **echarts**（存量 7:2 占优，只需迁 2 个文件）。
- 新增 8 主 + 2 备用槽位的数据色板，与外层颜色解耦：**首色不用品牌色，任一槽位不用语义色**，否则"图表里的红色"无法区分是错误还是第 3 个分类。
- 除颜色外必须有第二编码（线型/标记/数值标签）。

### D4 设计规范权威来源：方案 B

| 文件 | 处置 |
|---|---|
| `frontend/DESIGN.md` | **重写**为后台设计规范（唯一权威） |
| `docs/reference/notion-tokens.md` | 原 Notion 分析全文归档（非规范，反向参考） |
| `docs/draft/design-system.md` | 规范草案（未定稿项与推导记录，非权威） |

选 B 而非"新建第二份规范"的理由：`frontend/AGENTS.md` 是唯一引用点且属治理文件（改动需批准），改引用会让"谁是权威"再次模糊；`DESIGN.md` 本身不在根 `AGENTS.md` §6 受保护清单内，重写它能让"规范 = 一个文件"成立。本次**未修改** `AGENTS.md` 及 `frontend/AGENTS.md`。

### D5 主题策略：一期只保证浅色

隐藏顶栏主题切换入口，保留全部深色基建（`lib/theme-tokens.ts`、`stores/theme`、防闪脚本、`AntdCssVarBridge`）。理由：273 个文件的硬编码颜色在 `darkAlgorithm` 下不翻转，当前用户可切到一个大概率不可读的模式（机制上必然，运行时未验证）。

深色二期准入的 5 个条件写入 `frontend/DESIGN.md` §11.2。

### D6 首批样板模块：`production`

19 页，类型覆盖最全（看板 + 台账 + 表单 + 详情 + 图表 + 流程审核），hex 仅 68 处（对比 quality 1039 / safety 969），业务风险低于质量与安全模块。

批次：production → hr → warehouse → quality/safety/equipment。冻结清单（`equipment/StatsDashboard`、`safety/SopContentEditor`、`quality/static-data/hplc-reference`、registration CSS Module 体系）不纳入任何批次，单独治理。

### D7 Token 与 CI 闸门同批上线

`lib/design/{tokens,colors,status,antd-theme}.ts` 为单一来源，`Providers` 接唯一 `ThemeConfig`，设备模块 4 处 `ConfigProvider` 收口；同时上线三条闸门（禁新增 hex / 禁新增 `!important` 与 `.ant-` / 颜色只允许 token 或别名），存量白名单只减不增。

顺序上先给出口（token/别名）再拦入口（禁 hex），否则开发者只能内联。白名单文件数（273）即真实工作量口径。

### D8 存量迁移：样板优先 + 其余增量

不复用"全量 232 页"路线。高 hex 模块（quality/safety/equipment 合计约 70%）专项推进；低 hex 模块（warehouse 8、settings 6、procurement 2、administration/environment/home 0）不做专项改造，随新页面增量替换。

## Consequences

正面：

- 主色唯一，用户不再看到"切模块按钮变色"。
- 语义层与品牌层解耦：后续换主色不影响状态表达，状态换色也不牵动品牌。
- 规范与实现重新对齐：`AGENTS.md` 的引用指向真实后台规范，AI 与新人不再被营销页版式误导。
- 工作量有了可量化口径（白名单文件数、hex 计数、裸 Table 计数），迁移可分批验收。
- 保留全部现有有效能力：三态主题基建、antd SSR 抽取、`PersonSelect`/`DepartmentTreeSelect`/`UserAvatar`、错误边界族、`ui/` 组件的 API 设计、`lib/status` 抽象。

代价与风险：

- **主色切换是全站一次性动作**：除设备模块外所有 antd 组件由同一 `ConfigProvider` 驱动，无法按页面灰度；需先在预发全量切换、对比 6 类页面截图再上。
- **`DESIGN.md` 在飞书需求文档签收前即生效**：原决策记录建议"先草案、签收后替换"，本次按 D4 直接重写。风险是规范中的字号/圆角/控件高暂取存量实现值（24/4-6-8/32），若设计签收坚持需求文档值（28/6-8-14/40），需按 `frontend/DESIGN.md` §13 统一调整而不是逐页取舍。
- **CI 闸门会阻断所有提交者**：初始白名单需维护，误报会引发绕过（内联 `style` 或 `!important`）。
- **设备模块外观会变**：4 处 `ConfigProvider` 收口后，设备台账的 Notion 紫消失，属预期变更，需提前告知使用方。
- **`ui/` 组件未经生产验证**：业务引用为 0，只能先在 production 跑通再视为可用。
- **浅色模式下的可读性未做浏览器验证**：本 ADR 的所有对比度为静态计算，不代表实际渲染结果（antd CSS-in-JS 注入顺序、`!important` 与内联竞争均未实测）。

## Alternatives Considered

- **主色改用 A1 丽珠蓝 `#0D7DCB`**：与官网品牌最贴近，但白字对比 4.36 不达 AA，补救要么改按钮填充色、要么把按钮文字提升到大字口径，两种都会改动组件规则。拒绝。
- **主色改用 A3 深蓝 `#10328F`（logo 原色）**：对比最高（11.20）、最"稳"，但与信息色同域度最高，且后台大面积深蓝在长时段使用中压迫感强。未采用，保留为备选。
- **语义色保留 Notion 五色、只换主色（D2 方案 C）**：改动最小，但与已定稿语义定义冲突，等于重开需求；且半迁移会成为常态（当前 5 套 pill 就是这么来的）。拒绝。
- **`DESIGN.md` 方案 A（保留原文，另立第二份规范）**：历史材料零损失，但仓库出现两份"规范"，`AGENTS.md` 需走批准流程，且"唯一来源"靠人记。拒绝。
- **`DESIGN.md` 方案 C（只在原文顶部加适用边界声明）**：改动最小，但后台仍无规范。拒绝。
- **一期保留主题切换入口（D5 方案 B）**：零改动，但用户可切到不可读深色，属可用性事故。拒绝。
- **一期直接做深色（D5 方案 C）**：工作量与存量清理同级（273 文件 hex 白名单 + 双模式图表 + 插画处理）。拒绝。
- **只做 Token 不做闸门（D7 方案 B）**：6 个月内必然回到第 4 套并行体系（`ui/` 组件建了没人用是前例）。拒绝。
- **图表收敛到 `@ant-design/charts`**：与 antd 视觉 1:1，但需迁 7 个文件，且依赖 G2、深度定制成本高。拒绝。

## 实施顺序

准入条件：D1/D2/D3/D4/D5/D6 已落定（本次已完成）。S1 不写代码。

| 阶段 | 内容 | 准入门禁 | 验收口径 |
|---|---|---|---|
| **S1 规范与决策**（本次） | 重写 `DESIGN.md`；归档 Notion 原文；写本 ADR；草案记录未定项 | D1–D8 确认 | 仓库内"规范"只有 1 个入口；四份文件内容互不矛盾 |
| **S2 Token 落地（不动页面）** | `lib/design/*` 单一来源；`Providers` 接唯一 `ThemeConfig`；设备模块 4 处 `ConfigProvider` 收口；`themeColor` 改主色；隐藏主题切换入口；图表封装与色板；回填派生色与图表色 | S1；派生色与图表色有值 | `grep ConfigProvider` 只剩 1 处；`antd-theme` 引用 = 1；浅色走查 6 类页面 |
| **S3 闸门上线** | 3 条 CI 规则 + 273 文件白名单（只减不增） | S2 | 新增 hex 被拦；白名单外 hex = 0 |
| **S4 样板模块** | production 19 页，覆盖看板/台账/表单/详情/审核 5 类页面 | S3 | `frontend/DESIGN.md` §8 模板验收 + 决策记录 §7.6 十条全勾 |
| **S5 第二轮** | hr（验证人员/部门选择器 + `LedgerTableShell` 替换）→ warehouse（低 hex 快验） | S4 通过并回写规范 | 同 S4 口径 |
| **S6 批量** | quality（53 页）/ safety（32 页）/ equipment（8 页，含独立主题收口） | S5 | 每模块 hex 白名单递减、`!important` 递减、e2e 通过 |
| **S7 清理与冻结专项** | 冻结清单 4 个巨型文件；删除死代码（`TopNavModuleTabs`、空壳 `AntdProvider`、`RemoteUserSelect`） | S6 | 白名单文件数降到个位数 |

S1 明确不做：不写 Token 代码；不改任何治理文件（`AGENTS.md`、`frontend/AGENTS.md`、`docs/ai-audit-*.md`）；不动 `ui/` 组件；不迁任何页面；不引入新图表库或新样式库。

## S4 实施结论（2026-12-11）

production 作为首个样板模块已完成迁移，覆盖 19 页（`/production/settings` 因使用全站共享 `ModuleSettingsPage` 排除），页面类型覆盖看板 / 台账 / 表单 / 详情 / 审核 / 例外工作台。

**实测结果**

| 指标 | S3 基线 | S4 完成 |
|---|---|---|
| 白名单文件数 | 312 | 304（-8） |
| 存量违规处数 | 5002 | 4930（-72） |
| `byRule.color` | 4549 | 4477 |

**被验证成立的规则**

- 页面主标题必须是真 `<h1>`：`PageHeader` 直接渲染 `<h1>`，production 全部静态路由 e2e 带 `topLevelHeading` 断言。
- 页面外壳由 `PageContainer` + `AppShell` 24px 提供，页面内 `p-6` 全部清零。
- 裸 `<Table>` = 0：台账、可编辑矩阵（压差手动录入、OCR 核对）、导入预览、看板最近记录全部走 `DataTable`。
- 状态字典单一来源：`lib/production/status-map.ts` 收敛 production 与 pressure 共 8 套字典，`types/*` 不再携带颜色。
- 图表统一 `<EChart>`：production 下 `echarts-for-react` 直连 = 0，5 个实例均有 `ariaLabel`，多系列图补第二编码（线型/直接数值标签）。
- 筛选条件回链 URL 通过 `useUrlFilterState` 落地，输入不触发 RSC 重取数。
- 页面排序初值（实施计划 D8）：`[productId]` 台账首屏固定 `production_date desc`，列头箭头与请求参数一致，不再出现「箭头显示降序但首屏请求无排序」。

**被推翻或修正的假设**

- 「`Typography.Title level={3} component="h1"` 可渲染 h1」不成立：antd v6 的 `level` 强制标签名，实际渲染 `<h3>`。已在 `DESIGN.md` §3.7 与 `PageHeader` 注释中固化。
- 「可编辑网格不适合 `DataTable`」不成立：6 时段列与 5 列 OCR 矩阵迁入后 `sortMode="server"` + `columnFilterMode="manual"` + `showTools={false}` 可保持原有逐格编辑行为。
- 「服务端分页下跨页勾选需要调用方自己维护」需修正：`DataTable` 的 `keepSelectedAcrossPages` 已覆盖 key 保留，但批量操作的可见行仍只有当前页，调用方须按 key 处理。

**遗留与后续任务**

- `[productId]` 父页面 451 行，未达计划中「≤300 行」的目标；子组件已拆 5 个，剩余为数据编排与历史死代码 Modal，后续随死代码清理再降。
- Batches 的产品名称 / 生产线筛选原本即不生效（未进入查询参数），按决策登记为独立业务缺陷，不在 S4 修复。
- `DataTable` 内 `Alert` 仍使用旧 `message` 写法，登记为后续治理项。
- queryKey 体系本轮未接入（数据层不动），登记为 S4 后债务。
- 飞书同步保留双入口（Dropdown + `ProductSyncConfig`）；`[productId]` 的多维表格导入 Modal 为历史死代码，保留原样并在 `DESIGN.md` §13 登记删除建议。

---

## 未决事项

| # | 事项 | 阻塞 |
|---|---|---|
| 1 | 官方 logo 原稿色（品牌蓝 `#0D7DCB`/`#0d6ec8`/`#10328F` 三选一；红 `#d92d3a`/`#D10023`） | logo 与主色同源 |
| 2 | 主色十个派生角色的具体值（原型缺失） | S2 token 表 |
| 3 | 图表 10 槽具体色值 + 色盲模拟结果 | S2 图表封装 |
| 4 | 页题 24 vs 28、圆角 4/6/8 vs 14/8/6、控件高 32 vs 40 | S4 样板视觉验收 |
| 5 | 飞书需求文档签收人与时点 | 规范与设计稿差异关闭 |
---

## 顶栏品牌区：丽珠官方 logo + 公司名 + 智合标识（2026-12-12）

**决策**：顶栏左端由单一「智合 IntelliOne」标识改为三件并存——丽珠官方 logo（原样，含 LZ 标与 LIVZON 字标，不含公司名）+ 公司名一行「珠海保税区丽珠合成制药有限公司」+ 智合标识。公司名置于智合标识正下方（12px、`--text-secondary`，<1200px 隐藏），即右列上行为智合标识、下行为法人体名称；智合标识降为 `compact` 尺寸（图标 22 + 文字 14/12），与丽珠 logo 之间用 1px 竖线分隔；<992px 只保留丽珠 logo。

**理由**：需求文档 2.2 要求顶栏出现官方 logo 与公司名，而 S2 的 `BrandMark` 注释明确「不再拼接公司全称」，两者冲突。用户 2026-12-12 明确要求三件并存，且指定丽珠 logo 用官方原稿、不重绘不改色。两个品牌并排时，母品牌（丽珠）在左、平台名（智合）在右、法人体名称附在母品牌 logo 下，层级最不易误读；公司名独占一行可避免与右侧搜索框争宽度。

**影响**：`components/layout/TopNav.tsx`（左端结构 + 竖线 + 响应式）、`components/layout/BrandMark.tsx`（新增 `size="compact"`，`nav`/`hero` 不变）、`frontend/DESIGN.md` 新增 §8.0。未改动侧栏、模块切换器、登录页。公司名与 logo 均不新增色值，沿用 `--text-secondary` / `--border-default`。

## D8 表头对齐口径调整（2026-12-12）

**决策**：表格表头不再「一律居中」，改为默认左对齐并跟随列内容对齐——数字列（`align="right"`）表头右对齐、居中列表头居中，由 `DataTable` 按同一 `align` 统一注入；页面仍不得自写表头样式。

**理由**：居中表头与右对齐数字列形成两处错位，数字列表头压在最左侧、数值贴最右侧，扫读时视线来回跳；跟随列对齐后表头与内容同轴。

**落地**：`components/ui/DataTable.tsx` 的 `onHeaderCell`；`frontend/DESIGN.md` §5.3 与 §12 第 13 条同步（v1.5）；未迁 `DataTable` 的裸 Table 由 antd 默认左对齐，无需改动。
## D9 页头色带与侧栏当前项（2026-12-12）

**决策**：
1. `PageHeader` 增加 `variant="band"`（默认）：浅 tint 底 + 14px 圆角 + 1px 主色浅描边 + 右缘渐隐斜纹丝带，标题 28px，说明一行，右侧操作同行。全站页头从「纯文字」改为「色带」，六类页面共用，不自建。
2. 侧栏底色改为画布同档 `#F3F5F7`（`--bg-sidebar` 指向 `--ant-color-bg-layout`）；当前项四信号 = tint 底 + 主色字 + 加粗 + 左缘 3px 渐变指示条。菜单结构保持原有手风琴折叠，不做分组标题（2026-12-12 用户明确要求恢复折叠效果）。
3. 页头只保留「页面级」信息（标题、说明、面包屑、页面级动作）；**表格的数据操作（新建/导出/刷新/批量）统一放在表格工具条**，参考 `/settings/users` 的 `DataTable toolbarExtra` 写法。
4. 页头两档色（`--brand-header-tint` / `--brand-grad-end`）不写死十六进制，改为主色 `color-mix` 派生；14px 圆角与 28px 字号各设专用变量（`--radius-header` / `--fs-page-band`），只给色带页头用。

**理由**：需求文档 2.2 要求「统一色带页头」与「当前项不只靠颜色」；原实现页头纯文字、当前项仅靠 antd 派生浅底，两者都不满足。色值从主色派生而非写死 `#E2F5FC`，一是换主色自动跟随，二是 `globals.css` 已锁进 design-gate 白名单，新增十六进制会被闸门拦回。

**落地**：`components/ui/PageHeader.tsx`（band 形态）、`app/globals.css`（`--bg-sidebar`、两档页头色、`--brand-indicator-gradient`、`--radius-header`、`--fs-page-band`、`.io-header-ribbon`）、`styles/antd-overrides.css`（新建，antd 批准覆盖入口：3px 渐变条 + 加粗 + 分组标题）、`lib/design/antd-theme.ts`（Menu `itemSelectedBg`/`itemSelectedColor`）、`components/layout/AppShell.tsx`（Sider 底色）、`components/layout/Sidebar.tsx`（分类分组）、`app/layout.tsx`（引入覆盖文件）；`frontend/DESIGN.md` §3.3、§7、新增 §8.7/§8.8。

**风险**：14px 与既有「圆角四档」冲突，已在 §7 升为五档并限定用途；`antd-overrides.css` 是新的全局覆盖入口，后续只能放 token 表达不了的形态。


## 追加记录（2026-12-13）：治理文件与页头规范同步

D3 中「本次未修改 AGENTS.md 及 frontend/AGENTS.md」只描述 S1 的事实，S4/UI 收口阶段对 `frontend/AGENTS.md` 做了两处对齐，属于治理文件改动（需批准）：

1. 公共组件登记表维持既有行，未新增条目；
2. 「新增页面的步骤」第 1 条由「允许自写 `<h1>` 或 `<Title level={1}>`」改为「页面标题只能由 `PageHeader` 渲染」，与 `DESIGN.md` §9.1 / §12 第 3、11 条一致。

同时修正文档与实现不一致的三处：`DESIGN.md` §3.2 的 TS 示例（`COLORS.*` → `BRAND/SEMANTIC/CHART_SERIES`）、§3.3 页头两档只由 CSS `color-mix` 派生、§3.7 补齐 `--radius-header` 第五档。
