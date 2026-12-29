#!/usr/bin/env node
/**
 * API 类型重名碰撞检查（CI 门禁）
 *
 * 扫描 `src/` 下全部 `.ts` / `.tsx` 文件（涵盖 `types` / `hooks` / `lib` / `actions` /
 * `components` / `app` 等全部目录，仅跳过 `src/types/generated/` 生成目录本身），
 * 比对其中声明的类型名与 `src/types/generated/schema.ts` 中 `components["schemas"]`
 * 的生成 schema 名：
 *
 *   1. 禁止任何与生成 schema 同名的 `interface` 声明（手写复制生成形状）
 *   2. 禁止任何与生成 schema 同名的非生成 `type` 声明（如手写 `{ ... }` 对象字面量
 *      或手写字面量联合；允许直接绑定到 `components['schemas']` / `operations` /
 *      `paths` 或其本地别名的 one-line alias，见 ADR-0014）
 *   3. 禁止任何与生成对象 schema 同名的 `enum` 声明
 *
 * 无豁免清单。只读检查，不写文件。发现碰撞退出码 1，解析失败退出码 2。
 * 用法：node scripts/check-api-type-collisions.mjs
 */

import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const PROJECT_ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const SRC_DIR = join(PROJECT_ROOT, 'src')
const TYPES_DIR = join(SRC_DIR, 'types')
const GENERATED_DIR = join(TYPES_DIR, 'generated')
const SCHEMA_FILE = join(GENERATED_DIR, 'schema.ts')
const SCAN_DIRS = [SRC_DIR]

/**
 * 从 `src/types/generated/schema.ts` 解析 `components["schemas"]` 下的所有顶层 schema 名称。
 * 同时记录哪些 schema 是对象定义（`Name: {`），用于区分运行时枚举与对象契约。
 */
function parseGeneratedSchemas(source) {
  const blockMatch = source.match(/export interface components \{[\s\S]*?\n    schemas: \{([\s\S]*?)\n    \};/)
  if (!blockMatch) {
    throw new Error('无法在 src/types/generated/schema.ts 中定位 components["schemas"] 块')
  }

  const allSchemas = new Set()
  const objectSchemas = new Set()
  const lines = blockMatch[1].split('\n')

  for (const line of lines) {
    const match = line.match(/^        "?([A-Za-z_][A-Za-z0-9_]*)"?\s*:\s*(.*)$/)
    if (!match) continue
    const [, name, rhs] = match
    allSchemas.add(name)
    if (rhs.trim().startsWith('{')) {
      objectSchemas.add(name)
    }
  }

  if (allSchemas.size === 0) {
    throw new Error('components["schemas"] 中未解析到任何 schema 定义')
  }

  return { allSchemas, objectSchemas }
}

/** 递归收集 src/types 下所有待检查文件（排除 generated/ 目录）。 */
function collectTypeFiles(dir) {
  const results = []
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const fullPath = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (fullPath === GENERATED_DIR) continue
      results.push(...collectTypeFiles(fullPath))
    } else if (entry.isFile() && (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx'))) {
      results.push(fullPath)
    }
  }
  return results
}

/**
 * 去除 // 与 /* ... *\/ 注释，同时保留换行符以保持行号精确一致。
 */
function stripCommentsPreserveLines(source) {
  let out = ''
  let i = 0
  const n = source.length
  let inSingle = false
  let inDouble = false
  let inTemplate = false

  while (i < n) {
    const ch = source[i]
    const next = source[i + 1]

    if (!inSingle && !inDouble && !inTemplate) {
      if (ch === '/' && next === '/') {
        while (i < n && source[i] !== '\n') i++
        continue
      }
      if (ch === '/' && next === '*') {
        i += 2
        while (i < n && !(source[i] === '*' && source[i + 1] === '/')) {
          if (source[i] === '\n') out += '\n'
          i++
        }
        i += 2
        continue
      }
    }

    if (ch === '\\' && (inSingle || inDouble || inTemplate)) {
      out += ch + (next ?? '')
      i += 2
      continue
    }

    if (ch === "'" && !inDouble && !inTemplate) inSingle = !inSingle
    else if (ch === '"' && !inSingle && !inTemplate) inDouble = !inDouble
    else if (ch === '`' && !inSingle && !inDouble) inTemplate = !inTemplate

    out += ch
    i++
  }

  return out
}

const GENERATED_IMPORT_SOURCE_RE =
  /(?:@\/types\/generated\/schema|\.\.?\/generated\/schema|\.\/schema|\.\/contracts|\.\/generated-bridge)['"]\s*;?$/

/**
 * 收集文件内来源于生成契约的本地标识符（import type ... from generated/schema 等，
 * 以及本地通过 components['schemas'] / operations / paths 定义的中间类型别名）。
 */
function collectGeneratedBindings(cleanedSource) {
  const bindings = new Set(['components', 'operations', 'paths'])

  // 1. 解析多行/单行 import { ... } from '<generated-source>'
  const importRe = /import\s+(?:type\s+)?\{([\s\S]*?)\}\s+from\s+(['"][^'"]+['"])/g
  let m
  while ((m = importRe.exec(cleanedSource)) !== null) {
    const [, specifiers, fromClause] = m
    if (!GENERATED_IMPORT_SOURCE_RE.test(fromClause)) continue
    for (const part of specifiers.split(',')) {
      const trimmed = part.trim()
      if (!trimmed) continue
      const asMatch = trimmed.match(/\bas\s+([A-Za-z_][A-Za-z0-9_]*)$/)
      const ident = asMatch ? asMatch[1] : trimmed.replace(/^type\s+/, '').trim()
      if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(ident)) {
        bindings.add(ident)
      }
    }
  }

  return bindings
}

const DIRECT_GENERATED_REF_RE = /\b(?:components\s*\[\s*['"]schemas['"]\s*\]|operations\s*\[|paths\s*\[|Schemas\s*\[)/

/**
 * 提取从第 startIdx 行开始的 `type Name = ...` 完整右值表达式（支持跨多行）。
 */
function extractTypeRhs(lines, startIdx) {
  const firstLine = lines[startIdx]
  const eqPos = firstLine.indexOf('=')
  const chunks = [firstLine.slice(eqPos + 1)]

  for (let i = startIdx + 1; i < lines.length; i++) {
    const line = lines[i]
    // 遇到下一个顶层声明或空行后跟着新声明时停止
    if (/^(?:export\s+)?(?:interface|type|enum|const|let|var|function|class|import|declare)\b/.test(line)) {
      break
    }
    chunks.push(line)
  }

  return chunks.join('\n').trim()
}

function referencesGenerated(expr, generatedBindings) {
  if (DIRECT_GENERATED_REF_RE.test(expr)) return true

  for (const ident of generatedBindings) {
    if (ident === 'components' || ident === 'operations' || ident === 'paths') continue
    const identRe = new RegExp(`\\b${ident}\\b`)
    if (identRe.test(expr)) return true
  }

  return false
}

/**
 * 提取 `Omit<Base, 'k1' | 'k2'> & { ... }` 中被 Omit 的键集合，以及右侧对象字面量顶层声明的键集合。
 * 仅当覆写键全部属于被 Omit 的键（纯粹收窄字段类型而非凭空新增契约外字段）时才视为合规别名。
 */
function isValidOmitNarrowing(rhs, generatedBindings) {
  const m = rhs.match(/^\s*Omit\s*<\s*([^,]+?)\s*,\s*([^>]+?)\s*>\s*&\s*\{([\s\S]*)\}\s*;?\s*$/)
  if (!m) return false
  const [, baseExpr, omittedExpr, body] = m
  if (!referencesGenerated(baseExpr, generatedBindings)) return false

  const omittedKeys = new Set()
  for (const km of omittedExpr.matchAll(/['"]([A-Za-z_][A-Za-z0-9_]*)['"]/g)) {
    omittedKeys.add(km[1])
  }
  if (omittedKeys.size === 0) return false

  // 逐字符跟踪花括号深度，仅检查对象字面量顶层的属性名
  let depth = 0
  let cur = ''
  const topLines = []
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]
    if (ch === '{' || ch === '(' || ch === '[') {
      depth++
      cur += ch
    } else if (ch === '}' || ch === ')' || ch === ']') {
      depth = Math.max(0, depth - 1)
      cur += ch
    } else if ((ch === '\n' || ch === ';') && depth === 0) {
      topLines.push(cur)
      cur = ''
    } else {
      cur += ch
    }
  }
  if (cur.trim()) topLines.push(cur)

  let foundProp = false
  for (const rawLine of topLines) {
    const line = rawLine.trim()
    if (!line) continue
    const pm = line.match(/^(?:readonly\s+)?['"]?([A-Za-z_][A-Za-z0-9_]*)['"]?\s*\??\s*:/)
    if (!pm) return false
    foundProp = true
    if (!omittedKeys.has(pm[1])) return false
  }

  return foundProp
}

const ALLOWED_UTILITY_WRAPPERS = new Set([
  'Partial',
  'Required',
  'Readonly',
  'Pick',
  'Omit',
  'NonNullable',
  'Awaited',
  'Array',
  'Exclude',
  'Extract',
  'ReturnType',
  'Parameters',
  'Record',
  'Req',
  'PaginatedResponse',
])

function stripOuterParens(expr) {
  let s = expr.trim().replace(/;$/, '').trim()
  while (s.startsWith('(') && s.endsWith(')')) {
    let depth = 0
    let wrapsWhole = true
    for (let i = 0; i < s.length - 1; i++) {
      if (s[i] === '(') depth++
      else if (s[i] === ')') depth--
      if (depth === 0) {
        wrapsWhole = false
        break
      }
    }
    if (!wrapsWhole) break
    s = s.slice(1, -1).trim()
  }
  return s
}

/**
 * 校验表达式是否为纯生成类型表达式（不含手写交叉字段、不含非白名单自定义包装）：
 * - 直接索引：`components['schemas']['X']` / `operations[...]` / `paths[...]` / `Schemas['X']`（可带后缀索引 `[...]` 或 `[]`）
 * - 已登记为生成别名的本地标识符（可带后缀索引或 `[]`）
 * - 白名单工具泛型包裹：`Partial<G>` / `Pick<G, ...>` / `Omit<G, ...>` / `NonNullable<G>` / `Req<G>` 等（首参必须是纯生成表达式）
 */
function isPureGeneratedExpr(rawExpr, generatedBindings) {
  const expr = stripOuterParens(rawExpr)
  if (!expr || expr.startsWith('{')) return false

  // 禁止顶层交叉类型 `&`（Omit 收窄已在 isGeneratedTypeAlias 单独放行）
  let depth = 0
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i]
    if (ch === '<' || ch === '(' || ch === '[' || ch === '{') depth++
    else if (ch === '>' || ch === ')' || ch === ']' || ch === '}') depth = Math.max(0, depth - 1)
    else if (ch === '&' && depth === 0) return false
  }

  // 直接生成索引表达式（如 components['schemas']['X']、operations[...]['parameters']['query']、Schemas['X']['field']）
  if (/^(?:components\s*\[\s*['"]schemas['"]\s*\]|operations\s*\[|paths\s*\[|Schemas\s*\[)/.test(expr)) {
    return true
  }

  // 纯标识符（可带索引/数组后缀，如 FooResponse['items'][number]）
  const identMatch = expr.match(/^([A-Za-z_][A-Za-z0-9_]*)(?:\s*\[[\s\S]*\])*$/)
  if (identMatch) {
    const ident = identMatch[1]
    return ident !== 'components' && ident !== 'operations' && ident !== 'paths' && generatedBindings.has(ident)
  }

  // 白名单工具泛型：Wrapper<FirstArg, ...>
  const wrapperMatch = expr.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*<([\s\S]+)>\s*(?:\[\s*\])*$/)
  if (wrapperMatch) {
    const [, wrapperName, inner] = wrapperMatch
    if (!ALLOWED_UTILITY_WRAPPERS.has(wrapperName)) return false
    // 提取第一个顶层类型参数
    let argDepth = 0
    let firstArg = inner
    for (let i = 0; i < inner.length; i++) {
      const ch = inner[i]
      if (ch === '<' || ch === '(' || ch === '[' || ch === '{') argDepth++
      else if (ch === '>' || ch === ')' || ch === ']' || ch === '}') argDepth = Math.max(0, argDepth - 1)
      else if (ch === ',' && argDepth === 0) {
        firstArg = inner.slice(0, i)
        break
      }
    }
    return isPureGeneratedExpr(firstArg, generatedBindings)
  }

  return false
}

function isGeneratedTypeAlias(rhs, generatedBindings) {
  const expr = stripOuterParens(rhs)
  // 直接手写对象字面量 `{ ... }` 绝不允许冒充生成 schema 别名
  if (expr.startsWith('{')) return false

  // 含 `& { ... }` 时，仅允许对生成类型的显式 `Omit<Generated, K> & { ... }` 且覆写键必须 ⊆ K；
  // 禁止 `Generated & { extra }` 或 `Other<Generated> & { handmade }` 夹带契约外字段
  if (/&\s*\{/.test(expr)) {
    return isValidOmitNarrowing(expr, generatedBindings)
  }

  // 其余情况只允许纯生成引用或白名单工具泛型包装，禁止 `Generated & HandType` 或 `Other<Generated>`
  return isPureGeneratedExpr(expr, generatedBindings)
}

function checkFile(filePath, allSchemas, objectSchemas) {
  const raw = readFileSync(filePath, 'utf8')
  const cleaned = stripCommentsPreserveLines(raw)
  const lines = cleaned.split('\n')
  const relPath = relative(PROJECT_ROOT, filePath)
  const bindings = collectGeneratedBindings(cleaned)

  // 第一遍：收集文件内直接绑定生成类型的本地 `type Alias = ...`（如 `type GeneratedMenuConfig = components['schemas']['MenuConfigData']`）
  for (let i = 0; i < lines.length; i++) {
    const tm = lines[i].match(/^\s*(?:export\s+)?type\s+([A-Za-z_][A-Za-z0-9_]*)\s*=/)
    if (!tm) continue
    const rhs = extractTypeRhs(lines, i)
    if (isGeneratedTypeAlias(rhs, bindings)) {
      bindings.add(tm[1])
    }
  }

  const violations = []

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const lineNo = i + 1

    const ifaceMatch = line.match(/^\s*(?:export\s+)?interface\s+([A-Za-z_][A-Za-z0-9_]*)\b/)
    if (ifaceMatch && allSchemas.has(ifaceMatch[1])) {
      violations.push({
        file: relPath,
        line: lineNo,
        kind: 'interface',
        name: ifaceMatch[1],
        reason: '与 OpenAPI 生成 schema 同名的手写 interface（必须改为对 @/types/generated/schema 的一行 alias）',
      })
      continue
    }

    const enumMatch = line.match(/^\s*(?:export\s+)?enum\s+([A-Za-z_][A-Za-z0-9_]*)\b/)
    if (enumMatch && objectSchemas.has(enumMatch[1])) {
      violations.push({
        file: relPath,
        line: lineNo,
        kind: 'enum',
        name: enumMatch[1],
        reason: '与 OpenAPI 生成对象 schema 同名的手写 enum',
      })
      continue
    }

    const typeMatch = line.match(/^\s*(?:export\s+)?type\s+([A-Za-z_][A-Za-z0-9_]*)\s*=/)
    if (typeMatch && allSchemas.has(typeMatch[1])) {
      const rhs = extractTypeRhs(lines, i)
      if (!isGeneratedTypeAlias(rhs, bindings)) {
        violations.push({
          file: relPath,
          line: lineNo,
          kind: 'type',
          name: typeMatch[1],
          reason: '与 OpenAPI 生成 schema 同名但未绑定到 @/types/generated/schema 的手写 type',
        })
      }
    }
  }

  return violations
}

function main() {
  let schemaSource
  try {
    schemaSource = readFileSync(SCHEMA_FILE, 'utf8')
  } catch (err) {
    console.error(`❌ 无法读取生成类型文件 ${relative(PROJECT_ROOT, SCHEMA_FILE)}: ${err.message}`)
    process.exit(2)
  }

  let allSchemas
  let objectSchemas
  try {
    ;({ allSchemas, objectSchemas } = parseGeneratedSchemas(schemaSource))
  } catch (err) {
    console.error(`❌ 解析生成 schema 失败: ${err.message}`)
    process.exit(2)
  }

  const files = SCAN_DIRS.flatMap((dir) => collectTypeFiles(dir))
  const violations = []
  for (const file of files) {
    violations.push(...checkFile(file, allSchemas, objectSchemas))
  }

  if (violations.length > 0) {
    console.error(`❌ 发现 ${violations.length} 处手写类型与 OpenAPI Generated Types 重名碰撞：\n`)
    for (const v of violations) {
      console.error(`  ${v.file}:${v.line}  [${v.kind} ${v.name}]  ${v.reason}`)
    }
    console.error(
      '\n修复方式：改用 `export type <Name> = components["schemas"]["<Name>"]`（见 docs/adr/0014-frontend-api-type-alias-layer.md）或为纯 UI 类型起不碰撞的名称。',
    )
    process.exit(1)
  }

  console.log(`✓ API type name-collision check passed (${files.length} files scanned against ${allSchemas.size} generated schemas, 0 collisions)`)
}

main()
