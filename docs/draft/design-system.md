# 智合 IntelliOne 设计系统 · 规范草案

> **效力：非权威。** 唯一权威规范是 [`frontend/DESIGN.md`](../../frontend/DESIGN.md)，决策依据是 [ADR 0009](../adr/0009-design-system-foundation.md)。
> 本文件只记录：尚未定稿的条目、推导过程、口径差异、S2 的可执行清单。任何与权威文件冲突的表述，以权威文件为准。

- 建立日期：2026-12-11（S1）
- 维护阶段：S1 → S4
- 收口条件：本文件"未定稿项"全部关闭后，内容并入 `frontend/DESIGN.md`，本文件降为历史记录

---

## 1. 三层文档的阅读顺序

| 顺序 | 文件 | 回答什么 | 谁改 |
|---|---|---|---|
| 1 | `docs/adr/0009-design-system-foundation.md` | 为什么这样定、先后顺序 | 决策变更时追加 |
| 2 | `frontend/DESIGN.md` | 现在必须怎么做 | 规范变更时改 |
| 3 | 本文件 | 哪些还没定、怎么推出来的、S2 具体怎么落地 | 定稿一项就迁走一项 |

代码里遇到"规范没写、ADR 没说"的情况：**停下来问，不要按本草案的候选值直接实现**。

---

## 2. 未定稿项清单

| 编号 | 未定稿项 | 规范当前取值 | 候选 / 缺口 | 定稿阶段 | 决策人 |
|---|---|---|---|---|---|
| D-01 | 主色派生十个角色的字面值（hover/pressed/dark/tint/tint-hover/border-tint/ring/glow/页头 tint/渐变浅端） | **已定稿（S2）**：OKLCH 派生，值为 `#23809C`/`#00627B`/`#004D61`/`#E8F8FE`/`#D5F0FA`/`#B7DAE8`/`#4B91A9` 等，见验证报告 §2 | 已改用算法生成（D-01 批准），不再依赖缺失的原型 | S2 完成 | 负责人已批准算法方案 |
| D-02 | 图表 10 个槽位色值 | **已定稿（S2）**：`#547ECD`/`#CA7E31`/`#835BAE`/`#00976D`/`#D46565`/`#539FA3`/`#A85A99`/`#A2933B`/`#3E4348`/`#8D9195`，见验证报告 §5 | 已完成灰度与色觉模拟（绿色盲最小 ΔE 0.081、红色盲 0.181） | S2 完成 | 负责人已批准 AI 生成 + 验证 |
| D-03 | 品牌蓝/红基准色 | **保持待确认**（D-03 已批准：不改 Logo、不猜官方色、不阻塞 S2） | `#0D7DCB`（官网）/`#0d6ec8`（代码）/`#10328F`（logo 原色）；红 `#d92d3a` / `#D10023` | 待官方 logo 原稿 | 负责人 |
| D-04 | 页面标题字号 | **已批准沿用 24px**（= 现存 `PageHeader` Typography.Title level 3） | 需求文档 28px，留待设计签收 | S4 视觉验收前 | 设计签收 |
| D-05 | 圆角三档 | **已批准沿用 4 / 6 / 8**（= antd 默认 + 现存别名） | 需求文档 面板 14 / 控件 8 / 小件 6 | S4 | 设计签收 |
| D-06 | 控件高度 | **已批准沿用 antd 默认 32** | 需求文档 40；设备模块 44 已随 ConfigProvider 收口失效 | S4 | 设计签收 |
| D-07 | 语义色 `bd`（描边）值 | **已定稿（S2）**：`#579673`/`#B2804F`/`#CF675A`/`#5B89DA`/`#7E8C9B`（按"bg→base 插值到刚好 3:1"生成，实测 3.00–3.12） | 原草案候选取值偏高，已按对比度重算 | S2 完成 | 前端 |
| D-08 | 允许使用渐变的六处具体位置 | 只写"仅限六处" | 需求文档提到"渐变仅六处"，未逐处列出 | 待设计给位置 | 设计 |
| D-09 | 飞书需求文档签收状态 | 视为未签收 | 文档自述"未完成（进行中）" | S4 前 | 负责人 |
| D-10 | 模块数口径 | 未定 | 需求文档 14 个模块名 / 后端 `app/modules/` 13 个 / 前端 `(dashboard)` 路由分组 17 个 | 顶栏模块切换器实现前 | 负责人 |
| D-11 | 画布上的次级文字 | **已定稿（S2 收尾）**：新增 `--text-secondary` = `#5A6F77`（画布 4.83），`#627486` 降级为 `--text-secondary-on-surface` 并禁止用于画布 | 三级文字 `#647277`（画布 4.56）；`#84979F` 仅限 disabled | S2 完成 | 负责人已批准对比度修正 |

D-01 / D-02 是 S2 的硬阻塞项（已完成）。D-03 保持待确认，不阻塞任何阶段；D-04/D-05/D-06 已批准沿用存量值，仅在设计签收时复检；D-08/D-09/D-10 不影响 S2–S4 的编码工作。

---

## 3. 推导记录

### 3.1 主色选定的量化过程（结论已进 ADR，此处留过程）

13 套候选先按三条硬门槛压缩，再做目视评审：

| 步骤 | 规则 | 出局 |
|---|---|---|
| 1 | 按钮白字 <4.5:1（WCAG AA 正文） | A1 `#0D7DCB` 4.36、A4 `#0E8A5F` 4.36 |
| 2 | 与固定语义色 RGB 距离 <40（图表/状态不可辨） | A7(25)、A11(33)、A12(35) |
| 3 | 与旧 Notion 紫同域（治理成本：无法肉眼验收紫色残留） | A8、A9 |
| 4 | 红/玫红与错误色同域（业务系统风险提示多） | A10、A13 不采用 |
| 结果 | 进目视评审 6 套：A2/A3/A5/A6/A10/A13；最终选 A6 | — |

A6 `#0E7490` 的复算数据：

- 相对亮度按 WCAG 2.x 公式计算，白字对比 = **5.36:1**
- 主色于侧栏底 `#F3F5F7` = **4.90:1**（导航指示条 ≥3:1 门槛通过）
- 与信息色 `#245FC9` RGB 欧氏距离 = **65**（同域但可区分，靠用法规则隔离：信息色不进按钮）

### 3.2 为什么派生色不能"用算法先凑"

需求文档对 A2 青绿给的样例是：主色 `#087E88` → hover `#076C75`、pressed `#065B63`、dark `#155C63`、tint `#E1F3F3`。

其中 `dark: #155C63` 的色相偏离主色约 5°，说明原型里的派生值是**人工调校**结果，不是统一混色公式的输出。因此 S2 生成策略有两个备选，需在生成后与设计对齐：

| 策略 | 做法 | 风险 |
|---|---|---|
| A（推荐） | 由 antd `deriveFromPrimary` 类算法生成 hover/pressed/tint，`dark` 单独人工调一档 | 与原型可能有 1–2 档明度差异 |
| B | 全部人工按原型口径逐值指定 | 需原型文件或设计给值，当前缺失 |

### 3.3 语义色候选 `bd` 的来历（未校验，不要直接用）

规范里 `bd` 的候选值是"bg 向 base 方向加深一档"的占位结果，未做对比度与观感校验。S2 落地时的校验顺序：

1. `bd` 与 `bg` 的非文本对比 ≥3:1（描边可见）；
2. `bd` 与 `base` 不产生"两个红色"的观感冲突；
3. Tag/Alert 边框在 1px 下不糊。

不通过则改为直接用 `base` 的 40% 透明版本，并在规范标注。

---

## 4. 口径差异（引用数字前先看这里）

审计与决策记录里的计数有三处口径不同，写进文档或汇报时不要混用：

| 指标 | 口径 A | 口径 B | 建议引用 |
|---|---|---|---|
| hex 出现次数 | 3795（`*.ts`+`*.tsx`） | 4016（含 `*.css`） | 说"约 3800 处（tsx/ts），含 CSS 约 4000" |
| 裸 `<Table>` | 155（审计正文，按"裸用文件内实例"） | 266（统计附录 `<Table` 全部出现，含 `<Table<泛型>` 23 处） | 说"266 处 `<Table` 写法，约 90 文件" |
| 模块数 | 需求文档 14 | 后端 13 / 前端路由 17 | 见 D-10，暂不引用单一数字 |
| `#5645d4` | 需求文档"约 141 处" | 实测 225 处 / 98 文件 | 用 225 / 98 |

---

## 5. S2 落地清单（Token 层，不动页面）

> 准入：D-01、D-02 有值。执行前需再确认一次范围。

### 5.1 目标文件结构

```
src/lib/design/
  tokens.ts        # 标量：space / radius / shadow / fontSize / controlHeight
  colors.ts        # 三层：brand / semantic / data(chart) + neutral
  status.ts        # defineStatusMap + COMMON_STATUS（吸收现有 lib/status）
  antd-theme.ts    # 由上面三份拼出唯一 ThemeConfig
  index.ts         # barrel（'use client'）
```

- 现有 `lib/status/index.ts` **不删除**，改为从 `lib/design/status.ts` re-export，避免一次性改 100+ 引用点。
- 现有 `lib/antd-theme.ts`（Notion 紫）在 4 处 `ConfigProvider` 收口完成后删除。
- 现有 `lib/theme-tokens.ts`（三态主题）**保留不动**，只把 `THEME_COLOR_LIGHT` 改为 `#0E7490`。

### 5.2 必做动作

| # | 动作 | 位置 | 验收 |
|---|---|---|---|
| 1 | 建 `lib/design/*` 四文件 + barrel | 新增 | 类型检查通过，无循环依赖 |
| 2 | `Providers` 的 `theme` 改为唯一 `ThemeConfig`（含 token + 必要 components 覆盖） | `components/Providers.tsx:64-69` | `grep ConfigProvider` 只剩 1 处 |
| 3 | 收口设备模块 4 处 `ConfigProvider` | `EquipmentPage.tsx:229`、`SparePartsPage.tsx:62`、`MaintenancePage.tsx:337`、`StatsDashboard.tsx:1074` | 设备台账主色与全站一致 |
| 4 | 删除 `lib/antd-theme.ts` | 同上依赖清除后 | `grep antd-theme` = 0 |
| 5 | `themeColor` 与 `THEME_COLOR_LIGHT` 改 `#0E7490` | `app/layout.tsx:16`、`lib/theme-tokens.ts:15` | 移动端地址栏色一致 |
| 6 | 隐藏顶栏主题切换入口（保留组件与基建） | `components/layout/TopNav.tsx` 的 `ThemeSwitcher` 渲染 | 界面无入口；`stores/theme` 与防闪脚本不变 |
| 7 | 回填品牌十角色派生值与图表 10 槽 | `lib/design/colors.ts` + `frontend/DESIGN.md` §3.3/§3.5 | 规范表无"待 S2"字样 |
| 8 | 新增图表封装 | `components/ui/charts/`（按需注册、统一空态/加载态/色板） | 封装可用；energy 2 个 `@ant-design/charts` 文件的迁移批次待定（不在首批名单），迁完后移除依赖 |
| 9 | 兼容别名收缩第一步 | `app/globals.css:24-227` | 别名条目数与对应 token 名登记表产出（目标 ≤30 在 S3/S6 完成） |

### 5.3 验收口径（S2 结束）

- [ ] `grep -rn "ConfigProvider" src --include=*.tsx` 只剩 `components/Providers.tsx`
- [ ] `grep -rn "antd-theme" src` = 0
- [ ] `grep -rn "#1677ff" src` = 0
- [ ] 6 类页面（登录/工作台/台账/表单/详情/看板）浅色截图与切换前对比，差异仅为主色
- [ ] `bash scripts/ci.sh lint`、`bash scripts/ci.sh typecheck` 通过
- [ ] 设备模块 4 页人工走查（主色变化属预期，无布局错位）

### 5.4 回滚方案

主色切换是单点动作，回滚只需还原 `Providers.tsx` 的 `theme` 入参与 `themeColor`。建议同一次提交内保留 S2 前后的截图，便于比对。

---

## 6. 风险登记（S1 观察到的）

| 风险 | 触发条件 | 缓解 |
|---|---|---|
| 规范写在签收前，设计稿值可能与规范冲突 | 设计签收后坚持 28px 页题 / 14px 面板圆角 | 已全部登记 D-04/D-05/D-06，按项统一改，不逐页取舍 |
| CI 闸门误报导致开发者绕过 | 白名单遗漏合法写法（如 `token.colorPrimary` 字符串拼接） | S3 先跑"只报告不阻断"一轮，再开阻断 |
| `ui/` 组件在 production 迁移中被证明不可用 | 样板期间接口不够用 | 允许在样板期间调整 `ui/` 组件 API，但需在 ADR 追加记录 |
| 设备模块去紫后使用方不认 | S2 上线 | 提前告知，并把"设备台账独立视觉"作为独立议题（若确需保留，走 `theme.components` 最小覆盖 + 注释，不再整包 token） |
| 浅色可读性未做浏览器验证 | 静态审计的固有缺口 | S2/S4 各做一轮截图抽检，正文对比抽查 10 处留记录 |

---

## 7. S2 执行记录（2026-12-11）

### 7.1 实际落地

| 层 | 文件 | 结果 |
|---|---|---|
| 令牌 | `src/lib/design/{tokens,colors,status,antd-theme,index}.ts` | 新建 5 个文件，颜色/标量/状态/antd token 单一来源 |
| 主题入口 | `src/components/Providers.tsx` | `theme = { algorithm, token: buildAntdThemeToken(resolved) }`，成为唯一 ConfigProvider |
| 设备模块 | `EquipmentPage` / `SparePartsPage` / `MaintenancePage` / `StatsDashboard` | 4 处 `ConfigProvider` 全部移除，改用 Fragment，行为不变 |
| 旧主题 | `src/lib/antd-theme.ts` | 已删除（无引用残留） |
| 浏览器主题色 | `app/layout.tsx`、`lib/theme-tokens.ts`、`app/global-error.tsx` | 改为 `#0E7490` |
| 主题入口显隐 | `components/layout/TopNav.tsx` | `SHOW_THEME_SWITCHER = false`，基建保留 |
| 状态字典 | `src/lib/status/index.ts` | 改为 re-export `lib/design/status`，业务引用无需改动 |
| CSS | `app/globals.css` | 新增 `--space-1..10`、`--chart-1..10`、`--text-secondary-on-surface`；顶部注释改为"antd 算法 + lib/design 令牌" |
| 图表 | `components/ui/charts/{EChart,chart-theme,echarts-setup,index}` | 统一注册 + 主题合并 + 空态/加载态/ariaLabel；存量图表未迁移 |
| 强制浅色（收尾） | `lib/theme-tokens.ts`、`stores/theme.ts` | 新增 `LIGHT_ONLY = true` 与 `resolveThemeMode()`；三态状态机、`localStorage` 偏好、`ThemeSwitcher` 组件全部保留 |
| 文字对比度（收尾） | `lib/design/colors.ts`、`lib/design/antd-theme.ts` | `textSecondary` 改 `#5A6F77`（画布 4.83），`#627486` 降级为 `textSecondaryOnSurface`；`textTertiary` 改 `#647277`（画布 4.56）；`colorTextPlaceholder` 改绑三级文字 |

### 7.2 验收结果（对照 §5.3）

| 项 | 结果 |
|---|---|
| `grep ConfigProvider` | 只剩 `components/Providers.tsx`（另有 `components/providers/AntdProvider.tsx` 为无引用死代码，只设 `warning.strict`，不涉主题，留待 S7 删除） |
| `grep antd-theme` | 只剩 `lib/design/antd-theme.ts` 自身；旧 `lib/antd-theme.ts` 已删除 |
| `grep #1677ff`（lib + app 根） | 0；业务页面内仍有存量（safety/research/hr 等），属 S6 清理白名单 |
| `tsc --noEmit` | 通过 |
| `eslint`（全量） | 0 error（1 个既有 warning 在 `quality/inspection/layout.tsx`，与本次无关） |
| 主题解析恒为 light | 编译 `theme-tokens.ts` 后直跑：`dark/true`、`dark/false`、`system/true`、`system/false`、`light/false` 五种输入全部返回 `light` |
| 系统深色下首帧 | 取真实服务的首帧脚本在 node 沙箱执行（stored=dark/system/light/null + 系统深色）：四种组合均输出 `data-theme=light`、`color-scheme=light` |
| 运行时令牌 | 运行中前端实测 `--ant-color-primary:#0e7490`、`--ant-color-text-secondary:#5A6F77`、`--ant-color-text-tertiary:#647277`、`--ant-color-text-placeholder:#647277`、`--space-1`、`--chart-1` 均已注入 |
| 6 类页面截图对比 | **未做**（本机无可用浏览器环境），待有预览环境后补 |
| 设备模块 4 页走查 | **未做**，同上 |

### 7.3 与权威规范的差异（收尾已同步）

| # | 差异 | 处理 |
|---|---|---|
| 1 | §3.3/§3.4/§3.5/§3.6 原为"待 S2 派生" | 已回填实际 HEX + OKLCH + 对比度（规范 v1.1） |
| 2 | §4.3「非文本 ≥3:1」与 `#DFE7EB`（1.25）冲突 | 已按批准改写：正文 4.5 / 大字 3 / 功能性控件边界 3 / 功能性图形 3 / 装饰分割线豁免 |
| 3 | §13 第 10–12 项状态过期 | 已更新为"已解决/待办"，并新增第 13、14 项 |
| 4 | `#627486` 于画布仅 4.41 | 已新增 `--text-secondary`（`#5A6F77`），`#627486` 降级为 surface-only 并在 §4.3 立禁用规则 |

---

## 8. 变更记录

| 日期 | 变更 |
|---|---|
| 2026-12-11 | 建立；登记 10 项未定稿、3 处口径差异、S2 落地清单与验收口径 |
| 2026-12-11 | S2 执行记录：D-01/D-02/D-07 定稿，落 5 个令牌文件 + 图表入口，登记 3 处待同步规范差异 |
| 2026-12-11 | S2 收尾：强制浅色（`LIGHT_ONLY`）、文字对比度修正（新增 `textSecondary`/`textSecondaryOnSurface`、`textTertiary` 加深）、D-03～D-06 状态更新、与 `DESIGN.md` v1.1 对齐 |