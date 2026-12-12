#!/usr/bin/env node
/**
 * Design Token 一致性校验（S6 / B1）
 *
 * 唯一来源是 `src/lib/design/`；`src/app/globals.css` 里的同名变量只允许作为
 * 「镜像」存在。历史上图表色与间距是人工双写、没有任何机器校验，改一侧忘另一侧
 * 就会静默漂移。本脚本把这种双写变成可自动发现的问题：
 *
 *   1. CHART_SERIES（colors.ts）      ↔ --chart-1..N（globals.css）
 *   2. SPACE（tokens.ts）             ↔ --space-*（globals.css）
 *   3. NEUTRAL.textSecondaryOnSurface ↔ --text-secondary-on-surface（globals.css）
 *   4. AVATAR_SERIES / AVATAR_ON      ↔ --avatar-bg-* / --avatar-fg-*（lib/design/avatar.css）
 *
 * 只读比对，不写文件。不一致退出码 1，解析失败退出码 2。
 * 用法：node scripts/check-design-token-sync.mjs
 */

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const PROJECT_ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const COLORS_FILE = 'src/lib/design/colors.ts'
const TOKENS_FILE = 'src/lib/design/tokens.ts'
const CSS_FILES = ['src/app/globals.css', 'src/lib/design/avatar.css']

const read = (rel) => readFileSync(join(PROJECT_ROOT, rel), 'utf8')

/** 统一颜色写法：#abc → #aabbcc，全部小写，便于跨文件比较。 */
function normalizeColor(value) {
  const raw = value.trim().toLowerCase()
  if (/^#[0-9a-f]{3}$/.test(raw)) {
    return `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}`
  }
  return raw
}

function extractBlock(source, startPattern, endPattern, label) {
  const start = source.indexOf(startPattern)
  if (start < 0) throw new Error(`无法在源码中定位 ${label}（起始标记：${startPattern}）`)
  const end = source.indexOf(endPattern, start)
  if (end < 0) throw new Error(`无法在源码中定位 ${label}（结束标记：${endPattern}）`)
  return source.slice(start, end)
}

function parseChartSeries(source) {
  const block = extractBlock(source, 'export const CHART_SERIES = [', '] as const', 'CHART_SERIES')
  return [...block.matchAll(/#[0-9a-fA-F]{6}\b/g)].map((m) => normalizeColor(m[0]))
}

function parseSpace(source) {
  const block = extractBlock(source, 'export const SPACE = {', '} as const', 'SPACE')
  return [...block.matchAll(/(\d+)\s*:\s*(\d+)/g)].map((m) => [String(m[1]), `${m[2]}px`])
}

function parseNeutralColor(source, key) {
  const block = extractBlock(source, 'export const NEUTRAL = {', '} as const', 'NEUTRAL')
  const match = block.match(new RegExp(`${key}\\s*:\\s*'(#[0-9a-fA-F]{3,8})'`))
  if (!match) throw new Error(`NEUTRAL.${key} 未找到`)
  return normalizeColor(match[1])
}

function parseCssVars(source) {
  const vars = new Map()
  for (const line of source.split('\n')) {
    const match = line.match(/^\s*(--[a-z0-9-]+)\s*:\s*([^;]+);/)
    if (match) vars.set(match[1], match[2].trim())
  }
  return vars
}

function parseConstHexArray(source, name) {
  const block = extractBlock(source, `export const ${name} = [`, '] as const', name)
  return [...block.matchAll(/#[0-9a-fA-F]{6}\b/g)].map((m) => normalizeColor(m[0]))
}

function parseConstHex(source, name) {
  const match = source.match(new RegExp(`export const ${name} = '(#[0-9a-fA-F]{6})'`))
  if (!match) throw new Error(`${name} 未找到`)
  return normalizeColor(match[1])
}

function main() {
  const colorsSource = read(COLORS_FILE)
  const tokensSource = read(TOKENS_FILE)
  const cssVars = new Map()
  const duplicated = []
  for (const file of CSS_FILES) {
    for (const [name, value] of parseCssVars(read(file))) {
      if (cssVars.has(name)) duplicated.push(`${name}（${file}）`)
      cssVars.set(name, value)
    }
  }

  const chartSeries = parseChartSeries(colorsSource)
  const space = parseSpace(tokensSource)
  const textSecondaryOnSurface = parseNeutralColor(colorsSource, 'textSecondaryOnSurface')
  const avatarSeries = parseConstHexArray(colorsSource, 'AVATAR_SERIES')
  const avatarOn = parseConstHex(colorsSource, 'AVATAR_ON')

  const errors = []
  for (const name of duplicated) errors.push(`${name} 在多个 CSS 文件中重复定义，只允许一处镜像`)

  // 1. 图表色板
  chartSeries.forEach((expected, index) => {
    const name = `--chart-${index + 1}`
    const actual = cssVars.get(name)
    if (actual === undefined) {
      errors.push(`${name} 在 globals.css 缺失（colors.ts CHART_SERIES[${index}] = ${expected}）`)
    } else if (normalizeColor(actual) !== expected) {
      errors.push(`${name} 漂移：globals.css = ${actual}，colors.ts = ${expected}`)
    }
  })
  for (const name of cssVars.keys()) {
    const match = name.match(/^--chart-(\d+)$/)
    if (match && Number(match[1]) > chartSeries.length) {
      errors.push(`${name} 在 globals.css 存在，但 CHART_SERIES 只有 ${chartSeries.length} 个槽位`)
    }
  }

  // 2. 间距阶梯
  const cssSpace = new Map()
  for (const [name, value] of cssVars) {
    const match = name.match(/^--space-(\d+)$/)
    if (match) cssSpace.set(match[1], value)
  }
  for (const [step, expected] of space) {
    const actual = cssSpace.get(step)
    if (actual === undefined) {
      errors.push(`--space-${step} 在 globals.css 缺失（tokens.ts SPACE[${step}] = ${expected}）`)
    } else if (actual !== expected) {
      errors.push(`--space-${step} 漂移：globals.css = ${actual}，tokens.ts = ${expected}`)
    }
  }
  for (const step of cssSpace.keys()) {
    if (!space.some(([key]) => key === step)) {
      errors.push(`--space-${step} 在 globals.css 存在，但 SPACE 未定义该档位`)
    }
  }

  // 3. 白底专用次级文字
  const cssTextSecondaryOnSurface = cssVars.get('--text-secondary-on-surface')
  if (cssTextSecondaryOnSurface === undefined) {
    errors.push('--text-secondary-on-surface 在 globals.css 缺失')
  } else if (normalizeColor(cssTextSecondaryOnSurface) !== textSecondaryOnSurface) {
    errors.push(
      `--text-secondary-on-surface 漂移：globals.css = ${cssTextSecondaryOnSurface}，colors.ts = ${textSecondaryOnSurface}`,
    )
  }

  // 4. 身份层头像色板（DESIGN.md §3.9）
  avatarSeries.forEach((expected, index) => {
    const bgName = `--avatar-bg-${index + 1}`
    const bg = cssVars.get(bgName)
    if (bg === undefined) {
      errors.push(`${bgName} 在 lib/design/avatar.css 缺失（AVATAR_SERIES[${index}] = ${expected}）`)
    } else if (normalizeColor(bg) !== expected) {
      errors.push(`${bgName} 漂移：avatar.css = ${bg}，colors.ts = ${expected}`)
    }

    const fgName = `--avatar-fg-${index + 1}`
    const fg = cssVars.get(fgName)
    if (fg === undefined) {
      errors.push(`${fgName} 在 lib/design/avatar.css 缺失（AVATAR_ON = ${avatarOn}）`)
    } else if (normalizeColor(fg) !== avatarOn) {
      errors.push(`${fgName} 漂移：avatar.css = ${fg}，colors.ts AVATAR_ON = ${avatarOn}`)
    }
  })
  for (const name of cssVars.keys()) {
    const match = name.match(/^--avatar-(?:bg|fg)-(\d+)$/)
    if (match && Number(match[1]) > avatarSeries.length) {
      errors.push(`${name} 在 CSS 中存在，但 AVATAR_SERIES 只有 ${avatarSeries.length} 个槽位`)
    }
  }

  if (errors.length > 0) {
    console.error('❌ Design Token 不一致（唯一来源：src/lib/design）')
    for (const error of errors) console.error(`   - ${error}`)
    console.error('\n修正方式：以 src/lib/design/*.ts 为准改 CSS 镜像，或先改 TS 再同步 CSS。')
    process.exit(1)
  }

  console.log('✅ Design Token 一致')
  console.log(`   - 图表色板 ${chartSeries.length} 槽 ↔ --chart-1..${chartSeries.length}`)
  console.log(`   - 间距 ${space.length} 档 ↔ --space-*`)
  console.log('   - 中性文字色 textSecondaryOnSurface ↔ --text-secondary-on-surface')
  console.log(`   - 身份层头像色板 ${avatarSeries.length} 槽 ↔ --avatar-bg-*/--avatar-fg-*`)
}

try {
  main()
} catch (error) {
  console.error(`❌ 校验无法执行：${error.message}`)
  process.exit(2)
}