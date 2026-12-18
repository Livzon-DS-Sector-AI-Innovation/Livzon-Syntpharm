# 智合 IntelliOne 后台设计规范

- 生效日期：2026-12-11
- 版本：以 git 提交历史为准（本文件不维护变更记录）
- 效力：**`frontend/` 下 UI 与组件样式的唯一权威规范**
- 决策依据：[ADR 0009 设计系统基础决策](../docs/adr/0009-design-system-foundation.md)
- 未定稿项与推导过程：[`docs/draft/design-system.md`](../docs/draft/design-system.md)（非权威）
- 已归档的历史材料：[`docs/reference/notion-tokens.md`](../docs/reference/notion-tokens.md)（Notion 官网营销页令牌分析，**不是**后台规范）

> 一句话：**Ant Design 提供组件，本规范提供颜色、标量与骨架；颜色只能来自 Token，页面只能来自模板。**

---

## 0. 适用范围与文件关系

### 0.1 适用

- `frontend/src/app/(dashboard)/**` 全部后台页面
- `frontend/src/components/**` 全部业务与公共组件
- `frontend/src/app/login`、`auth`、`change-password` 的**外壳与文字排版**（品牌画布视觉除外，见 0.3）

### 0.2 不适用（明确豁免）

| 对象 | 原因 |
|---|---|
| 登录页品牌画布（`globals.css` 的 `.io-login-*`、园区配图 `public/brand/login-facade-official-logo.png`、官方 logo `public/brand/livzon-logo-official-crop.png`、朱砂细线） | 独立品牌资产，颜色只接入 Token，版式不复用后台规范。登录页专属色只有 **朱砂 `#E14D2A`**，定义在 `lib/design/colors.ts` 的 `LOGIN_BRAND`，CSS 侧由 `--login-vermilion`（`FeishuLoginPanel` 注入）读取，不得在业务代码复写；用途限 slogan 上方细线、徽标盾牌图标，白底 3.96 不达文字 AA，只能当图形。**飞书图标**为官方品牌资产（`public/brand/feishu-app-icon.png`，取自 App Store 官方 512px 应用图标，仅做圆角裁切，不改色），只出现在登录按钮内。配图口径：**纯厂区实景/写实插画**（厂房、主楼、道路、绿化、卡车、路灯，不画化工装置与储罐），立面 logo 为官方样式、不改色；无动效（云朵漂移动效已随 SVG 插画下线，见 §13 第 19 项） |
| 站点图标 `app/icon.svg`、`public/favicon.ico` | 品牌资产（智合标图形），非业务样式；图形与配色同 `IntelliOneLogoMark`，改图形时两处同步 |
| `components/registration/**` 的 6 个 CSS Module | 自成一套视觉语言，属冻结专项，单独治理 |
| `components/equipment/StatsDashboard.tsx`、`components/safety/SopContentEditor.tsx`、`app/(dashboard)/quality/static-data/hplc-reference/page.tsx` | 巨型单文件冻结清单，先治理再纳规 |
| `types/generated/schema.ts` | 自动生成，禁止手改 |

### 0.3 仓库内四份设计相关文件的关系

| 文件 | 效力 | 用途 |
|---|---|---|
| `frontend/DESIGN.md`（本文件） | **权威** | 后台设计规范全部内容 |
| `docs/adr/0009-design-system-foundation.md` | 决策记录 | 为什么这样定，以及实施顺序 |
| `docs/draft/design-system.md` | 非权威草案 | 未定稿项、口径差异、待补数值 |
| `docs/reference/notion-tokens.md` | 非规范 | 历史材料归档，反向参考 |

`frontend/AGENTS.md` 中「UI 和组件样式必须遵守 `frontend/DESIGN.md`」的引用关系不变，本文件重写后该约束自动指向本规范。

### 0.4 引用与变更

- 引用本规范时写「`frontend/DESIGN.md` + 章节名」，**禁止**引用行号。
- 本文件变更：颜色、字号、骨架、组件强制项四类内容变更必须同步一份 ADR 或在既有 ADR 追加决策；纯笔误修正可直接改。
- 本文件不维护变更记录：改动历史以 `git log -p frontend/DESIGN.md` 为准，正文只描述**当前生效**的规则。
- 本文件中凡标注「S2 起生效」的条目，在对应阶段落地前不构成对现有代码的返工要求。

---

## 1. 设计原则

1. **Ant Design 是唯一组件底座。** 不重写 `Button/Input/Select/Form/Table/Modal/Drawer/Tabs/Tag`，不自研基础控件，不引入第二套 UI 库或 CSS 框架。
    **默认值优先取 antd**：能沿用 antd 组件默认（padding、圆角、阴影、间距、控件高度）时，不得自造更"好看"的值。确需偏离时，必须①说明 antd 原值、②说明偏离理由、③登记到 §13 待补充与已知差异，否则视为违规。判定基准以 `theme.getDesignToken()` 与组件源码为准，不以"看起来差不多"为准。
2. **三层颜色互不越界。** 品牌色（强调）／语义色（状态）／数据色（图表分类）各有独立用途，任一层的颜色不得挪用到另一层。
3. **一个语义只有一种实现。** 页面骨架、表格外壳、状态徽标、卡片容器、空状态，全站各只有一个入口。
4. **页面不自写外层。** 外边距、限宽、标题、面包屑由容器组件决定；页面内出现的 `padding: 24`、第二个 `h1` 均视为缺陷。
5. **一期只保证浅色。** 深色基建保留但不对外开放（见 §11）。
6. **规范可执行。** 每条约束都能被一条 grep、一个 lint 规则或一次 code review 判定，不写"应尽量"这类无法验收的表述。

---

## 2. Ant Design 与 Design System 的职责边界

### 2.1 分工表

| 层 | 归属 | 内容 | 本规范的态度 |
|---|---|---|---|
| 组件行为与可访问性 | **antd** | 焦点管理、键盘交互、ARIA、受控/非受控、表单校验、虚拟滚动 | 直接使用，不包装行为逻辑 |
| 控件视觉（尺寸/圆角/状态色） | **antd + Token** | 由 `ConfigProvider.theme.token` 驱动，antd 6 输出 `--ant-*` | 只通过 token 配置，不写 `.ant-*` 选择器 |
| 三层颜色与标量 | **Design System** | 品牌层、语义层、数据层、中性层、字号/间距/圆角/阴影 | 单一来源，业务只引用不定义 |
| 页面骨架 | **Design System** | `PageContainer`、`PageHeader` | 全站唯一骨架 |
| 业务组件外壳 | **Design System** | `DataTable`、`FilterBar`、`StatusBadge`、`SectionCard`、`StatCard`、`EmptyState` | 全站唯一实现 |
| 图表 | **Design System 封装 + echarts** | 统一封装、独立色板 | 禁止直接散用图表库 |
| 品牌资产 | 独立 | 登录页画布、logo | 只接 token，版式不复用 |

### 2.2 边界判定规则（按顺序判断）

1. antd 已有该能力 → **用 antd**，只配置 token，不新建组件。
2. antd 能力不足但可通过 token + 组合实现 → **在 `components/ui/` 组合封装**，接口以业务语义命名。
3. 必须覆盖 antd 组件级 token 才成立 → **在 `src/lib/design/antd-theme.ts` 的 `components` 集中声明**，每条注明原因。组件 token 无法表达（需选择器）时才落到 `src/styles/antd-overrides.css`，同样注明原因与适用 antd 版本，并计入升级检查清单。
4. 以上都不成立 → 停下来评审，**不允许**在模块内自行造一套。

### 2.3 明确不做

- 不重写 antd 控件，不新建 `components/ui/Button.tsx` 这类同义封装。
- 不引入 Tailwind 之外的 CSS 方案（不新增 CSS Module、不新增页面级 `.css` 文件）。
- 不在模块内建第二套 `SectionCard` / `StatCard` / `StatusBadge` 同名组件。
- 不使用模块级 `ConfigProvider`（现有设备模块 4 处属待收口遗留，见 §13）。

---

## 3. Design Token

> 本节定义**分类、命名与取值**。代码实现在 S2 落地（`src/lib/design/*`），S1 不创建任何 token 代码。

### 3.1 分层

| 层 | 回答的问题 | 前缀 | 是否随主题翻转 |
|---|---|---|---|
| 品牌层 brand | 强调色是什么 | `--brand-*` | 是（二期深色时） |
| 语义层 sem | 状态表达什么 | `--sem-*` | 否（固定值，一期深色也不改色相） |
| 数据层 chart | 图表第 N 个系列用什么色 | `--chart-*` | 是（二期提供深色变体） |
| 身份层 identity | 这个人是谁（头像兜底底色） | `--avatar-*` | 否（固定值，同姓名跨主题同色） |
| 中性层 neutral | 背景/边框/文字 | `--bg-*` `--border-*` `--text-*` | 是 |
| 标量层 scalar | 字号/间距/圆角/阴影 | `--fs-*` `--space-*` `--radius-*` `--shadow-*` | 否 |

### 3.2 命名规范

**CSS 变量**：`--{层}-{语义}[-{变体}]`

- 层：`brand` / `sem` / `chart` / `bg` / `border` / `text` / `fs` / `space` / `radius` / `shadow`
- 语义：小写连字符，用**用途**不用色名。`--sem-error` ✅，`--sem-red` ❌
- 变体：`-bg`（底色）、`-bd`（边框色）、`-hover`、`-active`、`-disabled`

**TypeScript 常量**（`src/lib/design/`）：按层分组、SCREAMING_SNAKE、与 CSS 变量同名同义。

```ts
BRAND.primary             // ↔ --brand-primary
SEMANTIC.success.base     // ↔ --sem-success
CHART_SERIES[0]           // ↔ --chart-1
SPACE[4]                  // ↔ --space-4（16px）
RADIUS.panel              // ↔ --radius-panel
FONT_SIZE.page            // ↔ --fs-page
```

**三档写入许可**：

| 写法 | 允许 | 说明 |
|---|---|---|
| `var(--brand-primary)` / `token.colorPrimary` / `className="text-[var(--text-secondary)]"` | ✅ | Token |
| 语义化类名（`.io-text-page`、`ant-*` 组件属性） | ✅ | 别名/封装 |
| `#0E7490`、`#fff`、`rgb(...)`、`bg-[#...]` | ❌ | 新增一律拦截 |
| 行内 `fontSize: 14`、`padding: 24`、`borderRadius: 8` | ❌ | 必须用标量 token |

### 3.3 品牌层（Brand）

**主色：`#0E7490`（青蓝，色相 193°，饱和度 82%，明度 31%）**

- 决策：13 套候选中选定 A6，见 ADR 0009。
- 对比度实测：白字于主色 **5.36:1**（正文 AA 通过），主色于侧栏底 `#F3F5F7` 上 **4.90:1**（非文本 ≥3:1 通过）。
- 与固定语义色距离：最近为信息色 `#245FC9`（RGB 距离 65），足够区分，品牌色与状态色不混淆。

| 角色 | 变量 | 值 | OKLCH (L/C/H) | 用途 | 校验 |
|---|---|---|---|---|---|
| primary | `--brand-primary` | `#0E7490` | 0.520 / 0.094 / 223 | 主按钮填充、选中态、链接、强调图标、导航当前项指示条 | 白字 5.36 |
| hover | `--brand-hover` | `#23809C` | 0.560 / 0.094 / 223 | 主按钮 hover、链接 hover | 白字 4.53 |
| pressed | `--brand-active` | `#00627B` | 0.460 / 0.094 / 223 | 主按钮按下 | 白字 6.92 |
| dark | `--brand-deep` | `#004D61` | 0.390 / 0.094 / 223 | 深压层级、图表柱深端 | — |
| tint | `--brand-tint` | `#E8F8FE` | 0.968 / 0.019 / 223 | 表格行选中底、浅色强调块 | 装饰（于白 1.09） |
| tint-hover | `--brand-tint-hover` | `#D5F0FA` | 0.938 / 0.032 / 223 | 选中行 hover | — |
| border-tint | `--brand-border-tint` | `#B7DAE8` | 0.868 / 0.041 / 223 | 强调卡片描边 | 装饰（于白 1.48） |
| border-hover | （无独立 CSS 变量，随 antd `colorPrimaryBorderHover`） | `#97C4D6` | 0.795 / 0.054 / 223 | 强调块描边 hover | — |
| ring | `--brand-ring` | `#4B91A9` | 0.620 / 0.080 / 223 | 焦点环 | 于白 3.55 / 于画布 3.24 |
| glow | `--brand-glow` | `rgba(14,116,144,0.16)` | — | 光晕（仅主操作区） | 叠加层，无对比度要求 |
| on-primary | `--brand-on-primary` | `#FFFFFF` | — | 主色面上的文字 | 于主色 5.36 |
| 页头 tint | `--brand-header-tint` | `color-mix(主色 9%, 白)` ≈ `#E9F2F5` | — | 页头色带底色（§8.7） | 装饰（底色，不承载对比度） |
| 渐变浅端 | `--brand-grad-end` | `color-mix(主色 4%, 白)` ≈ `#F5F9FB` | — | 页头色带右缘渐隐终点（§8.7） | 装饰 |

> 页头两档不再写死十六进制：由主色按固定比例混白派生，换主色自动跟随，同时避免在 `globals.css` 新增硬编码色值（design-gate `color` 规则）。

**派生方式（S2 已落地）**：固定主色色相 H=223.4°，在 OKLCH 空间按角色调 L/C；hover 的 ΔL 取"白字仍 ≥4.5:1"的最大值（+0.04）。`src/lib/design/colors.ts` 的 `BRAND` 保存 primary / hover / active / deep / tint / tintHover / border / borderHover / ring / glow / onPrimary 这些**固定值**；页头两档（`--brand-header-tint` / `--brand-grad-end`）只在 `globals.css` 由 `color-mix` 派生，不设 TS 常量，避免两处取值分叉。生成与校验脚本见 `logs/design-system-s2-20261211/`。除本表列出的值外，不得在代码里手写近似色。

### 3.4 语义层（Semantic）

语义色**固定，不随品牌色变化**；品牌色换色不影响本表。五组定义（每组 3 个值）：

| 语义 | base | bg | bd | 白字于 base | base 于 bg | bd 于 bg |
|---|---|---|---|---|---|---|
| 成功 success | `#18764B` | `#E8F5ED` | `#579673` | 5.63 | 5.01 | 3.11 |
| 警告 warning | `#935609` | `#FFF1DD` | `#B2804F` | 5.87 | 5.28 | 3.10 |
| 错误 error | `#B42318` | `#FDE8E8` | `#CF675A` | 6.57 | 5.60 | 3.12 |
| 信息 info | `#245FC9` | `#E7EFFF` | `#5B89DA` | 5.91 | 5.12 | 3.01 |
| 停用 neutral | `#526477` | `#EDF0F3` | `#7E8C9B` | 6.09 | 5.32 | 3.00 |

- `bd` 为 `bg` 的描边配套值，用于 Alert/Tag 边框。生成方式：沿 OKLab 从 `bg` 向 `base` 插值，取"与 `bg` 的非文本对比刚好 ≥3:1"的最小比例（最不抢眼），实测 3.00–3.12。
- 变量名：`--sem-success` / `--sem-success-bg` / `--sem-success-bd`（其余四组同构）；值在 `src/lib/design/colors.ts` 的 `SEMANTIC`。

**语义判定顺序**（业务同学据此选 tone，不要按"看起来该用什么色"选）：

| 业务含义 | tone |
|---|---|
| 完成、通过、启用、正常、合格 | `success` |
| 待处理、待审、临期、有偏差但未超限 | `warning` |
| 失败、驳回、超限、不合格、异常 | `error` |
| 进行中、已提交、信息提示、新流程节点 | `info` |
| 已停用、已作废、已归档、草稿 | `neutral` |
| 当前选中、品牌强调（非状态） | `brand` |

> 注意：`warning` 不等于"重要"，`error` 不等于"删除按钮"。业务含义决定语义，不按视觉强度选。

**判例 1（2026-12-12 偏差详情页收口）：「待办 / 当前环节 / 流程进行中」一律走 `brand`，不进语义色。**

理由：待办表达的是「轮到谁」，属工作流位置而非异常状态；`warning` 已被「临期 / 超期 / 有偏差未超限」占用，两者同屏会让人误判优先级。板块标题的待办态（主色色条 + 主色图标底 + 待办标签）、导航条当前项、流程节点进行中，三处同源，统一用 brand 系（`--brand-primary` / `--brand-tint` / `--brand-active` / `--brand-tint`）。

**判例 2：`<Tag>` 的预设色（`color="gold|blue|success|red|processing"`）不得用于状态表达。**

antd 预设色板（gold=`#faad14`）不读 `colorWarning`，即使 `antd-theme.ts` 已绑定语义色也不会跟随，结果就是「同一状态在 Tag 上是 antd 默认色、在别处是语义色」。状态一律用 `components/ui/StatusBadge`（tone → 语义 token）。

### 3.5 数据层（Chart）

图表**必须**使用独立色板，与外层的品牌色/语义色解耦：

| 槽 | 变量 | 值 | 定位 | 对白底 | 说明 |
|---|---|---|---|---|---|
| 1 | `--chart-1` | `#547ECD` | 蓝紫 | 4.01 | 主序列色 |
| 2 | `--chart-2` | `#CA7E31` | 琥珀 | 3.21 | |
| 3 | `--chart-3` | `#835BAE` | 紫 | 5.16 | |
| 4 | `--chart-4` | `#00976D` | 翡翠 | 3.72 | |
| 5 | `--chart-5` | `#D46565` | 砖红 | 3.59 | |
| 6 | `--chart-6` | `#539FA3` | 浅青 | 3.06 | |
| 7 | `--chart-7` | `#A85A99` | 品红 | 4.58 | |
| 8 | `--chart-8` | `#A2933B` | 黄绿 | 3.10 | |
| 9 | `--chart-9` | `#3E4348` | 深灰 | 9.99 | 备用，仅系列数 >8 |
| 10 | `--chart-10` | `#8D9195` | 浅灰 | 3.17 | 备用，仅系列数 >8 |
| 辅助 | `--chart-axis` `--chart-grid` `--chart-tooltip-bg` | 走中性层 | — | — | 坐标轴、网格线、提示框 |

**已实测的分离度**（S2 生成时验证，脚本与完整矩阵见 `logs/design-system-s2-20261211/`）：

- 距品牌色最小感知距离 **0.114**，距任一语义色最小 **0.10** —— 不复用品牌/状态色。
- 相邻槽位 OKLab 距离 **≥0.205**；绿色盲（deuteranopia）**≥0.081**、红色盲（protanopia）**≥0.181**。
- 对白底对比度 **≥3.06**（功能性图形门槛 3:1）。
- 已知限制：槽 5 与槽 6 的灰度差仅 0.015，灰度打印时接近；需灰度安全时改用槽 9/10。

**硬规则**：

1. 首色**不得**使用品牌主色（避免"图表里最醒目的颜色"随主题变化而失去分类意义）。
2. 任一槽位**不得**使用五个语义色（`#18764B`/`#935609`/`#B42318`/`#245FC9`/`#526477`），否则"图表里的红色"无法区分是错误还是第 3 个分类。
3. 相邻槽位在浅色底上必须可辨；S2 生成时需通过灰度与色盲模拟（deuteranopia / protanopia）检查。
4. 除颜色外必须有第二编码：线型（实线/虚线/点线）、标记形状、或直接数值标签。仅靠颜色区分不通过验收。

### 3.6 中性层

冷中性，与品牌同色域（H≈223，极低彩度）。对比度列为"白底 / 画布底"：

| 变量 | 值 | 用途 | 对比度（白 / 画布） |
|---|---|---|---|
| `--bg-canvas` | `#F3F5F7` | 页面画布（内容区底色） | 1.09 / — |
| `--bg-surface` | `#FFFFFF` | 面板、卡片、表格 | — / 1.09 |
| `--bg-subtle` | `#F4F7F9` | 表头、次级区块底 | 1.07 / 1.02 |
| `--bg-sidebar` | `#F3F5F7` | 侧栏 | 1.09 / — |
| `--color-fill` | `#E9EEF0` | hover 填充 | 1.15 / 1.06 |
| `--border-default` | `#DFE7EB` | 面板/卡片/表格边框（装饰） | 1.25 / 1.15 |
| `--border-subtle` | `#E3E8EA` | 分割线（装饰） | 1.24 / 1.14 |
| `--text-primary` | `#223447` | 标题、主要正文 | 12.73 / 11.68 |
| `--text-secondary` | `#5A6F77` | 次要文字、表头、说明（**画布可用**） | 5.28 / **4.83** |
| `--text-secondary-on-surface` | `#627486` | 仅白卡/白底内的次要文字（**画布禁用**） | 4.81 / **4.41 ❌** |
| `--text-tertiary` | `#647277` | 三级文字、占位符（画布可用） | 4.98 / 4.56 |
| `--text-quaternary` | `#84979F` | 仅禁用态（豁免 AA） | 3.04 / 2.79 |

- 落地位置：`src/lib/design/colors.ts` 的 `NEUTRAL`，经 `ConfigProvider` 注入；`globals.css` 的兼容别名指向 `--ant-*`，因此别名自动跟随，不再单独维护色值。
- **画布规则**：`#627486` 于画布底仅 4.41:1，不达 AA，**禁止用于画布背景上的普通文字**；需要更柔和的灰且背景是白卡时用它，背景是画布时用 `--text-secondary`。
- 三级文字与次级文字在白底上的明度接近（4.98 vs 5.28，受 4.5:1 下限约束无法再拉开），层级靠**字号与字重**区分，不靠再降对比度。
- `--text-quaternary` 只允许出现在禁用态与装饰性图标上；占位符已改绑 `--text-tertiary`（见 `colorTextPlaceholder`）。
- 禁止新增第五套灰：现有 `#1f2937`（Tailwind gray-800）等散落灰值归入 S3/S6 清理白名单。

### 3.7 标量层

**字号（后台 5 档）**

| 档位 | 变量 | 值 | 字重 | 行高 | 用途 | 对应实现 |
|---|---|---|---|---|---|---|
| page | `--fs-page` | 24px | 600 | 1.25 | 页面主标题 | `PageHeader`（**真 `<h1>`**，视觉取 `--fs-page`；不要用 `Typography.Title` 生成页面主标题——antd v6 的 `level` 会强制标签名，`level={3} component="h1"` 实际渲染 `<h3>`） |
| dialog | `--fs-dialog` | 20px | 600 | 1.3 | 弹窗/抽屉标题、模块标题 | antd Modal/Drawer 标题 |
| section | `--fs-title` | 16px | 600 | 1.375 | 区块标题、卡片标题 | `SectionCard` / `SectionTitle` |
| body | `--fs-body` | 14px | 400 | 1.5 | 正文、表格内容、表单标签 | antd 默认 |
| caption | `--fs-caption` | 12px | 400 | 1.5 | 辅助说明、时间戳、单位 | `Typography.Text type="secondary"` |

- 例外：KPI 数值 24px/600（`--fs-metric`，`StatCard` 内使用）；登录页品牌画布可用 display 档（后台页面不使用）。
- **禁止**在业务代码写 `fontSize: <数字>` 或 `text-[<N>px]`。

**间距**

| 变量 | 值 | 用途 |
|---|---|---|
| `--space-1` | 4px | 图标与文字、标签内 |
| `--space-2` | 8px | 控件间、按钮组 |
| `--space-3` | 12px | 表格工具栏、卡片头部元素间 |
| `--space-4` | 16px | 栅格 gutter、页面区块间距（`PageContainer` 的 `space-y-4`） |
| `--space-5` | 20px | 紧凑卡片内边距、弹窗内容边距 |
| `--space-6` | 24px | 页面外边距（`AppShell`）、卡片内边距（antd Card 默认） |
| `--space-8` | 32px | 大区块分隔 |
| `--space-10` | 40px | 空状态、整页留白 |

- 阶梯为 4 的倍数，**不新增** 6/10/14/18 这类非阶梯值。
- 页面外边距由 `AppShell` 提供（24px），`PageContainer` 不叠加，**页面内禁止再写 `padding: 24`**。

**圆角**

| 变量 | 值 | 用途 |
|---|---|---|
| `--radius-sm` | 4px | Tag、小徽标、复选框 |
| `--radius-ctrl` | 6px | 输入框、按钮、下拉（antd 默认） |
| `--radius-panel` | 8px | 卡片、面板、表格外框、弹窗 |
| `--radius-header` | 14px | 仅色带页头（§8.7），不得他用 |
| `--radius-full` | 9999px | 头像、状态点、圆形按钮 |

**阴影**（三档，不多不少）

| 变量 | 用途 |
|---|---|
| `--shadow-panel` | 静止卡片/面板 |
| `--shadow-hover` | 可交互卡片 hover |
| `--shadow-float` | 下拉、弹窗、抽屉、浮层 |

### 3.8 单一来源：S2 完成态

| 项 | S1 现状（已解决） | S2 完成态（当前代码） |
|---|---|---|
| 主题入口 | `Providers.tsx` 只切 algorithm，不设 token | 唯一 `ConfigProvider`：`theme = { algorithm, token: buildAntdThemeToken(resolved) }`，来源 `lib/design/antd-theme.ts` |
| 品牌层 | 无（靠 antd 默认蓝 `#1677ff`） | `--brand-*` 十角色齐备（`lib/design/colors.ts` 的 `BRAND`） |
| 语义层 | antd 默认 + Notion 硬编码并存 | `--sem-*` 五组固定（`SEMANTIC`） |
| 数据层 | 手写数组，以旧品牌紫打头 | `--chart-1..10`（`CHART_SERIES`）+ `components/ui/charts` 封装 |
| 标量 | 圆角有别名，间距/字号靠字面量 | `SPACE` / `RADIUS` / `SHADOW` / `FONT_SIZE` 四组 token；`--space-1..10` 已进 `globals.css` |
| 模块级 ConfigProvider | 4 处（设备模块） | 0 处（4 处已移除） |
| 旧主题文件 | `lib/antd-theme.ts`（Notion 紫） | 已删除，无引用残留 |
| 兼容别名 | 100+ 条（`globals.css`） | 仍为 100+ 条（只增未减：新增 `--space-*`/`--chart-*`）；收缩至 ≤30 留到 S3/S6 |

- 状态字典与渲染器同样单一来源：`lib/design/status.ts`（`defineStatusMap`）+ `components/ui/StatusBadge`；`lib/status` 仅作兼容 re-export。
- 验收命令：`grep -rn "ConfigProvider" src --include=*.tsx` 只应命中 `components/Providers.tsx`。

### 3.9 身份层（Identity）

姓名头像的兜底底色（无飞书头像时显示「姓名首字 + 色块」）。与品牌 / 语义 / 数据层职责正交：它不表达强调、状态或数据分类，只回答「这个人是谁」。**仅**允许 `UserAvatar` / `UserLabel` 的兜底底色使用，不得挪作标签、图表、状态点或装饰背景。

| 槽 | 变量 | 值 | 定位 | 白字对比度 |
|---|---|---|---|---|
| 1 | `--avatar-bg-1` | `#218279` | 青 | 4.63 |
| 2 | `--avatar-bg-2` | `#3179b7` | 蓝 | 4.62 |
| 3 | `--avatar-bg-3` | `#4e63ae` | 靛 | 5.65 |
| 4 | `--avatar-bg-4` | `#756aba` | 蓝紫 | 4.64 |
| 5 | `--avatar-bg-5` | `#83559e` | 紫 | 5.59 |
| 6 | `--avatar-bg-6` | `#a15a94` | 紫红 | 4.77 |

- 前景统一 `--avatar-fg-*` = `#FFFFFF`：6 槽白字对比度均 ≥4.62（§4.3 门槛 4.5）。
- 槽位由姓名 hash 取模决定（纯函数，同姓名永远同色，SSR/CSR 一致）。
- **不随主题翻转**：二期深色沿用同一组值，认人线索不漂移。
- 已实测分离度（脚本与数据见 `logs/avatar-palette-20261212/`）：相邻槽 OKLab 距离 ≥0.061；距品牌主色 ≥0.066；距任一语义色 ≥0.060。
- 色域限定冷色（OKLCH H 186–334），**禁止**引入红 / 绿 / 黄等状态色相，否则头像会被读成状态徽标。
- 唯一来源是 `src/lib/design/colors.ts` 的 `AVATAR_SERIES` / `AVATAR_ON`；CSS 镜像在 `src/lib/design/avatar.css`，由 `scripts/check-design-token-sync.mjs` 防漂移。
- 新增或调整槽位必须重算对比度并在本表登记。

---

## 4. 颜色规范

### 4.1 三层用法边界

| 层 | 可以出现的位置 | 禁止出现的位置 |
|---|---|---|
| 品牌色 | 主按钮、链接、选中态、导航当前项指示条、聚焦环、强调图标/左边框 | 状态徽标、图表系列色、错误/警告提示、表格 zebra |
| 语义色 | `StatusBadge`、`Alert`、表单校验、KPI 异常值、状态相关的左边框/圆点 | 主按钮填充、导航、普通链接、图表系列色、装饰性背景 |
| 数据色 | 图表系列、图例、数据驱动的色块（如甘特条） | 任何非数据语境（按钮、标签、状态） |
| 身份色 | 人名头像兜底底色（`UserAvatar` / `UserLabel`） | 标签、图表、状态点、按钮、装饰性背景 |
| 中性色 | 背景、边框、文字、分割线 | 需要表达语义的地方（用语义色而非灰） |

### 4.2 表面层级（由深到浅三档）

1. **画布**：`--bg-canvas`（页面内容区）
2. **面板**：`--bg-surface` + `--border-default` 描边（卡片、表格、抽屉内容）
3. **浮层**：`--bg-surface` + `--shadow-float`（下拉、弹窗）

- 不使用"半透明黑遮罩"做层次（antd Modal 遮罩除外）。
- 不用阴影表达层级以外的装饰（禁止 `box-shadow` 描边 + 边框同时出现）。

### 4.3 对比度门槛（验收硬指标）

| 类别 | 门槛 | 适用范围 | 判定方式 |
|---|---|---|---|
| 普通正文文字 | **≥ 4.5:1** | 14px 及以下的正文、表格内容、表单标签、说明文字、占位符、链接 | 前景 vs 直接背景（画布或白卡各自判定） |
| 大号文字 | **≥ 3:1** | ≥18.66px 加粗 或 ≥24px（页题、弹窗标题、KPI 数值） | 同上 |
| 功能性控件边界 | **≥ 3:1** | 输入框/选择器/复选框/单选框/按钮的可见边界、焦点环 | 边界 vs 相邻背景 |
| 功能性图形 | **≥ 3:1** | 图表线条与色块、状态图标、导航当前项指示条 | 图形 vs 相邻背景 |
| 纯装饰性分割线 | **不强制** | 表格线、卡片描边、区块分隔线、页头底边 | 不参与验收，只需肉眼可见 |

- **装饰与功能的分界**：用户需要靠它"认出可操作"（输入框边框、复选框）→ 功能性，按 3:1；只用于分隔信息区块（表格行线、卡片描边）→ 装饰，不强制。
- **画布规则**：`#627486`（`--text-secondary-on-surface`）于画布底仅 4.41:1，禁止用于画布上的普通正文；画布上必须用 `--text-secondary`（`#5A6F77`，4.83:1）。白卡内可用前者。
- **禁用态豁免**：`--text-quaternary`（`#84979F`，3.04:1）只允许用于 disabled 状态；占位符不得用它（antd `colorTextPlaceholder` 已改绑 `--text-tertiary`）。
- 已登记的实测值（S2）：主按钮白字 5.36、hover 白字 4.53、焦点环于白 3.55 / 于画布 3.24、语义 base 于 bg 5.01–5.60、语义描边于 bg 3.00–3.12、图表最低 3.06。
- 新颜色进入系统前必须给对比度数值（含所在背景），不给数值视为未完成。

### 4.4 禁止清单

- 禁止在业务代码出现 hex / `rgb()` / `rgba()` / Tailwind 任意色值（`bg-[#...]`）。
- 禁止用品牌色表达状态（"这个成功了所以用主色"不成立）。
- 禁止用语义色做图表分类色或装饰色。
- 禁止用"信息色"做主按钮（信息色只出现在提示类组件）。
- 禁止在浅色模式下用白色文字压浅底（除品牌色/语义色实心底）。
- 禁止为单个页面调整 `colorPrimary`（模块级 `ConfigProvider`）。

---

## 5. 字体与排版

### 5.1 字体栈

```
-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial,
'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif
```

- 现状已由 `globals.css` 的 `body` 定义；S2 起同时注入 antd `fontFamily` token，保证 antd 组件与自定义元素同栈。
- 不引入 `next/font` 与外部字体文件（`public/` 下的 `.ttf` 不接入）；数值/编号使用等宽场景时用 `tabular-nums`，不引第二套字体。
- Notion Sans / Inter 不适用（属归档材料的营销页字体）。

### 5.2 标题层级（语义与视觉分离）

- 每个页面**有且仅有一个 `<h1>`**，由 `PageHeader` 渲染（24px/600）。
- 语义层级（h1→h4）与视觉档位（24/20/16/14）不是一一对应；视觉由 token 决定，语义由 DOM 决定。
- **禁止**：`<Card title="页面标题">` 代替 `<h1>`；`sr-only` h1 + 可见 h2 的双写；一页两个 h1；h1 小于 20px。

### 5.3 文本默认值

| 文本类型 | 字号/字重 | 颜色 |
|---|---|---|
| 页面标题 | 24 / 600 | `--text-primary` |
| 区块标题 | 16 / 600 | `--text-primary` |
| 正文、表格内容 | 14 / 400 | `--text-primary` |
| 表头、字段名、次要说明 | 14 / 400 | `--text-secondary`（画布可用）；白卡内可用 `--text-secondary-on-surface` |
| 辅助信息、时间、单位 | 12 / 400 | `--text-tertiary` |
| 占位符 | 继承 | `--text-tertiary`（不得用 `--text-quaternary`） |
| 禁用文字 | 继承 | `--text-quaternary`（唯一豁免 AA 的场景） |
| 链接 | 继承字号 | `--brand-primary`，hover `--brand-hover` |
| 数字（KPI） | 24 / 600 | 默认 `--text-primary`；异常值可用语义色 |

- **表格对齐口径**：表头默认左对齐、不换行，并跟随列内容对齐——数字列（`align="right"`）表头右对齐、居中列表头居中（`DataTable` 按同一 `align` 统一注入，页面不得自行覆盖）；内容按类型对齐——文本列左对齐、数字列右对齐并使用 `tabular-nums`。列上只写 `align`，表头对齐由 `DataTable` 推导，不要为了「表头好看」单独改某一侧。
- 表头底色、表头文字色、表头分隔线由 `antd-theme.ts` 的 `components.Table` 统一提供：`headerBg`=`NEUTRAL.fill`、`headerColor`=`NEUTRAL.textSecondary`、`headerSplitColor`=`NEUTRAL.border`（取值以 `src/lib/design/colors.ts` 为准，不引用 CSS 别名以免二次漂移）。页面禁止自写 `styles.header` 或 `.ant-table` 选择器。
- 中文正文不使用斜体；英文缩写首次出现给中文全称（属内容规范，此处仅提示）。

### 5.4 信息密度与文案克制

后台用户是受训岗位人员，不是首次使用者。**解释性文字是负债而非服务**：每多一句说明，用户就多一次扫描、多一次判断「这句要不要读」。本节约束的是「什么时候才允许出现说明文字」，与 §5.3「文字怎么显示」互补。

#### 5.4.1 提示语分级（只有 L2 / L3 允许常驻）

| 级别 | 场景 | 唯一允许位置 | 上限 | 示例 |
|---|---|---|---|---|
| **L0** | 标签已自解释（「发生部门」「发现日期」） | **无**，禁止任何补充 | — | 不得给「发生部门」加「请选择偏差发生的部门」 |
| **L1** | 格式示例 | `placeholder` | ≤20 字 | `例：14:30`、`例：DEV-2026-001` |
| **L2** | 影响决策的业务规则 | `Form.Item extra` / `FieldHint` | ≤40 字单句 | 「提交后进入部门负责人审核」 |
| **L3** | 高风险、不可逆、合规强制 | `Alert` | 一页 ≤1 个 | 「删除后不再出现在台账中，操作记入审计日志」 |

#### 5.4.2 说明文字只能走四个通道

| 通道 | 层级 | 组件 | 位置 |
|---|---|---|---|
| `SectionCard.subtitle` | 板块级 | `SectionCard` | 区块标题下方 |
| `FieldHint` | 字段级 | `components/ui/FieldHint` | 字段下方或 `Form.Item extra` |
| `DraftBanner` | 状态级 | `components/ui/DraftBanner` | 区块内容区顶部（草稿/未提交提示） |
| `Alert` | 页面级 | antd `Alert` | 页面或区块顶部 |

**禁止**：手写灰字段落（`<p className="text-[var(--color-slate)]">`、`Typography.Text type="secondary"`）承担说明职能；在卡片内自绘彩色提示框（`border` + `bg` + `rounded` 的 div）代替 `DraftBanner` / `Alert`。

#### 5.4.3 条数上限（可数，review 直接判定）

| 范围 | 上限 |
|---|---|
| 一个页面 `Alert` | ≤1（状态类；表单校验与错误提示不计） |
| 一个页面 `Tooltip` | ≤3 |
| 一个 `SectionCard` 内的说明文字 | ≤2 处 |
| 一个字段的说明（`FieldHint` + `extra`） | 1 处，不得 label、extra、placeholder 三处重复同一规则 |

> 必读业务规则**不得只写在 `Tooltip` 里**：Tooltip 在打印、窄屏、键盘操作下会丢失。

#### 5.4.4 `placeholder` 只放格式示例，禁放规则

凡 `placeholder` 含「将 / 会 / 不可 / 需 / 请先 / 满足其一 / 二者」等规则性表述，一律视为规则说明违规，须移到 `FieldHint`。理由：placeholder 在用户开始输入时消失，此时正是最需要规则的时候。

#### 5.4.5 AI 生成文案的准入自检

生成任何界面文案前，必须能回答：

1. **删掉它，用户会不会做错？** 答不出 → 删。
2. **这条规则有没有后端实现或设计文档依据？** 找不到 → 标 `待确认` 上报，不得写进界面（AI 编造业务规则比文案冗余危险得多）。
3. **同一事实是否已在页面别处出现？** 已出现 → 不写第二遍。

#### 5.4.6 字号职能

| 用途 | 字号 | 颜色 |
|---|---|---|
| 规则说明、字段提示 | 14（`--fs-body`） | `--text-secondary` |
| 纯元信息（时间、条数、单位、模型名） | 12（`--fs-caption`） | `--text-tertiary` |

**12px 不得承担规则说明职能**：它与 14px 正文仅差 2px，同为灰色时读不出结构，且中文 12px 在 1440 屏上偏小。层级靠字号与字重区分，不靠继续降低对比度（与 §3.6 一致）。

---

## 6. 间距与栅格

### 6.1 页面骨架间距（唯一口径）

| 位置 | 值 | 由谁提供 |
|---|---|---|
| 内容区外边距 | 24 | `AppShell` |
| 页面内区块间距 | 16 | `PageContainer`（`space-y-4`，页面不自加间距） |
| 区块内边距 | 24 | `SectionCard`：内容区 `px-6 py-6`、标题区 `px-6 py-3`，对齐 antd `bodyPadding` / `headerPadding`（= `paddingLG` = 24）。页面不得覆盖 |
| 表格工具栏与表格间 | 12 | `DataTable`/`FilterBar` |
| 栅格列间距 | 16 | `Row gutter={[16,16]}` |
| 表单字段纵向间距 | 16 | antd `Form` 默认 |
| 按钮组内间距 | 8 | antd `Space size="small"` |

### 6.2 栅格与响应式

- 栅格用 antd `Row/Col` 或 Tailwind `grid`，gutter 固定 `[16,16]`。
- 断点沿用 antd/Tailwind 默认：`sm 640 / md 768 / lg 992 / xl 1200 / xxl 1600`。
- 断点类必须写"容器感知"的降级（`xs={24} md={12} lg={8}`），禁止只写固定 `span={12}`。
- 最小支持宽度 1280（桌面主场景）；1440 为设计基准；≥1600 不放大内容、只增加留白。

### 6.3 限宽

| 页面类型 | 限宽 |
|---|---|
| 列表/台账 | 满宽（受 1440 视觉上限约束，超出留白） |
| 详情 | 满宽，主信息 2/3 + 侧栏 1/3 |
| 表单 | 960（`PageContainer variant="form"`） |
| 看板 | 满宽 + 栅格 |

- 全站**只允许** 960 与满宽两种内容宽度；历史 900 / 1280 属待清理（见 §13）。

---

## 7. 圆角、阴影与控件尺寸

- 圆角只用 §3.7 五档；禁止四档之外写 `borderRadius` 字面量（`rounded-xl` 即 12px，视同违规）。第五档 14 只允许经 `--radius-header` 用于色带页头（§8.7），其它场景用 8 或 12 之外的档位一律视为手写。
- 阴影只用三档；禁止自定义 `boxShadow` 字符串。
- **带边框的容器不加常态阴影**：antd `Card` 的行为是 `&:not(.ant-card-bordered)` 才用 `boxShadowTertiary`，即「有边框靠边框分隔，无边框才靠阴影」。业务容器普遍已有 1px 边框，因此常态不应再叠 `shadow-sm`。
- **hover 抬升用 `--shadow-panel`**（= antd `boxShadowCard`，`0 1px 2px -2px / 0 3px 6px / 0 5px 12px`），由 `@theme inline` 注册为 `shadow-panel` 工具类。
- **选中 / 高亮不得用阴影模拟描边**：`box-shadow: 0 0 0 Npx` 是零偏移零模糊的实心环，本质是描边不是投影，应改 `border` / `outline` / `ring` 配合语义色。
- **浮层阴影由 antd 提供**（Modal / Drawer / Dropdown / Popover），页面不手写；`--shadow-hover` / `--shadow-float` 仅用于确有悬浮语义的场景。
- 叠加在内容上的半透明标记层（如 PDF 批注高亮）用 `color-mix(in srgb, var(--sem-*) N%, transparent)` 表达，不写 `rgba()` 字面值。
- 控件高度**沿用 antd 默认**（不自定义）；设备模块现有的 `controlHeight: 44` 属待收口遗留。
- 表格行高 44–48（`size="middle"` 为基准），紧凑模式仅用于高密度台账并在页面内说明。

---

## 8. 页面模板

全站页面必须落在以下 4 类模板之一（例外见 8.5）。模板由 `PageContainer` + `PageHeader` 承担，页面只填内容。

### 8.0 外壳：顶栏品牌区

- 顶栏高 64（antd `Layout.Header`），白底、1px 底边线（`--border-default`），无阴影。
- 左端三件品牌要素，缺一不可：
  1. **丽珠官方 logo**：`public/brand/livzon-logo-official-crop.png`，高 28（≥992px 为 32）、宽自适应、纵向居中；原样使用，不得重绘 / 改色 / 加公司名 / 加字。纵向 flex 内必须 `self-center object-contain`，否则会被拉伸变形。
  2. **智合标识**：1px 竖分割线（`--border-default`，高 24）后接 `BrandMark size="compact"`（图标 22 + 「智合 IntelliOne」），链到 `/home`；位于丽珠 logo 右侧。
  3. **公司名一行**「珠海保税区丽珠合成制药有限公司」：12px（`--fs-caption`）、`--text-secondary`，在智合标识正下方（右列第二行）；<1200px 隐藏。
- 移动端（<992px）只保留丽珠 logo（高 28），智合标识、竖线、公司名全部隐藏，避免与汉堡按钮、搜索、用户信息抢宽度。
- 右端顺序固定：全局搜索 → 通知 → 用户信息（全站唯一一处，不得重复）。
- 本区属品牌资产 + 骨架：改版式需同步本节并在 ADR 0009 追加决策；`public/brand/` 下的官方 logo 文件本身不得修改。

### 8.1 list（列表/台账）

```
PageContainer(variant="list")
├─ PageHeader(title, subtitle?, actions)        ← 唯一 h1
├─ FilterBar（配置驱动：关键词/状态/日期；筛选条件需可回链 URL——现状 FilterBar 仅受控 props、无 URL 同步，S4 补齐）
├─ DataTable（分页/空态/错误态/列显隐/导出/密度）
└─ 批量操作条（仅在有批量动作时出现，置于表格上方）
```

验收：无页面自写外层 `padding`；表格为空时渲染 `EmptyState` 而非空表；取数失败渲染 `DataUnavailable` 而非空表。

### 8.2 detail（详情）

```
PageContainer(variant="detail")
├─ PageHeader(breadcrumbs, title, meta, actions)  ← 面包屑与操作区唯一入口
├─ 摘要条（关键字段 4–6 项，横排）
├─ 主区 2/3（SectionCard × N）+ 侧栏 1/3（流程/状态/关联）
└─ Tabs（仅在内容确有分组时）
```

验收：面包屑不重复（`PageHeader` 会自动提升到全局）；无手写 `Breadcrumb`。

### 8.3 form（表单）

```
PageContainer(variant="form")                    ← 限宽 960
├─ PageHeader(title, subtitle, actions=[取消, 提交])
├─ SectionCard × N（每卡一个逻辑分组，两列栅格）
└─ 底部固定操作区（仅长表单）
```

验收：必填项有 `required` 标记与规则；校验错误就近展示；提交中禁用提交按钮。

### 8.4 dashboard（看板）

```
PageContainer(variant="dashboard")
├─ PageHeader(title, meta=时间范围, actions=刷新/导出)
├─ StatRow（KPI 卡 2–5 个）
├─ 图表区（栅格 2 列 / 1 列，含空态与加载态）
└─ 明细表或 Top N 列表（可选）
```

验收：宽度 <1280 时栅格降级为单列；图表有空态；不使用固定 `repeat(4,1fr)`。

### 8.5 例外

| 例外 | 处理 |
|---|---|
| OCR / 图像核对类页面（`pressure/ocr-input`、`label-verification`） | 专属工作区，不进 4 类模板；外壳与页头仍必须用 `PageContainer`+`PageHeader` |
| `full` 变体 | 全屏画布（如图编辑），需在页面注释说明理由 |
| 冻结清单页面 | 迁移前豁免，登记在草案待办 |

### 8.6 统一禁止

- 页面自写 `padding: 24`（与 `AppShell` 叠加成 48）。
- 一个页面两个 `h1`，或用 `h2` 视觉当页题。
- 自写 `Breadcrumb`、自写返回按钮组。
- 页面内再包一层 `Layout.Content` 或第二次限宽。

### 8.7 页头色带（band）

- `PageHeader` 默认 `variant="band"`：浅 tint 底（`--brand-header-tint`）+ 14px 圆角（`--radius-header`）+ 1px `--brand-border-tint` 描边；标题 28px（`--fs-page-band`），说明一行（超出省略），右侧操作区与标题同行。
- 右缘渐隐斜纹丝带：`.io-header-ribbon`，宽 280，45° 斜纹取主色 10% 透明度并向右渐隐；`aria-hidden`，纯装饰不承载信息。
- 底色与渐隐两端由主色 `color-mix` 派生，换主色自动跟随；页面禁止写死色带色、自绘丝带或另加阴影。
- `variant="plain"` 只用于色带会与容器打架的场景（卡内嵌页头、抽屉内页头），需在页面注释写明理由。
- 首页 / 台账 / 表单 / 详情 / 看板 / 抽屉六类页面共用同一页头，不得自建。
- **页头不放表格的数据操作**：新建 / 导入 / 导出 / 刷新 / 批量动作一律进表格工具条（`DataTable` 的 `toolbarExtra`、`renderBatchActions`），参考 `/settings/users`。页头 `actions` 只留页面级动作（如表单的取消/提交、详情页的编辑/返回）。理由是这些动作的作用域是「这张表」，放在页头上会让用户先抬头再回表，且同一页有多张表时归属不清。

### 8.8 侧栏结构

- 底色 `--bg-sidebar`（= 画布 `#F3F5F7`），与内容区靠 1px 右边线分隔，不加常态阴影。
- 结构保持手风琴折叠：一级模块可展开/收起，模块内「有子页」的节点（如生产→压差统计）仍是可展开子菜单，**不改成常驻分组标题**；展开状态自动跟随当前路由，展开新一级模块时收起其它一级模块。
- 当前项必须有四个信号，缺一不可：`--brand-tint` 底（antd `itemSelectedBg`）+ 主色文字 + 加粗 + 左缘 3px 渐变指示条（`--brand-indicator-gradient`）。**不得只靠颜色区分**。
- 3px 指示条与加粗属 antd token 表达不了的形态，唯一入口 `src/styles/antd-overrides.css`（§12 第 9 条批准路径），不得写到页面或模块样式里。

---

## 9. 组件规范

### 9.1 唯一实现对照表

| 场景 | 唯一实现 | 导入 | 禁止 |
|---|---|---|---|
| 页面外层 | `PageContainer` | `@/components/ui` | 自写外层 div + padding/限宽 |
| 页头 | `PageHeader` | `@/components/ui` | 自写 h1/面包屑/操作区；`Card title` 当页题 |
| 表格 | `DataTable` | `@/components/ui` | 裸 antd `<Table>`、模块内表格壳；表头视觉（底色/文字色/分隔线/居中）由 `components.Table` 与 `DataTable` 统一注入，页面自写 `styles.header` 或 `.ant-table` 视为重复实现 |
| 筛选栏 | `FilterBar` | `@/components/ui` | 手写 Input+Select 组合筛选 |
| 状态徽标 | `StatusBadge` + `defineStatusMap` | `@/components/ui`、`@/lib/status` | 本地 `statusPill()`、本地色板字典 |
| 区块卡片 | `SectionCard` | `@/components/ui` | 裸 `<Card>`、模块同名 `SectionCard` |
| KPI 卡 | `StatCard` / `StatRow` | `@/components/ui` | 模块内自建 `StatCard` |
| 空状态 | `EmptyState` | `@/components/ui` | 只写 `locale.emptyText` 字符串 |
| 取数失败降级 | `DataUnavailable` | `@/components/common` | 失败时置空列表冒充空态 |
| 整页边界 | `BoundaryResult` / `PageBoundary` | `@/components/common` | 各页面自写错误页 |
| 表单/行内错误 | `ErrorAlert` | `@/components/common` | 自拼错误横幅 |
| 人名展示 | `UserLabel`（纯头像 `UserAvatar`） | `@/components/common` | 裸文本人名、自拼 `Avatar` |
| 选人 / 选部门 | `PersonSelect` / `PersonMultiSelect` / `DepartmentTreeSelect` | `@/components/common` | 全量 options 下拉、Client 直连人员接口 |
| 图表 | `EChart`（`@/components/ui/charts`） | `@/components/ui/charts` | 直接 `import ReactECharts`、`@ant-design/charts` |

### 9.1.1 卡片层级（对齐 antd Card）

antd `Card` 的源码规则（`antd/es/card/style`）：带边框（默认）时 `boxShadow: none`；`&:not(.ant-card-bordered)` 才用 `boxShadowTertiary`；`hoverable:hover` 才加 `boxShadowCard` 并 `z-index: 1`；`type="inner"` 的内层不画边框，头部用 `colorFillAlter`（`rgba(0,0,0,0.02)`）浅灰底托起内容。`bodyPadding` = `headerPadding` = `paddingLG` = **24**。

| 层级 | 实现 | 视觉手段 | 禁止 |
|---|---|---|---|
| 第一层（页面板块） | `SectionCard` | 1px 边框 + 圆角 8 + padding 24，**无常态阴影** | 边框与阴影叠用；`shadow-sm` |
| 第二层（板块内分组） | `rounded-lg bg-[var(--color-surface-soft)] p-4` | **无边框 + 浅灰底**（= `colorFillAlter` 0.02） | 再描一圈边框 |
| 列表项 / 独立文件项 | 保留 1px 边框 | 边框 | 边框 + 底色 + 阴影三者同用 |
| hover 抬升 | `hover:relative hover:z-[1] hover:shadow-panel` | `boxShadowCard` | `hover:shadow-sm`；hover 改尺寸或位移 |

**卡片只有两层**：`Card` → `Card type="inner"`。出现第三层容器（卡片里套带边框的块、块里再套带底色的块）即视为密度缺陷。

> 例外：语义提示块（`Alert`、`.sem-warning` 系列）保留边框，因为它的边框承担状态语义，不是层级分隔。

### 9.2 状态规范

- 状态字典**只有一处**定义：`defineStatusMap`，跨模块通用放 `lib/design/status.ts`（`@/lib/status` 为兼容别名），模块内放该模块的唯一位置（如 `lib/production/status-map.ts`）。
- 渲染**只有一处**：`StatusBadge`（antd Tag 形态）。
- tone 取值限定 6 个：`success | warning | error | info | neutral | brand`（见 §3.4 判定顺序）。
- 同一状态在不同页面**文案必须一致**（如"运行中"与"在用"只能留一个），差异需在字典层统一而非页面层改写。
- 禁止在页面内写 `{ label: '已完成', color: 'green' }` 这类内联映射。

### 9.3 组件实现约束

- `components/common/**` 属根 `AGENTS.md` §6 的架构保护目录，新增或修改需批准；`components/ui/**` 不属该清单，但由本规范约束（§9.1 唯一实现对照表），新增或改签名同样需要设计负责人评审。
- barrel 文件（`index.ts`）统一加 `'use client'`。
- 组件 props 用业务语义命名（`tone`、`variant`），不透传 antd 的 `style` 逃生口给业务方随意改色。
- 同名组件禁止跨模块出现（`SectionCard` ×2、`StatCard` ×3 属待清理存量）。
- 每个新增的"要求全站复用"组件必须在 `frontend/AGENTS.md` 的公共组件登记表补一行（该表维护职责不变）。

---

## 10. 图表规范

### 10.1 库

- **唯一库：echarts**（配合 `echarts-for-react`）。存量 7 个 echarts 文件保留。
- `@ant-design/charts` 仅剩 2 个文件（`components/energy/TrendChart.tsx`、`components/energy/DistributionChart.tsx`）。energy 不在首批迁移名单内，这 2 个文件的迁移批次待定（见 ADR 实施顺序），迁完后移除依赖；**禁止**新增其用法。
- 图表必须经统一封装调用（S2 建 `components/ui/charts/`），页面不直接实例化 echart。

### 10.2 色板与样式

- 系列色只取 `--chart-1..10`（§3.5），不写数组字面量。
- 坐标轴/网格/提示框走中性层；提示框不自定义品牌色。
- 图例、轴标签字号 ≥12；数值标签优先直接标数。
- 网格线弱化（`--border-subtle`），不使用虚线网格 + 虚线坐标轴叠加。

### 10.3 可访问性与交互

- 每个图表必须有标题或 `aria-label`，说明"看什么、看哪一维"。
- 系列 ≥2 时除颜色外提供第二编码（线型/标记/直接标注）。
- 必须有空态（无数据）与加载态（`Skeleton`），不得渲染空白坐标系。
- 深色模式变体在二期提供；一期图表不写 `dark:` 分支。

---

## 11. 浅色模式与主题策略

### 11.1 一期口径

- **只保证浅色，且由代码强制**：`lib/theme-tokens.ts` 的 `LIGHT_ONLY = true`，`resolveThemeMode()` 对任何输入（含用户历史 `dark`、系统 `prefers-color-scheme: dark`）都返回 `light`；首帧防闪脚本同样直接写 `light`，不会出现"先深后浅"的闪烁。
- 深色基建（`stores/theme` 三态状态机、`localStorage` 偏好、`data-theme` 脚本、`AntdCssVarBridge`、`ThemeSwitcher` 组件）**全部保留**，不删不改；二期把 `LIGHT_ONLY` 置 false 即恢复三态。
- 历史主题偏好**不删除**（仍读仍存），只是不再影响解析结果。
- 顶栏主题切换入口隐藏（`TopNav` 的 `SHOW_THEME_SWITCHER = false`），组件保留。
- 一期内**禁止**新增：`dark:` 前缀类、`html[data-theme="dark"]` 选择器、双套色值。
- 存量 `dark:` 与 `data-theme` 分支不要求清理，但随模块迁移逐步归零。
- 受影响入口已核查：登录页（`FeishuLoginPanel` + `.io-login-*`）、全局错误页（`global-error.tsx`，不依赖主题）、顶栏（`TopNav`）、侧栏（`Sidebar` 读 `resolved` 但一期恒为 light）、`Providers`（唯一主题注入点）。

### 11.2 深色二期准入条件（未满足不得开工）

1. 三层色全部走 token，代码中 hex 白名单仅剩不可主题化的品牌资产；
2. antd 语义色与自定义语义色在 `darkAlgorithm` 下有明确对应值，且正文对比 ≥4.5:1 实测通过；
3. 图表色板有深色变体，9 个图表文件复核；
4. 登录页插画、logo 深色别名（`--logo-blue-on-dark` 已有）处理方案确定；
5. `globals.css` 兼容别名收缩到 ≤30 并标注 token 对应名。

---

## 12. AI Coding 约束（强制）

以下 20 条对 AI 生成与人工提交一视同仁，code review 与 lint 均可判定。

| # | 约束 | 判定方式 |
|---|---|---|
| 1 | 颜色只能引用 token/别名，禁止新增 hex、`rgb()`、`rgba()`、`bg-[#...]` | grep hex；S3 起 CI 拦截 |
| 2 | 禁止行内 `fontSize`、`padding`、`margin`、`borderRadius` 数值 | grep；S3 起 CI 拦截 |
| 3 | 新页面必须 `PageContainer` + `PageHeader`，页面内不写外层 padding/限宽 | code review |
| 4 | 表格必须 `DataTable`，禁止新增裸 `<Table>` | grep `<Table`；S3 起拦截新增 |
| 5 | 状态必须 `StatusBadge` + `defineStatusMap`，禁止本地 `statusPill`/色板字典 | code review + grep |
| 6 | 禁止模块级 `ConfigProvider`、禁止新增 `.ant-*` 选择器、禁止新增 `!important` | grep；S3 起拦截 |
| 7 | 图表只用 echarts 封装，禁止 `@ant-design/charts` 新用法 | grep import |
| 8 | 一期不写 `dark:` 类与 `data-theme` 分支 | grep |
| 9 | 不新增 CSS Module、不新增页面级 `.css` 文件；antd 组件级覆盖统一走 `antd-theme.ts` 的 `components`，确需 CSS 时才改 `styles/antd-overrides.css` 并注明原因 | 文件清单 diff |
| 10 | 不新建与 `components/ui` 同义的组件（`Button`/`Card`/`Tag` 之类） | code review |
| 11 | 页面标题必须是真 `<h1>` 且全页唯一 | E2E heading 断言 |
| 12 | 交付前必须运行 `bash scripts/ci.sh lint` 与 `bash scripts/ci.sh typecheck`，并说明未运行项及原因 | 提交说明 |
| 13 | 表头对齐与表头视觉不得在页面内自定义（禁止 `styles={{ header }}`、`.ant-table` 覆盖）；列只写 `align`，表头由 `DataTable` 按同一 `align` 统一注入（默认左、数字右、居中列居中） | grep `styles={{`、grep `.ant-table` |
| 14 | 说明文字只能走 `SectionCard.subtitle` / `FieldHint` / `DraftBanner` / `Alert` 四通道；禁止手写灰字段落或自绘彩色提示框承担说明职能（见 §5.4.2） | code review + grep `text-[var(--color-slate)]` |
| 15 | 一个页面 `Alert` ≤1、`Tooltip` ≤3；一个 `SectionCard` 内说明文字 ≤2 处；必读规则不得只写在 Tooltip（见 §5.4.3） | code review + grep `<Alert`、`<Tooltip` |
| 16 | `placeholder` 只放格式示例（≤20 字），禁含「将 / 会 / 不可 / 需 / 请先 / 满足其一 / 二者」等规则表述（见 §5.4.4） | grep `placeholder=` 人工核对 |
| 17 | 状态标签禁用 antd 预设色（`<Tag color="gold\|blue\|success\|red\|processing">`），一律用 `StatusBadge`（见 §3.4 判例 2） | grep `Tag color=` |
| 18 | 阴影：带边框容器不加常态阴影；hover 抬升只用 `shadow-panel`；禁止 `shadow-sm/md/lg/xl`、`shadow-[...]` 非 `var()` 值、内联 `boxShadow` 字面量；选中态不得用 `box-shadow: 0 0 0 Npx` 模拟描边（见 §7） | grep `shadow-sm`、grep `boxShadow:`、grep `0 0 0` |
| 19 | 卡片最多两层：外层 `SectionCard`（边框 + padding 24，无常态阴影）→ 内层分组用「无边框 + `--color-surface-soft` 浅灰底」；禁止第三层嵌套，禁止边框 + 底色 + 阴影三者叠加（见 §9.1.1） | code review + grep 容器嵌套层数 |
| 20 | 能沿用 antd 组件默认值时不得自造：padding、圆角、阴影、控件高度优先取 antd token；偏离须在 §13 登记并写明 antd 原值与理由（见 §1 第 1 条） | code review；对照 `theme.getDesignToken()` |

补充：

- 缺原型、缺 logo 原稿、缺派生色值时，**标记待补充并停下来问**，不得自行近似取色。
- 不得以"这是历史写法"为理由复制 hex；迁移中的文件按新规则写新增行。
- 画布背景上的普通文字不得用 `--text-secondary-on-surface`（`#627486`，4.41:1 不达 AA），见 §4.3 画布规则；占位符不得用 `--text-quaternary`。
- 一期不要为"切换深色"写任何代码：`LIGHT_ONLY` 已强制浅色，新增 `dark:` 分支属无效代码。
- 修改 `frontend/DESIGN.md` 自身不受第 1–2 条限制（本文件需要写颜色字面值）。

**CI 闸门（S3 已上线）**：第 1、6 条由 `frontend/scripts/design-gate.mjs` 自动判定，随 `bash scripts/ci.sh lint` 执行（也可 `bash scripts/ci.sh design`）。存量白名单在 `frontend/design-gate/baseline.json`，按「文件 + 规则 + 规范化值 + 次数 + 指纹」登记，只减不增；新增文件、替换成新色值、同一值多写一处都会失败。机制与迁移流程见 `frontend/design-gate/README.md`。不得为通过闸门添加 ignore 注释或全局忽略规则。

---

## 13. 待补充与已知差异

| # | 项 | 现状 | 影响 | 状态 / 何时 |
|---|---|---|---|---|
| 1 | 品牌蓝三处不一致 | `globals.css` 的 `--logo-blue:#0d6ec8` / 需求文档 `#0D7DCB` / logo 原色 `#10328F` | 主色 `#0E7490` 与 logo 不同源，页头 logo 与按钮色观感不同调 | **待确认**（需官方 logo 原稿；D-03 已批准不阻塞） |
| 2 | 品牌红两处不一致 | 代码 `#d92d3a` / 需求文档 `#D10023` | 登录页与错误提示红色不同源 | **待确认**（同上） |
| 3 | 主色派生十个角色 | 已按 OKLCH 生成并注入（§3.3 全表有值） | — | **已解决（S2）** |
| 4 | 页题字号 | 本规范 24px（= 现存 `PageHeader`）/ 需求文档 28px | 迁移后与设计稿差 4px | **待设计签收**（D-04 沿用存量值；S4 样板前确认） |
| 5 | 圆角三档 | 本规范 4/6/8（= antd 默认 + 现存别名）/ 需求文档 14/8/6 | 面板观感更"硬" | **待设计签收**（D-05 沿用存量值） |
| 6 | 控件高度 | 沿用 antd 默认 32 / 需求文档 40 / 设备模块曾用 44 | 表格密度与设计稿不同 | **待设计签收**（D-06 沿用 antd 默认；设备模块 44 已随收口失效） |
| 7 | 图表 10 槽色值 | 已定稿并注入（§3.5 全表有值） | — | **已解决（S2）** |
| 8 | 飞书需求文档签收 | 文档自述"未完成（进行中）" | 差异项 4/5/6 无法关闭 | **待确认**（需签收人与时点） |
| 9 | 设备模块 4 处 `ConfigProvider` | 已全部移除（改 Fragment，行为不变） | — | **已解决（S2）** |
| 10 | `lib/antd-theme.ts` | 已删除，无引用残留 | — | **已解决（S2）** |
| 11 | `themeColor` / `THEME_COLOR_LIGHT` | 已改 `#0E7490`；`global-error` 按钮同步 | — | **已解决（S2）** |
| 12 | 兼容别名 100+ 条 | 仍双轨；新增 `--space-*`/`--chart-*`/`--text-secondary-on-surface`；S3 已把 `globals.css` 锁进白名单（只减不增） | 别名与 token 两种写法都可表达同一语义 | **待办（S6）**，目标 ≤30 |
| 13 | 次级文字色 | `#627486` 于画布 4.41 不达 AA，已新增 `--text-secondary` = `#5A6F77`（4.83）并在 §4.3 立禁用规则 | 老页面若在画布上直排 `#627486` 仍不合格 | **已解决（Token 层）**；存量直排归 S6 白名单 |
| 14 | 业务页面硬编码旧色 | `#1677ff`/`#5645d4` 仍在 safety/research/hr 等模块 | 与新主色并存 | **待办（S6）**，S3 闸门拦截增量；旧值→新值对照见 `src/lib/design/colors.ts` 的 `LEGACY_COLOR_MAP` 与验证报告 §6 |
| 15 | `/production/settings` 不在 S4 范围 | 该页使用 12 模块共用的 `ModuleSettingsPage`，不属 production 自研页面 | S4 的 production 口径为 19 页（不含 settings），否则页数永远差 1 | **已登记（S4 · B7）**，全站 ModuleSettingsPage 统一治理单列后续任务 |
| 16 | 可编辑网格是否迁 `DataTable` | S4 已把压差手动录入（6 时段列）与 OCR 核对（5 列）迁入 `DataTable`（`sortMode="server"` + `columnFilterMode="manual"` + `showTools={false}`） | 后续若出现保留裸 `<Table>` 的例外，必须在此登记，否则 §9.1「裸 Table = 0」不成立 | **已解决（S4 · D6）** |
| 17 | 卡片头形态 | 项目 `SectionCard` 用「左侧 3px 色条 + 图标块 + 副标题 + 待办徽标」，antd `Card` head 只有标题与 extra，无图标位 | 属项目扩展，非 antd 原生形态；不影响其他规范 | **已登记为项目扩展**（2026-12-12） |
| 18 | 区块内边距 | 曾按实现写成 16 / 12，与 antd `bodyPadding` = `paddingLG` = 24 不符 | 页面观感偏挤，且与 antd 基准不一致 | **已解决**（2026-12-12 回归 24，见 §6.1、§9.1.1） |
| 19 | 登录页插画无法响应「减少动态效果」 | SVG 以 `<img>`（`next/image`）加载时，Chromium 不向 SVG 文档传递 `prefers-reduced-motion`，内部媒体查询形同失效 | 该问题已随配图替换消失 | **已解决**：左栏改用静态园区配图 `login-facade-official-logo.png`，登录页不再有动效（2026-12-12） |
| 20 | 生产计划日期排表矩阵不使用 DataTable | 生产计划详情逐日排表包含固定列、逐日网格、整行车间分组、拖动/Ctrl 框选、单元格行内编辑、事件占产条纹、行合计/产量实时草稿计算等特性，antd Table/DataTable 无法无损表达 | `PlanMatrixTable` 保留自定义 `<table>` 宽表；工具条、行操作、输入与弹窗仍使用 antd 组件 | **已登记为可编辑排表矩阵例外**（2026-12-16） |

> 差异项 4/5/6 属"设计稿与存量实现不一致"，本规范取**存量实现值**（D-04/D-05/D-06 已批准沿用）；如设计方坚持需求文档值，按 ADR 追加决策后统一改，不在迁移中逐页自行取舍。
> Logo 相关（1/2）保持**待确认**，不得猜测官方色值；代码里 `--logo-*` 为既有资产，未做改动。

---

## 附录 A：与历史材料的关系

- 本文件在 2026-12-11 之前的内容是 **Notion 官网营销页设计令牌分析**（821 行，`version: alpha`），全文归档在 `docs/reference/notion-tokens.md`。
- 那份材料里的 `#5645d4`（品牌紫）、暖灰系（`#f0eeec`/`#e5e3df`/`#a4a097`）、hero 80px、section 48/64/96/120、定价表组件，**全部不适用于后台**。代码里 225 处 `#5645d4` 与 189 处 `#a4a097` 是它的残留，属迁移清理对象。
- 2026-12-09 曾有一轮"全站设计规范统一"改造（8 档字号、`docs/design-system/`、`check-design-tokens.mjs`），其中字号档位与 `.io-text-*` 类名部分留存于 `globals.css`，但 `docs/design-system/` 目录与门禁脚本已不在仓库中。本规范不复用那份文档结构，只复用仍然有效的代码资产（`.io-text-*`、`--fs-*`、`--radius-*`、`--shadow-*`）。