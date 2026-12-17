# CPV 模块 TypeScript 错误修复报告

> 生成时间：2026-12-07
> 复现命令：`cd frontend && npx tsc --noEmit`
> 影响范围：仅 CPV（持续工艺验证）模块，与质量报表（qc-report）无关

---

## 一、概述

共 **6 个编译错误**，归为 **2 类**：

| # | 文件 | 行 | 错误码 | 描述 |
|---|---|---|---|---|
| 1 | `src/app/(dashboard)/quality/cpv/[productId]/cpp/page.tsx` | 29 | TS2741 | `DataUnavailable` 缺少必填属性 `onRetry` |
| 2 | `src/app/(dashboard)/quality/cpv/[productId]/cqa/page.tsx` | 43 | TS2741 | 同上 |
| 3 | `src/app/(dashboard)/quality/cpv/[productId]/cqa/page.tsx` | 52 | TS2741 | 同上 |
| 4 | `src/components/quality/CpvCqaAnalysisClient.tsx` | 523 | TS2304 | 找不到名称 `CpvCqaItem` |
| 5 | `src/components/quality/CpvCqaAnalysisClient.tsx` | 523 | TS2304 | 同上 |
| 6 | `src/components/quality/CpvCqaAnalysisClient.tsx` | 525 | TS2304 | 同上 |

### 实际影响

| 场景 | 后果 |
|---|---|
| 开发模式访问 CPV 页面 | 显示 Next.js 编译错误页，页面内容无法渲染 |
| 生产构建 `next build` | **直接失败**，整个前端无法打包发布 |
| 其他模块（质量报表、设备、能源等） | 不受影响，正常运行 |

---

## 二、问题 A：`DataUnavailable` 的 `onRetry` 必填（错误 1–3）

### 现状

`src/components/common/DataUnavailable.tsx`：

```tsx
export interface DataUnavailableProps {
  title?: string
  description?: string
  /** 重试回调，通常传 React Query 的 `refetch` */
  onRetry: () => void          // ← 必填
  compact?: boolean
  className?: string
}
```

三处调用都没有传：

`cpp/page.tsx` 第 29 行：

```tsx
<DataUnavailable title="CPP 数据暂不可用" description="品种不存在或接口异常，请稍后重试。" />
```

`cqa/page.tsx` 第 43 行与第 52 行：

```tsx
<DataUnavailable title="CQA 分析暂不可用" description="该品种尚未绑定质量检验品种，或检验台账没有可分析的 CQA 项目。" />

<DataUnavailable
  title="暂无可分析的 CQA"
  description="该品种在检验台账中还没有标记为 CQA 的检验项目，请先完成检验结果导入。"
/>
```

### 根因

`DataUnavailable` 是客户端组件（文件首行 `'use client'`），而 `cpp/page.tsx` 与 `cqa/page.tsx` 是**服务端组件**（`async function`，直接 `await` 服务端取数）。

React 不允许服务端组件向客户端组件传函数——函数无法跨序列化边界。

因此在服务端组件里**根本无法合法地传 `onRetry`**，把 `onRetry` 定为必填属于接口设计缺陷。

### 推荐修法：把 `onRetry` 改为可选，组件内兜底

修改 `src/components/common/DataUnavailable.tsx`：

```tsx
export interface DataUnavailableProps {
  title?: string
  description?: string
  /**
   * 重试回调。
   * 服务端组件无法传函数（不可序列化），此时省略，默认整页刷新。
   */
  onRetry?: () => void
  compact?: boolean
  className?: string
}
```

组件内部：

```tsx
export function DataUnavailable({
  title = DATA_UNAVAILABLE_TITLE,
  description = DATA_UNAVAILABLE_DESCRIPTION,
  onRetry,
  compact = false,
  className,
}: DataUnavailableProps) {
  // 服务端组件里没法传回调，退化为整页刷新；客户端调用方仍可传 refetch
  const handleRetry = onRetry ?? (() => window.location.reload())

  if (compact) {
    return (
      // ……
      <Button size="small" onClick={handleRetry}>重试</Button>
    )
  }

  return (
    <Result
      status="warning"
      title={title}
      subTitle={description}
      className={className}
      extra={<Button type="primary" onClick={handleRetry}>重试</Button>}
    />
  )
}
```

**优点**：一处修改，3 个错误同时消失；三个调用点无需改动；对已有传 `onRetry` 的客户端调用方完全向后兼容。

### 不推荐的修法

在 `cpp/page.tsx`、`cqa/page.tsx` 里传 `onRetry={() => {}}` 或 `onRetry={undefined as never}`：

- 前者违反「不能给客户端组件传函数」的约束，运行时会报序列化错误
- 后者靠类型断言绕过检查，掩盖设计问题

---

## 三、问题 B：`CpvCqaItem` 未导入（错误 4–6）

### 现状

`src/components/quality/CpvCqaAnalysisClient.tsx` 第 523、525 行：

```tsx
function groupChipItems(items: CpvCqaItem[]): Array<{ label: string; items: CpvCqaItem[] }> {
  // 按逻辑考察项折叠：初检、复检各算一项；其余各一项
  const groups: Array<{ label: string; items: CpvCqaItem[] }> = []
```

该文件第 16 行的类型导入里没有它：

```tsx
import type { CpvCqaAiAnalysis, CpvCqaAnalysis, CpvCqaChipsData } from '@/types/quality-cpv'
```

### 定义位置

`src/types/quality-cpv.ts` 第 52 行：

```ts
export interface CpvCqaItem {
  id: string
  name: string
  unit: string | null
  value_type: string
  is_quant: boolean
  usl: number | null
  lsl: number | null
  internal_upper: number | null
  internal_lower: number | null
  stage: string | null
  sort_order: number
  // ……
}
```

### 修法

把 `CpvCqaItem` 加进第 16 行的类型导入：

```tsx
import type {
  CpvCqaAiAnalysis,
  CpvCqaAnalysis,
  CpvCqaChipsData,
  CpvCqaItem,
} from '@/types/quality-cpv'
```

同模块的 `CpvCqaQualTable.tsx`、`CpvCqaTrendChart.tsx`、`CpvCqaStageTable.tsx` 都是从同一路径导入的，写法一致。

---

## 四、修改清单

| 文件 | 改动 |
|---|---|
| `frontend/src/components/common/DataUnavailable.tsx` | `onRetry` 改为可选；内部兜底 `window.location.reload()`；两处 `onClick` 改用 `handleRetry` |
| `frontend/src/components/quality/CpvCqaAnalysisClient.tsx` | 第 16 行类型导入补充 `CpvCqaItem` |

**不需要改动** `cpp/page.tsx` 与 `cqa/page.tsx`。

---

## 五、验证

```bash
cd frontend

# 1. 类型检查应无输出
npx tsc --noEmit

# 2. 规范检查
npx eslint src/components/common/DataUnavailable.tsx \
            src/components/quality/CpvCqaAnalysisClient.tsx

# 3. 生产构建（最关键，验证 6 个错误全部消失且未引入新问题）
npm run build
```

页面回归：

1. 访问 `/quality/cpv/{productId}/cpp`，正常渲染工艺参数表
2. 访问 `/quality/cpv/{productId}/cqa`，正常渲染 CQA 分析
3. 客户端调用方传了 `onRetry` 的位置（如列表页错误态），点击「重试」仍走原回调，而不是整页刷新

---

## 六、附：为什么这 6 个错误不影响质量报表

`tsc` 是**全量静态检查**，会扫描所有文件；而 Next.js 开发模式按路由**增量编译**，只有访问到 CPV 页面时才会触发这两个文件的编译失败。

所以质量报表、品种台账等页面能正常跑，但：

- 一旦执行 `next build`，整个前端打包失败
- 一旦点进 CPV 页面，会看到编译错误页

建议在本次迭代内一并修掉，避免阻塞发布。
