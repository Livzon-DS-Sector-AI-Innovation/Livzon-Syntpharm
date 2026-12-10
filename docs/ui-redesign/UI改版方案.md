# 智合平台（Livzon-Syntpharm ERP）全站 UI 改版方案

> **文档定位**：本方案为面向 **CodeBuddy AI** 与前端研发团队的可执行全站视觉重设计规范。结合飞书《需求文档-UI重设计-工厂管理平台视觉方向》与现网前端代码（Next.js 16 + React 19 + Ant Design 6 + Tailwind CSS v4，全站 232 个页面）编制。
> **交互原型**：配套单文件高保真原型见 [prototype.html](./prototype.html)（支持双击直接打开，键盘 `← / →` 一键切换 A1–A13 强调色，底部导航切换「组件规范总览 + 6 大核心页面」）。

---

## 0. AI（CodeBuddy）执行总纲与工程红线

> **CodeBuddy 在动手改代码前必须逐条核对以下约束：**

1. **纯视觉重设计，零业务逻辑变更**：
   - 严禁修改任何页面的业务流程、表单字段语义、校验逻辑、API 接口契约、Server Actions 或服务端权限鉴权。
   - **菜单与页面可见性**：模块与页面不得因权限隐藏（沿用现有 `MenuLockLabel` 与服务端鉴权机制）。
2. **禁止新建平行样式体系**：
   - 必须基于现有 `antd` v6 `ConfigProvider`（`frontend/src/lib/antd-theme.ts`）与 CSS 变量（`frontend/src/app/globals.css`）集中收口。
   - **禁止**在业务组件内硬编码任何主色、渐变色或圆角阴影值（全部引用 `var(--...)` 或 Antd Design Token）。
3. **受保护文件审批红线（依据 `AGENTS.md`「禁止修改的文件」）**：
   - 以下目录/文件属于架构受保护文件，**修改前必须先提交审批并在 PR 说明原因**：
     - `frontend/src/components/common/` 下全部文件（含 `UserAvatar.tsx`、`PersonSelect.tsx`、`DepartmentTreeSelect.tsx`、`BoundaryResult.tsx` 等）
     - `frontend/src/proxy.ts`、`frontend/src/hooks/usePermission.ts`（本次 UI 改版无需修改）
4. **品牌素材红线**：
   - 官方 Logo（仅 LZ 标 + 丽珠医药 LIVZON 字标，不含公司名）与登录页园区插画（`login-facade-official-logo.png`）**必须使用官方原件**，放置于 `frontend/public/brand/`：
     - `frontend/public/brand/livzon-logo.png`（或 `.svg`）
     - `frontend/public/brand/login-facade-official-logo.png`
   - 禁止自行重绘、改色、变形或在 Logo 原图内拼接文字；原件未就位前使用占位组件并保留明确 `TODO` 标记。
5. **交付前必跑校验（依据 `AGENTS.md`「完成标准」）**：
   ```bash
   cd frontend && bash scripts/ci.sh lint && bash scripts/ci.sh typecheck
   ```
   - 重大外壳/页型变更需在桌面（1440px / 1280px）与窄屏（390px）实测对比度、键盘焦点、Loading/空态/错误态。

---

## 1. 现状诊断与改版目标

![改版前后核心差异对比](./assets/before-after-compare.svg)

### 1.1 现网代码审计结果

| 维度 | 现网现状（已核实） | 改版目标 |
|---|---|---|
| **技术栈与规模** | Next.js 16 + Ant Design 6 + Tailwind CSS v4，共 **232 个页面**，覆盖 14+ 业务与系统模块 | 保持现有技术栈与路由不变，通过 Token + 外壳 + 共享组件实现全站风格收敛 |
| **品牌与主色** | 沿用旧版 Notion 紫 `#5645d4` + 暖灰底 `#f6f5f4`，与丽珠品牌形象割裂 | 切换为**冷中性灰白工作面 + 丽珠强调色**（默认 A1 丽珠蓝 `#0D7DCB`，支持 A1–A13 一键切换） |
| **样式碎片化** | 全站散落 **186 处**旧紫系硬编码色（`safety` 61 处、`equipment` 31 处、`energy` 26 处、`app/(dashboard)` 26 处等）；设备模块另有独立 `frontend/src/styles/industrial-theme.css` | **清零 186 处硬编码色**，**废除 `industrial-theme.css` 独立配色**（仅保留其一屏内滚 `flex` 布局工具类并收口到全局台账规范） |
| **外壳与导航** | 顶栏为简陋「API/原料药」块 + 横向平铺 `TopNavModuleTabs`（14 模块易溢出） | 升级为**官方 Logo + 公司全称 + 可搜索 14 模块网格切换器**；侧栏 `#F3F5F7` + 3px 渐变指示条 |
| **页面与控件密度** | 输入框 44px 偏高，台账表格 13px/36px 偏挤，页头无统一规范 | 统一控件高 **40px**（紧凑 32 / 大 48）、圆角 **8px**；台账行高 **44–48px** / 正文 **14px**；全站统一**浅 tint 色带页头** |

### 1.2 令牌联动架构（Mermaid）

```mermaid
flowchart LR
    A["accent-palettes.ts<br/>(A1–A13 强调色定义)"] --> B["globals.css :root<br/>(CSS 自定义属性令牌)"]
    A --> C["antd-theme.ts<br/>(Ant Design 6 ThemeConfig)"]
    B --> D["外壳组件<br/>TopNav / Sidebar / RibbonHeader"]
    B --> E["Tailwind v4 @theme inline<br/>业务页面样式"]
    C --> F["Ant Design 基础组件<br/>Button / Table / Form / Modal"]
    B --> G["共享业务组件<br/>UserLabel / PersonSelect / DeptTree"]
    C --> G
    B --> H["特殊业务组件<br/>AI助手 / ReactFlow / Tiptap / ECharts"]
```

---

## 2. 视觉语言与设计令牌（Design Tokens）

![全站色彩系统与渐变边界](./assets/color-system.svg)

### 2.1 固定冷中性色（全站不变）

| CSS 变量 | Hex | Antd Token 映射 | 用途 |
|---|---|---|---|
| `--color-text-primary` | `#223447` | `colorText` | 主文字、页题、表体正文、输入值 |
| `--color-text-secondary` | `#627486` | `colorTextSecondary` | 次要文字、说明副标、表头文字、辅助标签 |
| `--color-text-tertiary` | `#7E90A2` | `colorTextTertiary` | 占位符（placeholder）、时间戳、弱化图标 |
| `--color-text-disabled` | `#99A8B7` | `colorTextDisabled` | 禁用态文字 |
| `--color-bg-surface` | `#FFFFFF` | `colorBgContainer` / `colorBgElevated` | 顶栏、白色工作面、卡片、弹窗、抽屉 |
| `--color-bg-canvas` | `#F7F9FB` | `colorBgLayout` | 主内容区冷中性画布底色 |
| `--color-bg-sidebar` | `#F3F5F7` | — | 左侧导航栏固定背景色 |
| `--color-bg-subtle` | `#EEF2F6` | `colorFillTertiary` | 表格 hover、表头浅底、弱化胶囊底 |
| `--color-border` | `#DFE7EB` | `colorBorderSecondary` | 面板/卡片边框、顶栏/侧栏分隔线、表格边框 |
| `--color-control-border` | `#B0BFC8` | `colorBorder` | 控件描边基准（若作为唯一状态指示对比不足 ≥3:1，加强至 `#8FA3B0`） |

### 2.2 固定语义色（不随强调色变化 · WCAG 2.2 AA）

| 语义角色 | 文字/图标色 | 浅底色（Tint） | Antd Token | 典型业务映射（按业务含义映射） |
|---|---|---|---|---|
| **成功 Success** | `#18764B` | `#E8F5ED` | `colorSuccess` / `colorSuccessBg` | 运行中、已通过、合格、已放行、已完成 |
| **警告 Warning** | `#935609` | `#FFF1DD` | `colorWarning` / `colorWarningBg` | 待审批、即将到期、超期预警、库存偏低 |
| **错误 Error** | `#B42318` | `#FDE8E8` | `colorError` / `colorErrorBg` | 故障停机、已驳回、不合格、危险操作 |
| **信息 Info** | `#245FC9` | `#E7EFFF` | `colorInfo` / `colorInfoBg` | 进行中、计划维护、校准中、系统通知 |
| **停用 Neutral** | `#526477` | `#EDF0F3` | — | 已停用、已报废归档、草稿、未启用 |

> **语义映射铁律**：并非所有「维修态」都是警告——计划内保养属于 **Info（信息蓝）**，非计划故障停机属于 **Error（错误红）**。所有状态必须「**文字 + 颜色**」，重要状态补充圆点或图标，严禁仅靠颜色区分。

### 2.3 强调色家族（默认 A1 丽珠蓝 · A1–A13 完整候选表）

主强调色由单一配置键驱动全站联动（`primary` / `hover` / `pressed` / `dark` / `tint` / `header-tint` / `grad-start` / `glow` / `focus-ring`）。

**默认展示色（A1 丽珠蓝）完整派生变量**：
```css
:root {
  --accent-primary: #0D7DCB;
  --accent-hover: #0B6BB0;
  --accent-pressed: #095892;
  --accent-dark: #0A4C7C;
  --accent-tint: #E6F3FC;
  --accent-header-tint: #E4F2FC;
  --accent-header-end: #F2F8FD;
  --accent-grad-start: #2296E6;
  --accent-glow: rgba(13, 125, 203, 0.24);
  --accent-focus-ring: rgba(13, 125, 203, 0.28);
  /* 仅登录页允许的朱砂细线 */
  --login-vermilion: #E14D2A;
}
```

**A1–A13 候选色板速查表（均已在 [prototype.html](./prototype.html) 中内置实时切换）**：

| 编号 | 名称 | Primary | Hover | Pressed | Dark | Tint | Grad Start | 备注 |
|---|---|---|---|---|---|---|---|---|
| **A1** | **丽珠蓝（默认）** | `#0D7DCB` | `#0B6BB0` | `#095892` | `#0A4C7C` | `#E6F3FC` | `#2296E6` | 官网亮蓝，推荐基线 |
| A2 | 青绿 | `#087E88` | `#076C75` | `#065B63` | `#155C63` | `#E1F3F3` | `#189AA5` | 清爽医疗工业感 |
| A3 | 深蓝 | `#10328F` | `#0D2978` | `#0A2161` | `#0A205C` | `#E5EBFA` | `#274EB8` | 丽珠 Logo 原色 |
| A4 | 翡翠绿 | `#0E8A5F` | `#0B7550` | `#096142` | `#0A5238` | `#E2F5EE` | `#1CA877` | 需注意与成功绿区分 |
| A5 | 靛蓝 | `#4F46E5` | `#4338CA` | `#3730A3` | `#312E81` | `#ECEBFF` | `#6D65F0` | 现代 SaaS 感 |
| A6 | 青蓝 | `#0E7490` | `#0B627A` | `#095166` | `#0D4859` | `#E2F3F7` | `#1B92B2` | 蓝青折中 |
| A7 | 石墨蓝灰 | `#3D5A80` | `#324B6B` | `#283D58` | `#24364E` | `#E9EFF5` | `#52739E` | 沉稳克制 |
| A8 | 紫罗兰 | `#7C3AED` | `#6D28D9` | `#5B21B6` | `#4C1D95` | `#F1EAFF` | `#935BF2` | 接近旧紫系，慎选 |
| A9 | 绛紫 | `#9D2C7F` | `#87246C` | `#701D5A` | `#5E184B` | `#F8E8F4` | `#B84299` | 偏柔和 |
| A10 | 酒红 | `#9F1239` | `#881031` | `#700D28` | `#5E0B22` | `#FCE8EE` | `#BF264F` | ⚠ 接近错误红族 |
| A11 | 琥珀铜 | `#B45309` | `#9A4607` | `#803A06` | `#6B3005` | `#FDF0E2` | `#D16B1B` | ⚠ 接近警告橙族 |
| A12 | 青铜棕 | `#8A5A2B` | `#754C24` | `#613F1D` | `#523519` | `#F5EDE4` | `#A6723E` | 偏厚重 |
| A13 | 玫红 | `#BE185D` | `#A3144F` | `#871042` | `#700D36` | `#FDE8F1` | `#D92E74` | ⚠ 接近错误红族 |

### 2.4 渐变白名单（全站严格限定 6 处）

1. **主按钮（Primary Button）**：`linear-gradient(135deg, var(--accent-grad-start), var(--accent-primary))` + 柔光晕 `0 4px 12px var(--accent-glow)`。
2. **登录页 CTA 按钮**：同主按钮，高度 48px。
3. **模块名文字**：顶栏/侧栏模块标题支持 `background-clip: text` 渐变强调。
4. **侧栏当前项指示条**：左侧 `3px` 宽垂直圆角指示条（`linear-gradient(180deg, var(--accent-grad-start), var(--accent-primary))`）。
5. **看板柱图**：ECharts 主系列柱体支持垂直浅→深渐变。
6. **统一色带页头丝带**：页头背景 `linear-gradient(90deg, var(--accent-header-tint), var(--accent-header-end))` + 右缘渐隐结构化斜纹。

> **禁区**：表格行、表单字段、状态标签、正文文字、普通卡片背景**一律平色**；工作页面禁用流动曲线、装饰照片与写实工业插画。

### 2.5 排版、间距、圆角与阴影

| 类别 | 规范值 | CSS 变量 / Token |
|---|---|---|
| **字体栈** | `'Inter', 'PingFang SC', 'Microsoft YaHei', 'Noto Sans CJK SC', system-ui, sans-serif` | `--font-sans` |
| **等宽数字** | 编号/位号/日期/金额/KPI 必须启用 `font-variant-numeric: tabular-nums;`（右对齐） | `.tabular-nums` |
| **字号层级** | 页题 `28px/600` · 节题 `16px/600` · 正文与导航 `14px/400–500` · 按钮 `14px/500` · 辅助 `12px/400`；行高 `1.5–1.6` | `fontSize*` |
| **间距阶** | `4 / 8 / 12 / 16 / 20 / 24 / 28 / 32px`；页边距 `28px`（移动端 `16px`）、节距 `24px`、面板内边距 `24px` | `padding*` / `margin*` |
| **圆角阶** | 面板/卡片/色带页头 `14px` · 按钮/输入框/选择器/分页 `8px` · 小标签/徽标/复选框 `6px` · 胶囊 `9999px` | `--radius-*` |
| **控件高度** | 默认 `40px` · 紧凑（表格工具条/行内操作）`32px` · 大号（登录 CTA）`48px` | `controlHeight*` |
| **外壳尺寸** | 顶栏高 `64px` · 侧栏宽 `236px`（收起 `64px`） | `--topbar-h` / `--sidebar-w` |
| **深度与阴影** | 面板默认 `border: 1px solid #DFE7EB` + 柔阴影 `0 3px 14px rgba(25, 61, 83, 0.065)`；分隔优先用细边框，禁止卡片层层嵌套 | `--shadow-panel` |

---

## 3. 外壳架构与六大核心页型骨架

![全站外壳几何规格与六大核心页型骨架](./assets/layout-architecture.svg)

### 3.1 顶栏（`frontend/src/components/layout/TopNav.tsx`）

- **高度与背景**：`64px`，纯白 `#FFFFFF`，底边框 `1px solid #DFE7EB`。
- **左区（品牌识别）**：
  - 官方 Logo 原件（仅 LZ 标 + 丽珠医药 LIVZON 字标，高 `28–32px`，点击回 `/home`）。
  - 竖向分隔线 `1px × 20px (#DFE7EB)` + 单行公司全称：`珠海保税区丽珠合成制药有限公司`（`13px`，`#627486`，不加平台大标题）。
- **中左区（模块切换器 — 替换现有 `TopNavModuleTabs`）**：
  - 触发按钮：`当前模块名 ▾`（`height: 36px`，圆角 `8px`，浅 tint 底或白底描边，模块名可用渐变强调）。
  - 展开面板（Popover / Modal 网格）：顶部内置实时搜索框，下方 **3–4 列模块网格**，完整列出 14+ 模块全名 + 线性图标 + 当前模块高亮；无权限模块保留展示并附锁标（沿用 `MenuLockLabel`）。
- **右区（工具与个人）**：
  - 全局搜索框（`TopNavSearch`，圆角 `8px`，`#F3F5F7` 浅灰底，focus 变白 + 焦点环）
  - 侧栏折叠按钮 + 个人工作台入口（`/home`）+ 通知铃铛（`TopNavNotifications`）
  - 用户信息（`UserAvatar` + 姓名，**全屏仅右上角一处，不得在侧栏重复展示**）。

### 3.2 侧栏（`frontend/src/components/layout/Sidebar.tsx`）

- **宽度与底色**：展开 `236px`，收起 `64px`，背景固定 `#F3F5F7`，右边框 `1px solid #DFE7EB`。
- **结构**：顶部显示当前模块标题（`15px/700`，允许模块名渐变文字）；下方按业务分类分组（组标题 `12px/600`，`#627486`，上距 `16px`）。
- **菜单项状态**：
  - 默认：高 `38px`，圆角 `8px`，左右外边距 `10px`，文字 `14px/500 #223447`，线性图标 `16px`。
  - Hover：背景 `rgba(34, 52, 71, 0.05)`。
  - **选中（Active）**：背景 `var(--accent-tint)` + 文字加粗 `600` `var(--accent-primary)` + 左侧 `3px` 宽渐变指示条（不单靠颜色）。

### 3.3 统一色带页头（新增共享组件 `PageRibbonHeader`）

- **适用范围**：首页、台账、表单、详情、看板、特殊模块六类页面**全站统一**。
- **视觉规格**：
  - 容器：`border-radius: 14px`，`padding: 20px 24px`，背景 `linear-gradient(90deg, var(--accent-header-tint), var(--accent-header-end))`，边框 `1px solid rgba(accent, 0.14)`，右侧叠加 2–3 条低透明度（`0.04–0.07`）渐隐斜纹丝带。
  - 左侧：可选面包屑（详情/子表单页）+ `28px/600 #223447` 页题 + 一行简明说明（`14px #627486`）。
  - 右侧：主操作按钮组（最多 1 个 Primary 按钮 + 若干 Secondary 按钮，间距 `10px`）。

### 3.4 六大核心页型骨架规范

| 页型 | 标准区域自上而下结构 | 关键规则 |
|---|---|---|
| **1. 登录页** (`/login`) | 左右分栏（桌面 56% : 44%）。左：园区插画 `login-facade-official-logo.png` + 柔和白遮罩 + 顶部单行公司名（`24px`）+ 底部 Slogan「创新制药 · 服务生命 / 让好药更可及 · 让健康更美好」+ **朱砂细线 `#E14D2A`**。右：白卡「企业身份认证」胶囊 +「欢迎回来」+ 飞书企业账号行 + 48px 渐变主按钮 + 三步流程指示（飞书授权→验证身份→进入平台）。 | 朱砂线仅登录页使用；飞书容器内仍保留自动免登逻辑不变。 |
| **2. 首页工作台** (`/home`) | 色带问候页头（含日期/部门/岗位）→ 快捷模块入口网格（白卡，点击直达）→ 双栏区（左：我的待办清单 + 优先级/截止时间；右：系统公告与最近动态）。 | 每个区域顶部必须有 `16px/600` 节题，区域间 `24px` 节距。 |
| **3. 台账列表页**（高频） | 色带页头 → 可选 4 列 KPI 统计卡（平色白卡）→ 单一白卡承载「上方筛选工具条 + 内滚数据表（行高 44–48px / 正文 14px）+ 底部固定分页」。 | 筛选一律在表格上方工具条；数字列 `tabular-nums`；简单新增/编辑走抽屉，复杂走整页。 |
| **4. 表单页 / 抽屉** | 色带页头（含面包屑）→ 白卡分组（每组有节题与 `24px` 节距）→ 两列网格（`gap: 20px 24px`）→ 底部吸底/卡片底统一动作栏（取消 + 保存草稿 + 提交）。 | 标签在上；必填星号、单位、格式示例明示；校验贴近字段且保留已输入内容。 |
| **5. 详情页** | 色带页头（含面包屑 + 状态标签 + 审批/编辑按钮）→ 基础信息栅格白卡（`Descriptions` 3 列）→ 关联记录表格白卡 → 动态/审批时间线白卡（每条左侧带 `UserAvatar`）。 | 区域分隔清晰，禁止卡片套卡片。 |
| **6. 数据看板页** | 色带页头（含时间范围/车间筛选）→ 顶部 KPI 指标卡（大号 `tabular-nums` 数值 + 同比趋势标签）→ 2 列图表白卡（渐变柱图 / 折线图 / 环形图）。 | 标题/单位/刻度/图例齐全；禁 3D 装饰与误导刻度；重要图表附表格切换或数据摘要。 |

---

## 4. 全站共享组件统一规范（详尽清单）

![核心共享组件统一规格解剖](./assets/component-anatomy.svg)

> **供 CodeBuddy 直接对照实现**：以下 18 类组件覆盖全站所有通用交互与特殊业务场景。

### 4.1 按钮（`Button`）
- **四型分级**：
  1. `Primary`：渐变填充（`--accent-grad-start → --accent-primary`）+ 白字白图标 + 柔光晕；**每屏/每弹窗限 1 个主 CTA**。
  2. `Secondary`：白底 `#FFFFFF` + `1px solid #B0BFC8` 描边 + `#223447` 深字；无阴影。
  3. `Tertiary / Ghost`：透明底 + `var(--accent-primary)` 或 `#223447` 文字，hover 出现 `rgba(34,52,71,0.05)` 浅底。
  4. `Destructive`：高风险（删除/报废/驳回）用 `#B42318` 实心红底白字；中风险用白底红边红字（`#B42318`）。
- **尺寸与全态**：圆角 `8px`；高 `40px`（默认）/ `32px`（紧凑：表格行操作与筛选条）/ `48px`（登录 CTA）；全状态含 Default / Hover / Pressed / Focus-visible（`0 0 0 3px var(--accent-focus-ring)`）/ Disabled（`#EDF0F3` 底 + `#99A8B7` 字）/ Loading（禁用重复点击）。

### 4.2 输入框与文本域（`Input` / `InputNumber` / `TextArea` / `Search`）
- **规格**：圆角 `8px`，默认高 `40px`（紧凑 `32px`），白底 `#FFFFFF`，描边 `1px solid #B0BFC8`，正文 `14px #223447`，placeholder `#7E90A2`。
- **交互态**：Hover 边框 `#8FA3B0`；Focus 边框 `var(--accent-primary)` + 焦点环；Invalid 边框 `#B42318` + 浅红焦点环 + 字段下方 `#B42318` 提示文案；Readonly 背景 `#F7F9FB`；Disabled 背景 `#EDF0F3`。
- **单位与数值**：带单位输入使用 `addonAfter` 或 `suffix`（`#627486`），数值类强制 `tabular-nums`。

### 4.3 下拉选择、多选与级联（`Select` / `Cascader` / `TreeSelect`）
- **触发框**：与 `Input` 严格同高（`40px` / 紧凑 `32px`）、同圆角（`8px`）、同描边。
- **弹层面板**：白底 `#FFFFFF`，圆角 `10px`，边框 `1px solid #DFE7EB`，阴影 `0 8px 24px rgba(25, 61, 83, 0.10)`，选项高 `36px`，圆角 `6px`，hover `#F3F5F7`，选中态 `var(--accent-tint)` 底 + `var(--accent-primary)` 加粗字 + 右侧勾选图标。
- **多选 Tag**：圆角 `6px`，背景 `#EEF2F6`，文字 `#223447`，关闭按钮可点击热区 ≥ 20px。

### 4.4 统一人员选择器（`frontend/src/components/common/PersonSelect.tsx` & `RemoteUserSelect.tsx`）
- **保持数据源与行为不变**（`GET /api/v1/identity/users/lookup`，300ms 防抖、滚动续载）。
- **视觉统一规范**：
  - 触发框内已选值：`18px` 圆形 `UserAvatar` + 姓名（单行截断），高度与其他 `Select` 完全对齐（`40px` / `32px`）。
  - 下拉选项行：复用 `UserLabel`（左侧 `26px` 头像 + 右侧主行姓名 `14px/500 #223447` + 次行「部门 · 职务」`12px #627486`），行内边距 `8px 10px`。
  - 底部加载更多/总数提示：`12px #627486`，上方 `1px solid #DFE7EB` 分隔线。

### 4.5 统一部门树选择器（`frontend/src/components/common/DepartmentTreeSelect.tsx`）
- **保持核心交互不变**（顶部搜索框 + 下方始终展开的组织树、行内仅显示部门名靠缩进表达层级）。
- **视觉统一规范**：
  - 触发框与标准 `Select` 完全一致（高 `40px` / 紧凑 `32px`，圆角 `8px`）。
  - 弹层顶部搜索框高 `34px`，圆角 `8px`；下方树节点行高 `34px`，选中节点使用 `var(--accent-tint)` 底 + `var(--accent-primary)` 600 字重，彻底替换旧紫 `#5645d4`。

### 4.6 人员头像与姓名展示（`frontend/src/components/common/UserAvatar.tsx`）
- **全站铁律**：任何页面（表格列、详情字段、审批时间线、卡片负责人、下拉选项、评论）出现人名时，**一律使用 `UserLabel`，在人名左侧显示头像**。
- **姓名兜底 6 色板升级**（替换旧版含 Notion 紫的 `AVATAR_COLORS`，保持确定性 hash 纯函数）：
  ```ts
  const AVATAR_COLORS = ['#0D7DCB', '#087E88', '#18764B', '#3D5A80', '#935609', '#6D4C9F']
  ```
- **字号与间距**：表格行内头像 `24px` + `gap: 8px` + `14px #223447`；下拉/详情列表头像 `26–28px` + 主行 `14px` + 次行 `12px #627486`。

### 4.7 日期与时间选择器（`DatePicker` / `RangePicker` / `TimePicker`）
- 触发框与 `Input` 一致（`40px` / `8px`），输入与日历数字开启 `tabular-nums`；选中日期实心 `var(--accent-primary)` 白字，区间背景 `var(--accent-tint)`；预设快捷范围按钮使用浅灰圆角胶囊。

### 4.8 单选、多选、开关与分段器（`Radio` / `Checkbox` / `Switch` / `Segmented`）
- `Checkbox` 圆角 `4px`，描边 `#B0BFC8`，选中态实心 `var(--accent-primary)`；`Radio` 选中态同主色。
- `Switch` 开启态 `var(--accent-primary)`，关闭态 `#B0BFC8`。
- `Segmented` 容器底 `#EEF2F6`（圆角 `8px`，内边距 `3px`），选中滑块纯白 `#FFFFFF` + 轻阴影 + `#223447` 600 字重。

### 4.9 文件上传与附件列表（`Upload`）
- 拖拽上传区：虚线边框 `1px dashed #B0BFC8`，背景 `#F7F9FB`，圆角 `12px`，hover 边框变 `var(--accent-primary)` + 背景 `var(--accent-tint)`。
- 附件列表项：白底 + `1px solid #DFE7EB` + 圆角 `8px`，左侧文件类型图标 + 文件名/大小（`tabular-nums`）+ 右侧预览/下载/删除线性图标按钮。

### 4.10 表单容器与校验（`Form`）
- **布局**：一律采用 **标签在上（`layout="vertical"`）**；整页表单用白卡按业务语义分组，组内两列栅格（宽字段如备注/附件占满两列）；抽屉表单单列或双列视宽度（≥720px 双列，<720px 单列）。
- **必填与提示**：必填红星 `#B42318` 明示；格式/单位说明置于 `extra` 或 `tooltip`（`12px #627486`）；校验错误紧贴控件下方显示图标 + 清晰中文原因，不依赖顶部瞬态 toast。

### 4.11 台账表格与分页（`Table` / `Pagination`）
- **密度标准（核心验收项）**：
  - 常规台账：**行高 `44–48px`**（`cellPaddingBlock: 11`），**正文 `14px #223447`**，表头高 `44px`、`13px/600 #627486`、底色 `#F7F9FB`、底边框 `1px solid #DFE7EB`。
  - 紧凑子表（`size="small"`，仅用于详情内嵌/弹窗子表）：行高 `38px`，正文 `13px`。
- **列与交互**：
  - 编号、位号、日期、数量、金额列统一 `tabular-nums`（数值列右对齐）。
  - 行 Hover 底色 `#F7F9FB`；选中行底色 `var(--accent-tint)`；当前排序列表头 `var(--accent-tint)` + 列身极浅淡底。
  - 保留既有排序、多选、筛选、固定列与行操作，不任意截断有意义列，窄屏允许横向滚动并保留固定阴影。
- **筛选工具条**：置于表格正上方白卡顶部（`padding: 16px 20px`，底分隔线 `1px solid #DFE7EB`），左侧筛选控件（`32px` 紧凑高），右侧「重置 / 导出 / 列设置」次按钮。
- **固定分页**：置于表格底部（`padding: 14px 20px`，上分隔线 `1px solid #DFE7EB`），当前页码圆角 `8px`、`var(--accent-primary)` 填充白字。
- **四态齐全**：Loading（骨架屏或 Spin）、**尚未创建**（引导主按钮）、**筛选无结果**（提供「清空筛选」按钮）、**无权限 / 加载失败**（复用 `BoundaryResult` / `DataUnavailable`）。

### 4.12 状态标签与徽标（`Tag` / `Badge`）
- **样式**：圆角 `6px`，高 `24px`，内边距 `0 8px`，字号 `12px/600`，**浅底深字（严禁高饱和纯色块贴在表格里）**，左侧内置 `6px` 状态圆点或 `12px` 语义图标。
- **色值**：严格取自 2.2 节 5 套固定语义色，不随强调色变化。

### 4.13 卡片、描述列表与统计卡（`Card` / `Descriptions` / `Statistic`）
- **白卡基线**：`background: #FFFFFF`，`border: 1px solid #DFE7EB`，`border-radius: 14px`，`box-shadow: var(--shadow-panel)`，`padding: 24px`；卡片头部节题 `16px/600 #223447`。
- **禁止层层套卡**：卡内分区用 `1px solid #EDF1F4` 细线或 `#F7F9FB` 浅底区块区分，不再嵌套带阴影子卡。
- **KPI 统计卡**：顶部标签 `13px #627486`，主数值 `28px/700 #223447 tabular-nums`，底部可选同比/状态胶囊。

### 4.14 标签页与面包屑（`Tabs` / `Breadcrumb`）
- **Tabs**：默认字号 `14px/500 #627486`，激活态 `var(--accent-primary)` 600 字重 + `2px` 同色指示条（替换旧版黑色指示条）；卡片式 Tabs 保持 `#F3F5F7` 未选底与 `#FFFFFF` 选中底。
- **Breadcrumb**：字号 `13px`，历史层级 `#627486`（hover 变 `var(--accent-primary)`），当前页 `#223447` 500 字重，分隔符 `/`。

### 4.15 弹窗、抽屉、二次确认与语义通知（`Modal` / `Drawer` / `Popconfirm` / `Alert` / `Message` / `Notification`）
- **Modal / Drawer**：圆角 `14px`（Drawer 左侧边缘），标题 `18px/600 #223447`，头部底线与底部动作栏顶线 `1px solid #DFE7EB`；简单新建/查看优先用右侧 `Drawer`（宽 `560–720px`），强打断确认用 `Modal`。
- **重大不可逆二次确认**：文案必须三要素齐全——**动作 + 对象 + 影响**（例：「确认报废设备 `EQ-2026-001（反应釜 R-101）`？报废后将停止所有维保计划且不可恢复。」），确认按钮使用 `Destructive` 实心红。
- **持久反馈 vs 瞬态提示**：重要警告/前置条件使用页内 `Alert`（浅语义底 + 1px 语义边框 + 图标）；`message` 仅用于轻量结果回执（3s 自动消失），不承载必须阅读的操作指令。
- **Tooltip / Popover**：Tooltip 保持深冷灰 `#1E2D3D` 底白字高对比；Popover 统一纯白底 + `#DFE7EB` 边框 + 柔阴影（修正现网 Popover 套用深色背景的问题）。

### 4.16 图表与数据可视化（ECharts / `@ant-design/charts`）
- **主色与分类色板**：单系列柱图使用「强调色垂直渐变」（渐变白名单第 6 处）；多系列分类色板统一使用高辨识度 8 色序列：
  `['#0D7DCB', '#087E88', '#18764B', '#935609', '#6D4C9F', '#245FC9', '#C25E00', '#526477']`
- **基础要素**：标题、单位、坐标轴刻度、清晰图例、悬浮 Tooltip（白卡 + `tabular-nums`）齐全；网格线 `#EDF1F4` 虚线；严禁 3D 饼图/柱图与非零起点误导刻度。

### 4.17 页面边界、空态与错误兜底（`PageBoundary` / `BoundaryResult` / `DataUnavailable` / `ErrorAlert`）
- 统一采用冷中性线性插画/图标（`#B0BFC8` 与 `var(--accent-primary)` 双色），主标题 `16px/600 #223447`，原因说明 `14px #627486`，下方提供明确恢复动作（「重试刷新」或「返回首页」）。

### 4.18 特殊业务模块组件规范
| 特殊模块 | 涉及技术/目录 | 统一视觉规范 |
|---|---|---|
| **设备台账（废除工业风）** | `components/equipment/`、`styles/industrial-theme.css` | 废除 `#0ea5e9` / `#f97316` / `#1e293b` 独立配色；设备状态全面映射至 2.2 固定语义色；保留 `.equipment-table-fill` 一屏内滚机制并抽象为全站通用 `.ledger-table-fill` 工具类。 |
| **AI 助手** | `app/(dashboard)/agent/`、`components/agent/` | 左侧会话列表沿用 `#F3F5F7` 侧栏视觉；用户消息气泡用 `var(--accent-tint)` 平色 + `#223447` 深字；AI 回复用白卡 + `#DFE7EB` 边框；底部输入框圆角 `12px` + 主色发送按钮；代码块 `#F7F9FB` 底 + 等宽字体。 |
| **工艺/审批流程图** | `@xyflow/react` | 画布底 `#F7F9FB` + `#D6E0E7` 点阵；节点卡片白底 + `1px solid #DFE7EB` + `10px` 圆角，选中态 `2px solid var(--accent-primary)` + 柔光晕；连线默认 `#99A8B7`，激活态 `var(--accent-primary)`；工具栏浮条白卡 `8px` 圆角。 |
| **富文本与文档预览** | `@tiptap/react`、`pdfjs-dist`、`docx-preview` | Tiptap 编辑器边框 `#B0BFC8` / 圆角 `8px`，工具栏高 `38px` / 底色 `#F7F9FB` / 激活按钮 `var(--accent-tint)`；PDF/Docx 预览区顶部统一 `44px` 白底工具条（缩放/页码/下载），下方 `#EEF2F6` 冷灰衬底托起白纸页面。 |

---

## 5. Ant Design 6 与 CSS 变量落地配置（CodeBuddy 可直接参考）

### 5.1 `frontend/src/lib/antd-theme.ts` 核心 Token 升级清单

```ts
// 关键变更对照（完整值按 2.1–2.5 节）
token: {
  colorPrimary: '#0D7DCB',         // 随选定色板 A1–A13 联动
  colorPrimaryBg: '#E6F3FC',
  colorPrimaryHover: '#0B6BB0',
  colorPrimaryActive: '#095892',
  colorSuccess: '#18764B',
  colorSuccessBg: '#E8F5ED',
  colorWarning: '#935609',
  colorWarningBg: '#FFF1DD',
  colorError: '#B42318',
  colorErrorBg: '#FDE8E8',
  colorInfo: '#245FC9',
  colorInfoBg: '#E7EFFF',
  colorText: '#223447',
  colorTextSecondary: '#627486',
  colorTextTertiary: '#7E90A2',
  colorBgContainer: '#FFFFFF',
  colorBgElevated: '#FFFFFF',
  colorBgLayout: '#F7F9FB',
  colorBorder: '#B0BFC8',
  colorBorderSecondary: '#DFE7EB',
  fontFamily: "'Inter', 'PingFang SC', 'Microsoft YaHei', 'Noto Sans CJK SC', system-ui, sans-serif",
  borderRadius: 8,
  borderRadiusLG: 14,
  borderRadiusSM: 6,
  controlHeight: 40,
  controlHeightLG: 48,
  controlHeightSM: 32,
  fontSize: 14,
  lineHeight: 1.55,
  boxShadow: '0 3px 14px rgba(25, 61, 83, 0.065)',
}
components: {
  Table: {
    headerBg: '#F7F9FB',
    headerColor: '#627486',
    headerSortActiveBg: '#E6F3FC',
    rowHoverBg: '#F7F9FB',
    borderColor: '#DFE7EB',
    cellPaddingBlock: 11,   // 实现 44–48px 标准台账行高
    cellPaddingInline: 14,
  },
  Card: { borderRadiusLG: 14, paddingLG: 24 },
  Modal: { borderRadiusLG: 14 },
  Drawer: { borderRadius: 14 },
  Tabs: { itemColor: '#627486', itemSelectedColor: '#0D7DCB', inkBarColor: '#0D7DCB' },
  Tooltip: { colorBgSpotlight: '#1E2D3D', borderRadius: 6 },
  Popover: { colorBgElevated: '#FFFFFF' }, // 修正现网深色 Popover
}
```

---

## 6. 分阶段实施路线图（供 CodeBuddy 分批执行与验收）

```mermaid
flowchart TD
    P0["Phase 0: 设计令牌与主题基建<br/>accent-palettes.ts + antd-theme.ts + globals.css"] --> P1["Phase 1: 全站外壳、登录页与首页<br/>TopNav 模块切换器 + Sidebar + PageRibbonHeader + /login + /home"]
    P1 --> P2["Phase 2: 共享业务组件升级（需先批复 common/ 权限）<br/>UserAvatar/UserLabel + PersonSelect + DepartmentTreeSelect + Boundary"]
    P2 --> P3["Phase 3: 硬编码色清零与工业风合并<br/>清理 186 处旧紫硬编码 + 废除 industrial-theme.css 独立配色"]
    P3 --> P4["Phase 4: 逐模块页型收口（14 模块）<br/>接入 PageRibbonHeader + 44-48px 台账密度 + 表单/详情/看板对齐"]
    P4 --> P5["Phase 5: 特殊模块对齐与全站验收<br/>AI助手 / ReactFlow / Tiptap / 无障碍 WCAG 2.2 AA + CI 回归"]
```

### 硬编码清理优先级（基于实测 186 处分布）

1. **P0（全局基建）**：`lib/antd-theme.ts`、`app/globals.css`、`app/layout.tsx`
2. **P1（重灾区模块）**：`components/safety/`（61 处）、`components/equipment/`（31 处 + `industrial-theme.css`）、`components/energy/`（26 处）、`app/(dashboard)/`（26 处）
3. **P2（其余模块）**：`components/production/`（9 处）、`components/quality/`（5 处）、`components/registration/`、`components/module-settings/`、`components/hr/`、`components/common/`（各 1 处）

---

## 7. 界面验收清单（QA & 设计签收标准）

- [ ] **品牌与 Logo**：顶栏与登录页使用官方 Logo 原件（未重绘改色）+「珠海保税区丽珠合成制药有限公司」单行全称；朱砂细线 `#E14D2A` 仅出现于登录页。
- [ ] **强调色与硬编码**：全站搜索 `#5645d4` / `#6b5ddb` / `#4534b3` / `#ede9f8` 结果为 **0**；切换强调色配置键可全站联动。
- [ ] **渐变白名单**：仅 6 处出现渐变（主按钮、登录 CTA、模块名文字、侧栏当前项 3px 指示条、看板柱图、色带页头丝带），数据表面一律平色。
- [ ] **统一色带页头**：六类页面均采用浅 tint 色带 + 右缘渐隐斜纹丝带 + `28px` 页题 + 一行说明 + 右侧主操作。
- [ ] **外壳一致性**：顶栏 64px（含可搜索 14 模块网格切换器），侧栏 236px `#F3F5F7`，跨模块无专属主题色。
- [ ] **台账与组件规范**：常规台账行高 `44–48px` / 正文 `14px` / 数字 `tabular-nums`；按钮与输入 `40px` / `8px` 圆角；全站人名左侧带头像（`UserLabel`）；人员/部门下拉交互一致。
- [ ] **响应式与 WCAG 2.2 AA**：正文对比 ≥ 4.5:1、控件/状态 ≥ 3:1、键盘 Tab 可达且有可见焦点环、`prefers-reduced-motion` 生效；窄屏下模块切换与抽屉导航可用、无整页横向溢出。
- [ ] **工程质量**：`cd frontend && bash scripts/ci.sh lint && bash scripts/ci.sh typecheck` 全部通过，业务流程与 E2E 零回归。
