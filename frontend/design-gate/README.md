# Design System 写入闸门（S3）

对应规范：`frontend/DESIGN.md` §12「AI Coding 约束（强制）」第 1、6 条。

闸门的目的不是「清理存量」，而是**让存量冻结、让增量绝迹**：历史写法按文件逐条登记在白名单里，只减不增；任何新增的硬编码颜色、`!important`、业务模块里的 `.ant-*` 覆盖，在 CI 里直接失败。

- 实现：`frontend/scripts/design-gate.mjs`（Node 零依赖，不引入 stylelint / 自定义 ESLint 插件）
- 白名单：`frontend/design-gate/baseline.json`
- 接入：`bash scripts/ci.sh lint`（`frontend-lint` job 会跑到）；也可单独 `bash scripts/ci.sh design`

## 1. 三条规则

| 规则 ID | 规则名 | 匹配 | 规范出处 |
|---|---|---|---|
| `color` | 硬编码颜色 | `#rgb` / `#rgba` / `#rrggbb` / `#rrggbbaa`、`rgb()` / `rgba()` / `hsl()` / `hsla()`（仅当首参是数字，`rgba(var(--x), .5)` 不报） | §12 第 1 条 |
| `important` | `!important` | 任意出现 | §12 第 6 条 |
| `antOverride` | `.ant-*` 样式覆盖 | `.ant-<name>` 选择器（含 TSX 里 `styled-jsx` 与 Tailwind 的 `[&_.ant-table]` 写法） | §12 第 6、9 条 |

扫描范围：`frontend/src` 下的 `.ts` / `.tsx` / `.css`。

**注释与字符串处理**：扫描前把注释内容替换成空格（长度与换行不变，所以行号列号不漂移）。TS/TSX 用状态机区分单引号、双引号、模板字符串、模板内 `${}` 表达式与正则字面量，因此：

- `// https://example.com` 里的 URL 不会被当成注释起点；
- `/* 主色 #0E7490 */` 这类注释不算违规；
- 字符串与模板字符串里的颜色照常命中（那正是违规所在）；
- `rgba(var(--x), .5)`、`token.colorPrimary` 不命中。

## 2. 豁免与批准入口

| 范围 | 处理 | 理由 |
|---|---|---|
| `src/lib/design/**` | **硬豁免**（完全不扫描） | Token 唯一来源，必须允许新增/调整色值，否则规范无法演进 |
| `src/styles/antd-overrides.css` | 只豁免 `antOverride` 规则 | DESIGN.md §12 第 9 条指定的唯一 antd 覆盖入口；已落地（侧栏 3px 指示条等 token 无法表达的覆盖），文件内注明原因 |
| `src/app/globals.css`、`src/lib/theme-tokens.ts`、`src/app/layout.tsx`、`src/app/global-error.tsx`、`src/components/Providers.tsx` | 登记为 `approved-central`，**与其他文件一样锁基线** | 集中入口确实要写字面色值（兼容别名、theme-color、根错误页兜底、`--ant-*` 变量桥接），但同样只减不增 |

除此之外**没有**任何 ignore glob。不允许通过 `// design-gate-ignore` 之类注释局部绕过——没有实现该能力，也不打算实现。

## 3. 基线结构

```jsonc
{
  "version": 1,
  "totals": { "files": 312, "occurrences": 5002, "byRule": { "color": 4549, "important": 150, "antOverride": 303 } },
  "entries": [
    {
      "path": "src/components/energy/DeviceTable.tsx",
      "category": "legacy-mixed",
      "reason": "energy 组件内混合违规（色值 26 处/12 种、!important 6 处、.ant-* 19 处）：…",
      "violations": [
        { "rule": "color", "value": "#f0f5ff", "count": 2, "fp": "3b1c9a7d2e10" },
        { "rule": "important", "value": "!important", "count": 6, "fp": "8c02f4e1a9b3" }
      ]
    }
  ]
}
```

关键点：

1. **不是只记数量**。记录「文件 + 规则 + 规范化违规内容 + 次数 + 指纹」，指纹是 `sha1(规则|路径|规范化值)` 的前 12 位。
2. **规范化值**：hex 统一小写并展开简写（`#FFF` → `#ffffff`），`rgb()` 去空白并小写（`rgba(0, 0, 0, .2)` → `rgba(0,0,0,.2)`），`.ant-*` 小写。
3. 因此**把 `#1677ff` 换成 `#1890ff` 而总数不变，同样失败**（新值未登记，指纹不匹配）；同一值多写一处也失败（次数超基线）。
4. `totals` 与 entries 求和由闸门自校验：手改次数而不改 totals 会直接报「基线自身校验失败」。

## 4. 命令

```bash
cd frontend

node scripts/design-gate.mjs            # 阻断模式（CI / 提交前）
node scripts/design-gate.mjs --report   # 只报告，退出码恒为 0（排查误报用）
node scripts/design-gate.mjs --json     # 机器可读报告
node scripts/design-gate.mjs --update   # 只允许下调/删除，并打印完整 git diff
node scripts/design-gate.mjs --init     # 首次生成基线；基线已存在时拒绝
```

退出码：`0` 通过；`1` 有增量违规；`2` 基线缺失/损坏或用法错误。

`--update` 的约束（**只减不增**）：

- 有新增文件、新增违规内容、同内容次数上涨 → 拒绝执行，退出 1；
- 只降低已有条目次数、删除已清零条目；
- 写入后自动执行 `git --no-pager diff -- frontend/design-gate/baseline.json`，把完整 diff 打出来，随代码一起 review 提交；
- 保留人工维护的 `category` / `reason`，不会被自动覆盖。

## 5. 迁移与白名单维护

**迁移一个文件（S4/S5/S6 的日常动作）**

1. 把该文件里的色值改成 token / CSS 变量，`!important` 改成选择器优先级或 `theme.components`，`.ant-*` 收敛到集中入口；
2. 运行 `node scripts/design-gate.mjs --update`；
3. 若该文件已归零，`--update` 会自动把它移出白名单（`− 退出白名单：<path>`）；
4. 提交里同时包含业务改动与 baseline diff，review 时能看清「哪些违规被消灭了」。

**新增白名单条目（原则上不允许）**

闸门没有「添加」能力。确属历史遗留、当期无法修的情况，必须人工编辑 `baseline.json`（含 `reason` 写清为什么、什么时候清），并在 PR 描述里说明；CI 会校验指纹，手写的值必须与扫描结果一致。

**新增 approved-central 入口（如确需第二处集中样式文件）**

改 `scripts/design-gate.mjs` 的 `EXEMPT_PREFIXES` / `APPROVED_ANT_ENTRIES` 或 `classify()`，属于治理变更，需要 review 说明。

## 6. 已知边界（误报 / 漏报）

漏报（本批不处理，靠 review 兜底）：

- CSS 命名色（`color: white` / `red`）与 Tailwind 语义类（`text-white`）—— `text-white` 指向 token，属允许写法；命名色字面量目前不识别；
- 后端下发/接口返回的颜色值；
- 颜色经中间变量拼接后仅剩 `rgb` 前缀的极端写法。

误报（已实测无，但保留说明）：

- TS 里形如 `href="#abc"` 的伪 hex：3 位 hex 会命中。当前仓库无此类写法；若出现，请把该字符串改为不冲突的形式，或在 `classify` 侧加精确例外（不要加全局 ignore）；
- `src/types/hr.ts` 里 `#197` 这类工单号的注释已由注释屏蔽挡住，不会命中。

## 7. 基线现状（S3 上线时）

| 项 | 值 |
|---|---|
| 白名单文件 | 312 |
| 违规出现 | 5002 处（color 4549 / important 150 / antOverride 303） |
| 违规条目（文件 × 规则 × 规范化值） | 2728 条 |

> 审计报告里的「273 文件」是 2026-12-11 的 6 位 hex 统计口径，不是白名单，也未包含 `rgb()`、`!important`、`.ant-*` 与 S2 新增的 token 文件；本基线由 `--init` 从当前代码重新生成，逐文件分类结果见 `logs/design-system-s3-20261211/classification.md`。