#!/usr/bin/env node
/**
 * Design System 写入闸门（S3）
 *
 * 目的：阻止新增违反 `frontend/DESIGN.md` §12 的写法，同时允许存量按文件、
 * 按「规范化违规内容」逐条保留在基线里，且只减不增。
 *
 * 三条规则（与 DESIGN.md §12 第 1 / 6 条对应）：
 *   color       —— 硬编码颜色：#rgb / #rgba / #rrggbb / #rrggbbaa、rgb()/rgba()/hsl()/hsla()
 *   important   —— 任意 `!important`
 *   antOverride —— `.ant-*` 选择器（业务模块分散覆盖 antd 样式）
 *
 * 基线的核心不是"每个文件多少个违规"，而是"哪个文件、哪条规则、哪个规范化违规内容、
 * 出现几次、指纹是什么"。因此把 `#1677ff` 换成 `#1890ff` 而总数不变，同样会被拦截。
 *
 * 用法：
 *   node scripts/design-gate.mjs              阻断模式（CI 与本地默认）
 *   node scripts/design-gate.mjs --report     只报告，始终退出 0（首次复核误报用）
 *   node scripts/design-gate.mjs --init       首次生成基线（已存在则拒绝）
 *   node scripts/design-gate.mjs --update     只允许下调/删除基线；打印完整 git diff
 *   node scripts/design-gate.mjs --json       机器可读的报告
 *   node scripts/design-gate.mjs --help
 *
 * 退出码：0 = 通过；1 = 存在违规；2 = 用法/基线错误。
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, extname, join, relative, sep } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url))
const PROJECT_ROOT = dirname(SCRIPT_DIR)
const SRC_DIR = join(PROJECT_ROOT, 'src')
const BASELINE_PATH = join(PROJECT_ROOT, 'design-gate', 'baseline.json')
const BASELINE_REL = 'frontend/design-gate/baseline.json'

/** 硬豁免：Token 唯一来源，必须允许新增色值，否则规范无法演进。 */
const EXEMPT_PREFIXES = ['src/lib/design/']

/**
 * 批准的唯一 antd 覆盖入口（DESIGN.md §12 第 9 条）。
 * 该路径下允许 `.ant-*` 选择器（文件暂不存在也不报错），其余规则照常生效。
 */
const APPROVED_ANT_ENTRIES = ['src/styles/antd-overrides.css']

const SCAN_EXTENSIONS = new Set(['.ts', '.tsx', '.css'])

const RULE_META = {
  color: {
    label: '硬编码颜色',
    hint: '改用 src/lib/design 的 token / CSS 变量（如 var(--brand-primary)、token.colorPrimary）',
  },
  important: {
    label: '!important',
    hint: '提升选择器优先级或改用 antd theme.components，不要用 !important 压制',
  },
  antOverride: {
    label: '.ant-* 样式覆盖',
    hint: `集中到 ${APPROVED_ANT_ENTRIES[0]} 并注明原因，或改用 theme.components 配置`,
  },
}

const RULE_ORDER = ['color', 'important', 'antOverride']

// ─────────────────────────────────────────────────────────────
// 注释屏蔽：把注释内容替换为空格，长度与换行保持不变，行号列号因此不会漂移。
// 必须正确处理字符串 / 模板字符串 / 正则字面量里的 // 与 /*，否则会误伤 URL。
// ─────────────────────────────────────────────────────────────

const REGEX_PRECEDING_CHARS = new Set(['(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '%', '~', '^', '>'])
const REGEX_PRECEDING_WORDS = new Set([
  'return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw',
  'case', 'do', 'else', 'yield', 'await',
])

function blankRange(chars, from, to) {
  for (let k = from; k < to; k++) {
    if (chars[k] !== '\n' && chars[k] !== '\r') chars[k] = ' '
  }
}

/**
 * 屏蔽 TS / TSX 注释。返回等长字符串。
 * 状态机：code / 单引号 / 双引号 / 模板字符串 / 模板内 ${} 表达式（带花括号深度）。
 */
export function maskTsComments(source) {
  const n = source.length
  const chars = source.split('')
  const braceStack = [] // 模板 ${} 内的花括号深度
  let i = 0
  let state = 'code'
  let lastSignificant = ''
  let lastWord = ''

  const inTemplateExpr = () => braceStack.length > 0

  while (i < n) {
    const c = source[i]

    if (state === 'code') {
      // 行注释
      if (c === '/' && source[i + 1] === '/') {
        const start = i
        while (i < n && source[i] !== '\n') i++
        blankRange(chars, start, i)
        continue
      }
      // 块注释
      if (c === '/' && source[i + 1] === '*') {
        const start = i
        i += 2
        while (i < n && !(source[i] === '*' && source[i + 1] === '/')) i++
        i = Math.min(i + 2, n)
        blankRange(chars, start, i)
        continue
      }
      if (c === "'" || c === '"') {
        state = c === "'" ? 'single' : 'double'
        lastSignificant = c
        lastWord = ''
        i++
        continue
      }
      if (c === '`') {
        state = 'template'
        lastSignificant = '`'
        lastWord = ''
        i++
        continue
      }
      // 正则字面量：只有在上一个有效符号允许时才开始，避免把除号当正则。
      if (c === '/' && regexAllowed(lastSignificant, lastWord)) {
        let j = i + 1
        let inClass = false
        while (j < n) {
          const d = source[j]
          if (d === '\\') { j += 2; continue }
          if (d === '[') { inClass = true; j++; continue }
          if (d === ']') { inClass = false; j++; continue }
          if (d === '/' && !inClass) { j++; break }
          if (d === '\n') break
          j++
        }
        i = j
        lastSignificant = '/'
        lastWord = ''
        continue
      }
      if (c === '{' && inTemplateExpr()) {
        braceStack[braceStack.length - 1] += 1
      } else if (c === '}' && inTemplateExpr()) {
        if (braceStack[braceStack.length - 1] === 0) {
          braceStack.pop()
          state = 'template'
          i++
          lastSignificant = '}'
          lastWord = ''
          continue
        }
        braceStack[braceStack.length - 1] -= 1
      }
      if (!/\s/.test(c)) {
        lastSignificant = c
        if (/[A-Za-z_$]/.test(c)) {
          let k = i
          let word = ''
          while (k < n && /[A-Za-z0-9_$]/.test(source[k])) { word += source[k]; k++ }
          lastWord = word
        } else {
          lastWord = ''
        }
      }
      i++
      continue
    }

    if (state === 'single' || state === 'double') {
      const quote = state === 'single' ? "'" : '"'
      if (c === '\\') { i += 2; continue }
      if (c === quote) { state = 'code'; i++; continue }
      if (c === '\n') { state = 'code'; i++; continue } // 未闭合，按行尾结束
      i++
      continue
    }

    if (state === 'template') {
      if (c === '\\') { i += 2; continue }
      if (c === '`') { state = 'code'; i++; lastSignificant = '`'; lastWord = ''; continue }
      if (c === '$' && source[i + 1] === '{') {
        braceStack.push(0)
        state = 'code'
        i += 2
        lastSignificant = '{'
        lastWord = ''
        continue
      }
      i++
      continue
    }
  }

  return chars.join('')
}

function regexAllowed(lastSignificant, lastWord) {
  if (!lastSignificant) return true
  if (REGEX_PRECEDING_CHARS.has(lastSignificant)) return true
  if (lastSignificant === '<') return false // JSX 闭合标签 </div>，不是正则
  return REGEX_PRECEDING_WORDS.has(lastWord)
}

/** 屏蔽 CSS 注释（只有 block comment；`//` 在 CSS 里不构成注释，可能是 URL）。 */
export function maskCssComments(source) {
  const n = source.length
  const chars = source.split('')
  let i = 0
  let state = 'code'
  while (i < n) {
    const c = source[i]
    if (state === 'code') {
      if (c === '/' && source[i + 1] === '*') {
        const start = i
        i += 2
        while (i < n && !(source[i] === '*' && source[i + 1] === '/')) i++
        i = Math.min(i + 2, n)
        blankRange(chars, start, i)
        continue
      }
      if (c === '"' || c === "'") { state = c === '"' ? 'double' : 'single'; i++; continue }
      i++
      continue
    }
    const quote = state === 'double' ? '"' : "'"
    if (c === '\\') { i += 2; continue }
    if (c === quote) { state = 'code'; i++; continue }
    i++
  }
  return chars.join('')
}

// ─────────────────────────────────────────────────────────────
// 扫描
// ─────────────────────────────────────────────────────────────

const HEX_RE = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})(?![0-9a-fA-F])/g
const FUNC_COLOR_RE = /\b(?:rgba?|hsla?)\(\s*(?=[\d.])/g
const IMPORTANT_RE = /!\s*important\b/gi
const ANT_SELECTOR_RE = /\.ant-[A-Za-z0-9-]+/g

function normalizeValue(rule, raw) {
  if (rule === 'color') {
    if (raw.startsWith('#')) {
      let hex = raw.slice(1).toLowerCase()
      if (hex.length === 3 || hex.length === 4) {
        hex = hex.split('').map((ch) => ch + ch).join('')
      }
      return `#${hex}`
    }
    return raw.replace(/\s+/g, '').toLowerCase()
  }
  if (rule === 'important') return '!important'
  return raw.toLowerCase()
}

function fingerprint(rule, relPath, value) {
  return createHash('sha1').update(`${rule}|${relPath}|${value}`).digest('hex').slice(0, 12)
}

function buildLineStarts(text) {
  const starts = [0]
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\n') starts.push(i + 1)
  }
  return starts
}

function offsetToPosition(starts, offset) {
  let lo = 0
  let hi = starts.length - 1
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (starts[mid] <= offset) lo = mid
    else hi = mid - 1
  }
  return { line: lo + 1, column: offset - starts[lo] + 1 }
}

function maskFor(relPath, text) {
  return relPath.endsWith('.css') ? maskCssComments(text) : maskTsComments(text)
}

function scanText(relPath, rawText) {
  const masked = maskFor(relPath, rawText)
  const lineStarts = buildLineStarts(masked)
  const rawLines = rawText.split(/\r?\n/)
  const found = []

  const push = (rule, start, end, rawValue) => {
    const { line, column } = offsetToPosition(lineStarts, start)
    const snippet = (rawLines[line - 1] ?? '').trim().slice(0, 160)
    found.push({ rule, value: normalizeValue(rule, rawValue), line, column, endColumn: column + (end - start), snippet })
  }

  for (const m of masked.matchAll(HEX_RE)) {
    push('color', m.index, m.index + m[0].length, m[0])
  }
  for (const m of masked.matchAll(FUNC_COLOR_RE)) {
    const start = m.index
    let depth = 0
    let j = start + m[0].length - 1 // 指向 '('
    for (; j < masked.length; j++) {
      if (masked[j] === '(') depth++
      else if (masked[j] === ')') {
        depth--
        if (depth === 0) { j++; break }
      } else if (masked[j] === '\n') break
    }
    const rawValue = rawText.slice(start, j)
    push('color', start, j, rawValue)
  }
  for (const m of masked.matchAll(IMPORTANT_RE)) {
    push('important', m.index, m.index + m[0].length, m[0])
  }
  for (const m of masked.matchAll(ANT_SELECTOR_RE)) {
    push('antOverride', m.index, m.index + m[0].length, m[0])
  }

  return found
}



function listSourceFiles(dir, acc = []) {
  for (const name of readdirSync(dir)) {
    const abs = join(dir, name)
    const st = statSync(abs)
    if (st.isDirectory()) {
      listSourceFiles(abs, acc)
      continue
    }
    if (!SCAN_EXTENSIONS.has(extname(name))) continue
    acc.push(abs)
  }
  return acc
}

function toRel(abs) {
  return relative(PROJECT_ROOT, abs).split(sep).join('/')
}

function isExempt(relPath) {
  return EXEMPT_PREFIXES.some((prefix) => relPath.startsWith(prefix))
}

function isApprovedAntEntry(relPath) {
  return APPROVED_ANT_ENTRIES.includes(relPath)
}

/** 扫描整个 src，返回 { files: Map<path, violation[]>, totals } */
function scanProject() {
  if (!existsSync(SRC_DIR)) {
    console.error(`❌ 找不到源码目录：${SRC_DIR}`)
    process.exit(2)
  }
  const files = new Map()
  for (const abs of listSourceFiles(SRC_DIR)) {
    const relPath = toRel(abs)
    if (isExempt(relPath)) continue
    const text = readFileSync(abs, 'utf8')
    let violations = scanText(relPath, text)
    if (isApprovedAntEntry(relPath)) {
      violations = violations.filter((v) => v.rule !== 'antOverride')
    }
    if (violations.length > 0) files.set(relPath, violations)
  }
  return files
}

function aggregate(files) {
  // path -> rule -> value -> { count, fingerprint }
  const agg = new Map()
  for (const [path, violations] of files) {
    const byRule = new Map()
    for (const v of violations) {
      if (!byRule.has(v.rule)) byRule.set(v.rule, new Map())
      const byValue = byRule.get(v.rule)
      byValue.set(v.value, (byValue.get(v.value) ?? 0) + 1)
    }
    const entry = new Map()
    for (const [rule, byValue] of byRule) {
      const list = []
      for (const [value, count] of byValue) {
        list.push({ rule, value, count, fp: fingerprint(rule, path, value) })
      }
      list.sort((a, b) => (a.value < b.value ? -1 : a.value > b.value ? 1 : 0))
      entry.set(rule, list)
    }
    agg.set(path, entry)
  }
  return agg
}

function totalsOf(agg) {
  const byRule = Object.fromEntries(RULE_ORDER.map((r) => [r, 0]))
  let occurrences = 0
  for (const entry of agg.values()) {
    for (const list of entry.values()) {
      for (const item of list) {
        byRule[item.rule] += item.count
        occurrences += item.count
      }
    }
  }
  return { files: agg.size, occurrences, byRule }
}

// ─────────────────────────────────────────────────────────────
// 分类：按路径模块 + 文件结构证据判定，reason 携带证据，便于人工复核
// ─────────────────────────────────────────────────────────────

const FROZEN_FILES = new Set([
  'src/components/equipment/StatsDashboard.tsx',
  'src/components/safety/SopContentEditor.tsx',
  'src/app/(dashboard)/quality/static-data/hplc-reference/page.tsx',
])

function moduleOf(relPath) {
  const m = relPath.match(/^src\/app\/\(dashboard\)\/([^/]+)\//)
  if (m) return m[1]
  const c = relPath.match(/^src\/components\/([^/]+)\//)
  if (c) return c[1]
  if (relPath.startsWith('src/app/')) return 'app-shell'
  if (relPath.startsWith('src/types/')) return 'types'
  if (relPath.startsWith('src/lib/')) return 'lib'
  if (relPath.startsWith('src/styles/')) return 'styles'
  if (relPath.startsWith('src/components/')) return 'components'
  return 'other'
}

/**
 * 状态色字典的判据：同一文件里出现 ≥3 处「语义键 → 字面色值」，
 * 才算字典（text/bg/dot/fill/stroke 这些键不是 inline style 的常规键位）。
 * 只看 `color: '#...'` 会把普通内联样式误判成字典。
 */
const COLOR_DICT_RE = /(?:^|[\s,{[])(?:text|bg|dot|fill|stroke|toneColor|tone)\s*:\s*['"]#[0-9a-fA-F]{3,8}/gm

/** 统计一条记录的证据（供分类与人工复核使用，不参与判定结果）。 */
function evidenceOf(relPath, byRule, text) {
  const count = (rule) => (byRule.get(rule) ?? []).reduce((sum, item) => sum + item.count, 0)
  const kinds = (rule) => (byRule.get(rule) ?? []).length
  return {
    color: count('color'),
    colorKinds: kinds('color'),
    important: count('important'),
    antOverride: count('antOverride'),
    antKinds: kinds('antOverride'),
    isCss: relPath.endsWith('.css'),
    isModuleCss: relPath.endsWith('.module.css'),
    hasStyledJsx: /<style\s+jsx/.test(text),
    hasEcharts: /from ['"](?:echarts|echarts-for-react|echarts\/)/.test(text),
    hasAntdCharts: /from ['"]@ant-design\/charts/.test(text),
    hasColorDict: (text.match(COLOR_DICT_RE) ?? []).length >= 3,
    hasInlineStyle: /style=\{\{/.test(text),
    // 查询串里可能同时含单双引号（如 [role="checkbox"]），所以按引号类型分别匹配
    antDomQueryHits: [...text.matchAll(/(?:closest|querySelector|querySelectorAll|matches)\(\s*(?:'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")/g)]
      .reduce((sum, m) => sum + (m[0].match(/\.ant-[A-Za-z0-9-]+/g) ?? []).length, 0),
    antAll: (text.match(/\.ant-[A-Za-z0-9-]+/g) ?? []).length,
    hasTailwindArbitrary: /(?:bg|text|border|ring|fill|stroke|from|to|via|shadow|divide|outline|decoration|placeholder|caret|accent)-\[#[0-9a-fA-F]{3,8}\]/.test(text),
  }
}

/**
 * 分类：先看路径身份，再按「文件里到底是什么写法」的证据定类。
 * reason 携带证据（数量/种类/迁移动作），人工复核时能直接对照，不是模板话术。
 */
function classify(relPath, byRule, text) {
  const moduleName = moduleOf(relPath)
  const ev = evidenceOf(relPath, byRule, text)
  const numbers = `色值 ${ev.color} 处/${ev.colorKinds} 种` +
    (ev.important ? `、!important ${ev.important} 处` : '') +
    (ev.antOverride ? `、.ant-* ${ev.antOverride} 处` : '')

  if (relPath === 'src/app/globals.css') {
    return {
      category: 'approved-central',
      reason: `集中样式入口：兼容别名 + 品牌资产字面色值（--logo-*）+ :where(.ant-app) 令牌桥接（${numbers}）；只减不增，S6 收缩别名时同步下调基线`,
    }
  }
  if (relPath === 'src/lib/theme-tokens.ts') {
    return {
      category: 'approved-central',
      reason: `浏览器 theme-color 元信息（品牌主色/深色画布占位，${numbers}），随 DESIGN.md §3.3 主色维护，非业务样式`,
    }
  }
  if (relPath === 'src/app/layout.tsx') {
    return {
      category: 'approved-central',
      reason: `Next.js metadata viewport.themeColor（${numbers}），与 lib/theme-tokens 的 THEME_COLOR_LIGHT 同值；S4 收敛为引用常量`,
    }
  }
  if (relPath === 'src/app/global-error.tsx') {
    return {
      category: 'approved-central',
      reason: `根错误页兜底（Providers 不可用，只能内联样式，${numbers}）；色值须与 BRAND/中性层同步，只减不增`,
    }
  }
  if (relPath === 'src/components/Providers.tsx') {
    return {
      category: 'approved-central',
      reason: `唯一主题入口：AntdCssVarBridge 需要 querySelector('.ant-app') 镜像 --ant-* 变量（${numbers}），属基础设施而非样式覆盖；该访问只允许留在本文件`,
    }
  }
  if (FROZEN_FILES.has(relPath)) {
    return {
      category: 'frozen',
      reason: `${moduleName} 模块冻结文件（ADR 0009 D6 冻结清单，${numbers}），不纳入样板批次，单独治理`,
    }
  }
  if (ev.isModuleCss) {
    return {
      category: 'legacy-css-module',
      reason: `${moduleName} 模块 CSS Module（${numbers}），随模块重构迁移到 token / theme.components`,
    }
  }
  if (ev.isCss) {
    return {
      category: 'legacy-css-file',
      reason: `${moduleName} 模块页面级 CSS 文件（${numbers}），S6 随模块迁移收敛到 token`,
    }
  }
  if (ev.hasStyledJsx) {
    const extra = ev.hasInlineStyle ? ' + 内联 style' : ''
    return {
      category: 'legacy-styled-jsx',
      reason: `${moduleName} 组件内 styled-jsx${extra} 局部样式（${numbers}），S6 改 theme.components / 组件类名`,
    }
  }
  if (ev.hasEcharts && ev.color > 0) {
    return {
      category: 'legacy-echarts-config',
      reason: `${moduleName} ECharts 配置内手写系列色（${numbers}），按 DESIGN.md §3.5 改 CHART_SERIES`,
    }
  }
  if (ev.hasAntdCharts && ev.color > 0) {
    return {
      category: 'legacy-antd-charts',
      reason: `${moduleName} @ant-design/charts 图表色配置（${numbers}），按 ADR D3 迁出该库并改 CHART_SERIES`,
    }
  }
  if (relPath.startsWith('src/types/')) {
    return {
      category: 'legacy-color-dict',
      reason: `${moduleName} 类型/静态数据文件内的色板/状态色字典（${numbers}）；状态语义改 defineStatusMap + StatusBadge，装饰色改 lib/design token`,
    }
  }
  if (ev.hasColorDict && ev.color > 0) {
    const isStatusBadge = /\/StatusBadge\.tsx$/.test(relPath)
    return {
      category: 'legacy-color-dict',
      reason: isStatusBadge
        ? `${moduleName} 本地 StatusBadge 色板（${numbers}），与 components/ui/StatusBadge 重复，应删除改用唯一实现`
        : `${moduleName} 文件内色板/状态色字典（text/bg/dot 等键 + 字面色值，${numbers}）；状态语义改 defineStatusMap + StatusBadge，装饰色改 lib/design token`,
    }
  }
  if (ev.hasTailwindArbitrary && ev.color > 0) {
    return {
      category: 'legacy-tailwind-arbitrary',
      reason: `${moduleName} Tailwind 任意色值（bg-[#..]/text-[#..]，${numbers}），按 DESIGN.md §3.2 改 text-[var(--text-secondary)] 等 token 变量`,
    }
  }
  if (ev.antOverride > 0 && ev.antAll > 0 && ev.antDomQueryHits === ev.antAll && ev.color === 0) {
    return {
      category: 'legacy-ant-dom-query',
      reason: `${moduleName} 依赖 antd 内部类名做 DOM 查询（closest/querySelector，${numbers}），非样式覆盖；antd 升级会失效，应改 ref 或组件 API`,
    }
  }
  if (ev.antOverride > 0 && ev.color === 0) {
    return {
      category: 'legacy-ant-override',
      reason: `${moduleName} 组件级 .ant-* 覆盖（${numbers}，无自建色值），迁 theme.components 或 ${APPROVED_ANT_ENTRIES[0]}`,
    }
  }
  if (ev.antOverride > 0) {
    return {
      category: 'legacy-mixed',
      reason: `${moduleName} 组件内混合违规（${numbers}）：自建色值 + .ant-* 覆盖，随模块迁移一并清理`,
    }
  }
  if (ev.color === 0) {
    return {
      category: 'legacy-important',
      reason: `${moduleName} 组件级 !important 压制（${numbers}），迁移时改用选择器优先级`,
    }
  }
  if (ev.hasInlineStyle) {
    return {
      category: 'legacy-inline-style',
      reason: `${moduleName} 组件内联 style / 局部写法里的字面色值（${numbers}），S6 随模块迁移改 token / 组件属性`,
    }
  }
  return {
    category: 'legacy-color-const',
    reason: `${moduleName} 模块内色值常量/配置（${numbers}），未走 token；S6 随模块迁移收敛`,
  }
}

// ─────────────────────────────────────────────────────────────
// 基线读写
// ─────────────────────────────────────────────────────────────

function loadBaseline() {
  if (!existsSync(BASELINE_PATH)) return null
  let parsed
  try {
    parsed = JSON.parse(readFileSync(BASELINE_PATH, 'utf8'))
  } catch (error) {
    console.error(`❌ 基线 JSON 解析失败：${error.message}`)
    process.exit(2)
  }
  if (parsed.version !== 1 || !Array.isArray(parsed.entries)) {
    console.error('❌ 基线结构不合法（version 必须为 1，entries 必须是数组）')
    process.exit(2)
  }
  return parsed
}

function baselineIndex(baseline) {
  // path -> rule -> value -> { count, fp }
  const index = new Map()
  for (const entry of baseline.entries) {
    const byRule = new Map()
    for (const item of entry.violations ?? []) {
      if (!byRule.has(item.rule)) byRule.set(item.rule, new Map())
      byRule.get(item.rule).set(item.value, { count: item.count, fp: item.fp })
    }
    index.set(entry.path, byRule)
  }
  return index
}

function verifyBaselineIntegrity(baseline) {
  const problems = []
  const seen = new Set()
  let occurrenceSum = 0
  const ruleSum = Object.fromEntries(RULE_ORDER.map((r) => [r, 0]))
  for (const entry of baseline.entries) {
    if (seen.has(entry.path)) problems.push(`重复条目：${entry.path}`)
    seen.add(entry.path)
    if (!entry.category || !entry.reason) problems.push(`缺少 category/reason：${entry.path}`)
    for (const item of entry.violations ?? []) {
      if (!RULE_META[item.rule]) problems.push(`未知规则 ${item.rule}：${entry.path}`)
      if (!item.value || typeof item.count !== 'number' || item.count <= 0) {
        problems.push(`违规条目字段不合法：${entry.path} ${item.value}`)
        continue
      }
      const expected = fingerprint(item.rule, entry.path, item.value)
      if (item.fp !== expected) {
        problems.push(`指纹不匹配（疑似手改）：${entry.path} ${item.rule} ${item.value}`)
      }
      occurrenceSum += item.count
      ruleSum[item.rule] = (ruleSum[item.rule] ?? 0) + item.count
    }
  }
  if (baseline.totals) {
    if (baseline.totals.files !== baseline.entries.length) {
      problems.push(`totals.files=${baseline.totals.files} 与 entries=${baseline.entries.length} 不一致`)
    }
    if (baseline.totals.occurrences !== occurrenceSum) {
      problems.push(`totals.occurrences=${baseline.totals.occurrences} 与条目求和=${occurrenceSum} 不一致`)
    }
    for (const rule of RULE_ORDER) {
      const declared = baseline.totals.byRule?.[rule] ?? 0
      if (declared !== ruleSum[rule]) {
        problems.push(`totals.byRule.${rule}=${declared} 与条目求和=${ruleSum[rule]} 不一致`)
      }
    }
  }
  return problems
}

function writeBaseline(entries, totals) {
  mkdirSync(dirname(BASELINE_PATH), { recursive: true })
  writeFileSync(BASELINE_PATH, serializeBaseline(entries, totals))
}

function serializeBaseline(entries, totals) {
  const payload = {
    version: 1,
    generatedBy: 'frontend/scripts/design-gate.mjs',
    generatedAt: new Date().toISOString().slice(0, 10),
    note: '白名单只减不增。违规内容按「文件 + 规则 + 规范化值」记录并带指纹；--update 只能下调/删除。',
    totals,
    entries,
  }
  return `${JSON.stringify(payload, null, 2)}\n`
}

function buildBaselineEntries(agg, texts) {
  const entries = []
  for (const path of [...agg.keys()].sort()) {
    const byRule = agg.get(path)
    const violations = []
    for (const rule of RULE_ORDER) {
      const list = byRule.get(rule)
      if (!list) continue
      for (const item of list) violations.push({ rule, value: item.value, count: item.count, fp: item.fp })
    }
    const { category, reason } = classify(path, byRule, maskFor(path, texts.get(path) ?? ''))
    entries.push({ path, category, reason, violations })
  }
  return entries
}

// ─────────────────────────────────────────────────────────────
// 对比与输出
// ─────────────────────────────────────────────────────────────

function compare(agg, baseline, files) {
  const index = baselineIndex(baseline)
  // 首次出现位置（file:line:col），用于给人可定位的报错
  const posIndex = new Map()
  for (const [path, violations] of files) {
    const byKey = new Map()
    for (const v of violations) {
      const key = `${v.rule}|${v.value}`
      if (!byKey.has(key)) byKey.set(key, { line: v.line, column: v.column, snippet: v.snippet })
    }
    posIndex.set(path, byKey)
  }

  const findings = []
  for (const [path, byRule] of [...agg.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const baseEntry = index.get(path)
    for (const [rule, list] of byRule) {
      for (const item of list) {
        const pos = posIndex.get(path)?.get(`${rule}|${item.value}`) ?? { line: 0, column: 0, snippet: '' }
        const common = { path, rule, value: item.value, count: item.count, ...pos }
        if (!baseEntry) {
          findings.push({ ...common, kind: 'new-file' })
          continue
        }
        const known = baseEntry.get(rule)?.get(item.value)
        if (!known) {
          findings.push({ ...common, kind: 'new-value' })
          continue
        }
        if (item.count > known.count) {
          findings.push({ ...common, kind: 'increase', allowed: known.count })
        }
      }
    }
  }
  return findings
}

function staleEntries(agg, baseline) {
  const stale = []
  for (const entry of baseline.entries) {
    const byRule = agg.get(entry.path)
    let remaining = 0
    const shrink = []
    for (const item of entry.violations) {
      const list = byRule?.get(item.rule)
      const current = list?.find((v) => v.value === item.value)
      if (current) {
        remaining += current.count
        if (current.count < item.count) shrink.push({ ...item, current: current.count })
      } else {
        shrink.push({ ...item, current: 0 })
      }
    }
    if (remaining === 0) stale.push({ path: entry.path, kind: 'removed' })
    else if (shrink.length > 0) stale.push({ path: entry.path, kind: 'shrink', shrink })
  }
  return stale
}

function printFindings(findings, limitPerRule = 20) {
  const grouped = new Map()
  for (const f of findings) {
    if (!grouped.has(f.rule)) grouped.set(f.rule, [])
    grouped.get(f.rule).push(f)
  }
  for (const rule of RULE_ORDER) {
    const list = grouped.get(rule)
    if (!list || list.length === 0) continue
    console.log(`\n  [${RULE_META[rule].label}] ${list.length} 处违规 — ${RULE_META[rule].hint}`)
    for (const f of list.slice(0, limitPerRule)) {
      const detail = f.kind === 'increase'
        ? `数量 ${f.count} > 基线 ${f.allowed}`
        : f.kind === 'new-file'
          ? '文件未登记在基线'
          : '违规内容未登记在基线（指纹不匹配）'
      console.log(`    ${f.path}:${f.line}:${f.column}  [${f.rule}]  ${f.value}  ×${f.count}  — ${detail}`)
      if (f.snippet) console.log(`      ${f.snippet}`)
    }
    if (list.length > limitPerRule) console.log(`    …还有 ${list.length - limitPerRule} 处`)
  }
}

function printOccurrences(agg, limit = 60) {
  const rows = []
  for (const [path, byRule] of agg) {
    for (const [rule, list] of byRule) {
      for (const item of list) rows.push({ path, rule, value: item.value, count: item.count })
    }
  }
  console.log(`\n共 ${rows.length} 条（文件 × 规则 × 规范化值），原始出现 ${rows.reduce((s, r) => s + r.count, 0)} 处`)
  for (const row of rows.slice(0, limit)) {
    console.log(`  ${row.path}  ${row.rule}  ${row.value}  ×${row.count}`)
  }
  if (rows.length > limit) console.log(`  …还有 ${rows.length - limit} 条`)
}

/**
 * 输出基线改动的完整 diff。
 * 用 git diff --no-index 比对写入前后的临时文件，因此基线尚未被 git 跟踪时也能出 diff。
 */
/**
 * 重写 diff 头部：临时目录路径没有意义，统一显示成真实基线的路径，
 * 这样贴进 PR 或提交说明时读者看到的就是 frontend/design-gate/baseline.json。
 */
function cleanDiffPaths(diffText) {
  const lines = diffText.split('\n')
  const hunkStart = lines.findIndex((line) => line.startsWith('@@'))
  if (hunkStart < 0) return diffText
  const header = [
    `diff --git a/${BASELINE_REL} b/${BASELINE_REL}`,
    `--- a/${BASELINE_REL}`,
    `+++ b/${BASELINE_REL}`,
  ]
  return [...header, ...lines.slice(hunkStart)].join('\n')
}

function printBaselineDiff(beforeText, afterText) {
  if (beforeText === afterText) {
    console.log('\n（基线无内容变化，无 diff）')
    return
  }
  const dir = mkdtempSync(join(tmpdir(), 'design-gate-'))
  const beforeDir = join(dir, 'before')
  const afterDir = join(dir, 'after')
  mkdirSync(beforeDir)
  mkdirSync(afterDir)
  writeFileSync(join(beforeDir, 'baseline.json'), beforeText)
  writeFileSync(join(afterDir, 'baseline.json'), afterText)
  try {
    const out = execFileSync('git', [
      '--no-pager', 'diff', '--no-color', '--no-index', '-U3',
      join(beforeDir, 'baseline.json'), join(afterDir, 'baseline.json'),
    ], { cwd: PROJECT_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    console.log(cleanDiffPaths(out).trimEnd())
  } catch (error) {
    // git diff 在存在差异时退出码为 1，stdout 里就是 diff
    const out = error.stdout?.toString?.() ?? ''
    if (out.trim()) console.log(cleanDiffPaths(out).trimEnd())
    else console.log(`（无法输出 diff：${error.message}）`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function readAllTexts(paths) {
  const texts = new Map()
  for (const path of paths) texts.set(path, readFileSync(join(PROJECT_ROOT, path), 'utf8'))
  return texts
}

// ─────────────────────────────────────────────────────────────
// 主流程
// ─────────────────────────────────────────────────────────────

function main() {
  const args = new Set(process.argv.slice(2))
  if (args.has('--help') || args.has('-h')) {
    console.log(`Design System 写入闸门

用法：
  node scripts/design-gate.mjs              阻断模式（默认）
  node scripts/design-gate.mjs --report     只报告，退出码恒为 0
  node scripts/design-gate.mjs --init       首次生成基线（基线已存在则拒绝）
  node scripts/design-gate.mjs --update     只允许下调/删除基线，并输出完整 git diff
  node scripts/design-gate.mjs --json       输出机器可读报告（不改变退出码语义）

规则：color（硬编码颜色）/ important（!important）/ antOverride（.ant-* 覆盖）
基线：${BASELINE_REL}
`)
    return
  }

  const files = scanProject()
  const agg = aggregate(files)
  const actualTotals = totalsOf(agg)

  // ── --init ──
  if (args.has('--init')) {
    if (existsSync(BASELINE_PATH)) {
      console.error(`❌ 基线已存在：${BASELINE_REL}\n   只减不增：请用 --update 下调，或人工删除后重新生成（需 review）。`)
      process.exit(2)
    }
    const texts = readAllTexts(agg.keys())
    const entries = buildBaselineEntries(agg, texts)
    writeBaseline(entries, actualTotals)
    console.log(`✅ 已生成基线：${BASELINE_REL}`)
    console.log(`   文件 ${actualTotals.files} 个；违规出现 ${actualTotals.occurrences} 处`)
    for (const rule of RULE_ORDER) console.log(`   - ${rule}: ${actualTotals.byRule[rule]} 处`)
    const categories = new Map()
    for (const entry of entries) categories.set(entry.category, (categories.get(entry.category) ?? 0) + 1)
    console.log('   分类：')
    for (const [category, count] of [...categories.entries()].sort((a, b) => b[1] - a[1])) {
      console.log(`   - ${category}: ${count} 个文件`)
    }
    return
  }

  const baseline = loadBaseline()

  // ── --report（无基线也可运行） ──
  if (args.has('--report')) {
    console.log(`Design System 闸门报告（只报告模式）`)
    console.log(`  扫描文件：src 下 .ts/.tsx/.css，硬豁免 ${EXEMPT_PREFIXES.join('、')}`)
    console.log(`  命中文件 ${actualTotals.files} 个；违规 ${actualTotals.occurrences} 处`)
    for (const rule of RULE_ORDER) console.log(`  - ${rule}: ${actualTotals.byRule[rule]} 处`)
    if (baseline) {
      const problems = verifyBaselineIntegrity(baseline)
      if (problems.length) {
        console.log('\n❌ 基线自身校验失败：')
        for (const p of problems) console.log(`   ${p}`)
      }
      const findings = compare(agg, baseline, files)
      if (findings.length === 0) console.log('\n✅ 与基线一致（无新增/无扩大）')
      else {
        console.log(`\n⚠️ 相对基线有 ${findings.length} 处增量：`)
        printFindings(findings)
      }
      const stale = staleEntries(agg, baseline)
      if (stale.length) {
        console.log(`\nℹ️ 可收窄的基线条目 ${stale.length} 个（可用 --update 下调）：`)
        for (const s of stale.slice(0, 30)) {
          console.log(`   ${s.path}  ${s.kind}${s.kind === 'shrink' ? `（${s.shrink.length} 条可下调）` : ''}`)
        }
        if (stale.length > 30) console.log(`   …还有 ${stale.length - 30} 个`)
      }
    } else {
      console.log('\n（基线不存在，以下为全量清单）')
      printOccurrences(agg, 200)
    }
    return
  }

  // ── --update ──
  if (args.has('--update')) {
    if (!baseline) {
      console.error(`❌ 基线不存在，无法 --update。首次请用 --init。`)
      process.exit(2)
    }
    const problems = verifyBaselineIntegrity(baseline)
    if (problems.length) {
      console.error('❌ 基线自身校验失败，拒绝更新（先修好基线）：')
      for (const p of problems) console.error(`   ${p}`)
      process.exit(2)
    }
    const findings = compare(agg, baseline, files)
    if (findings.length > 0) {
      console.error('❌ 存在新增/扩大违规，拒绝更新基线（只减不增）：')
      printFindings(findings)
      console.error('   处理方式：修复上述写法；确属历史遗留需登记时，必须走 review 手工写入并说明原因。')
      process.exit(1)
    }
    const beforeText = readFileSync(BASELINE_PATH, 'utf8')

    const texts = readAllTexts(agg.keys())
    const entries = buildBaselineEntries(agg, texts)
    const previous = new Map(baseline.entries.map((e) => [e.path, e]))
    // 保留人工维护的 reason / category，只允许收缩
    for (const entry of entries) {
      const prev = previous.get(entry.path)
      if (prev) {
        entry.category = prev.category
        entry.reason = prev.reason
      }
    }
    const nextPathSet = new Set(entries.map((e) => e.path))
    for (const entry of baseline.entries) {
      if (!nextPathSet.has(entry.path)) console.log(`  − 退出白名单：${entry.path}`)
    }

    writeBaseline(entries, actualTotals)
    console.log(`\n✅ 基线已下调：文件 ${baseline.entries.length} → ${entries.length}；出现 ${baseline.totals?.occurrences ?? '?'} → ${actualTotals.occurrences}`)
    console.log('\n===== 基线完整 diff（请随代码一并 review 提交）=====')
    printBaselineDiff(beforeText, readFileSync(BASELINE_PATH, 'utf8'))
    return
  }

  // ── 阻断模式（默认） ──
  if (args.has('--json')) {
    const report = {
      totals: actualTotals,
      violations: [...agg.entries()].flatMap(([path, byRule]) =>
        [...byRule.values()].flatMap((list) => list.map((item) => ({ path, ...item })))),
    }
    console.log(JSON.stringify(report, null, 2))
    return
  }

  if (!baseline) {
    console.error(`❌ 基线不存在：${BASELINE_REL}\n   首次请运行：node scripts/design-gate.mjs --init`)
    process.exit(2)
  }

  const problems = verifyBaselineIntegrity(baseline)
  if (problems.length) {
    console.error('❌ 基线自身校验失败：')
    for (const p of problems) console.error(`   ${p}`)
    process.exit(2)
  }

  const findings = compare(agg, baseline, files)
  if (findings.length > 0) {
    console.error(`\n❌ Design System 闸门未通过：${findings.length} 条增量违规`)
    printFindings(findings)
    console.error('\n   规则来源：frontend/DESIGN.md §12；白名单：frontend/design-gate/baseline.json')
    process.exit(1)
  }

  const stale = staleEntries(agg, baseline)
  console.log(`✅ Design System 闸门通过：${actualTotals.files} 个白名单文件、${actualTotals.occurrences} 处存量违规未扩大`)
  if (stale.length > 0) {
    console.log(`ℹ️ 有 ${stale.length} 个文件可收窄基线（迁移完成后运行 --update 下调）`)
  }
}

// 仅在直接执行时运行主流程；被 import（如测试脚本）时不产生副作用。
const invokedPath = process.argv[1] ?? ''
if (invokedPath && dirname(invokedPath) === SCRIPT_DIR) main()