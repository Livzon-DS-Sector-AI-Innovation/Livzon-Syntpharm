#!/usr/bin/env node
/**
 * 只读客户端 API 目录写动词门禁（src/lib/api/client/）。
 *
 * 规则来源：`frontend/AGENTS.md`「写操作必须用 Server Actions」
 * - 所有写操作（POST/PUT/PATCH/DELETE）必须写在 `src/actions/`（Server Actions），
 *   禁止在只读目录 `src/lib/api/client/` 中直接出现 HTTP 写动词字面量或写封装调用。
 * - 仅符合指南明文例外（流式响应 SSE / 上传进度追踪）的实现允许按 `{ file, symbol }`
 *   显式登记在下方 ALLOWLIST 中；新增条目须经代码审查，过期条目会触发 CI 报错要求清理。
 *
 * 已知边界说明：
 * - 本门禁聚焦 `src/lib/api/client/` 内的 HTTP 写动词字面量（POST/PUT/PATCH/DELETE）
 *   及 `apiPost`/`apiPut`/`apiPatch`/`apiDelete` 调用。
 * - 目录外 `src/lib/api/client.ts` 的 `apiUpload` 及其在 `docx-translator.ts`（2 处）与
 *   `qc-report.ts`（5 处）中的存量调用属于历史上传封装，暂不在本次门禁阻断范围内，待后续独立议题治理。
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const FRONTEND_ROOT = path.resolve(__dirname, '..')
const CLIENT_API_REL_DIR = 'src/lib/api/client'

const SCANNED_EXTENSIONS = new Set(['.ts', '.tsx', '.mts', '.js', '.mjs'])
const FORBIDDEN_VERBS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])
const FORBIDDEN_CALLS = new Set(['apiPost', 'apiPut', 'apiPatch', 'apiDelete'])

/**
 * @typedef {object} AllowlistEntry
 * @property {string} file - 相对 frontend/ 的 POSIX 路径（如 `src/lib/api/client/ppt-video-upload.ts`）
 * @property {string} symbol - 宿主具名函数/方法/变量名
 * @property {'permitted-exception' | 'legacy-followup'} category - 例外类别
 * @property {string} reason - 审查依据与跟踪说明
 */

/**
 * @typedef {object} ReadonlyViolation
 * @property {string} file
 * @property {number} line
 * @property {number} column
 * @property {string} token
 * @property {'verb-literal' | 'write-helper-call'} kind
 * @property {string} symbol
 */

/**
 * 显式白名单：每新增一项须经代码审查；条目失效或已迁出时会因过期自检失败而被要求清理。
 * @type {readonly AllowlistEntry[]}
 */
export const ALLOWLIST = [
  {
    file: 'src/lib/api/client/ppt-video-upload.ts',
    symbol: 'uploadPptVideoProject',
    category: 'permitted-exception',
    reason: '上传进度追踪（xhr.upload.onprogress + abort），符合 frontend/AGENTS.md「写操作必须用 Server Actions」例外条款',
  },
  {
    file: 'src/lib/api/client/qc-report.ts',
    symbol: 'streamImport',
    category: 'permitted-exception',
    reason: '上传进度追踪 + SSE 增量流式读取（request.upload.onprogress），符合 frontend/AGENTS.md「写操作必须用 Server Actions」例外条款',
  },
  {
    file: 'src/lib/api/client/quality-doc-check.ts',
    symbol: 'uploadDocCheckFile',
    category: 'legacy-followup',
    reason: '历史遗留 multipart 上传，待后续独立 issue 核查 bodySizeLimit 后迁至 actions/quality.ts',
  },
]

/**
 * @param {string} filePath
 * @returns {string}
 */
function toPosixPath(filePath) {
  return filePath.split(path.sep).join('/')
}

/**
 * @param {string} file
 * @param {string} symbol
 * @returns {string}
 */
function allowlistKey(file, symbol) {
  return `${file}#${symbol}`
}

/**
 * 沿 AST 父链向上查找最近一层具名函数宿主（跳过匿名箭头函数与普通局部变量声明）。
 * @param {ts.Node} node
 * @returns {string}
 */
export function findEnclosingNamedSymbol(node) {
  /** @type {ts.Node | undefined} */
  let cur = node.parent
  while (cur) {
    if (ts.isFunctionDeclaration(cur) && cur.name) {
      return cur.name.text
    }
    if (ts.isMethodDeclaration(cur) && ts.isIdentifier(cur.name)) {
      return cur.name.text
    }
    if (ts.isFunctionExpression(cur) && cur.name) {
      return cur.name.text
    }
    if (
      ts.isVariableDeclaration(cur) &&
      ts.isIdentifier(cur.name) &&
      cur.initializer &&
      (ts.isArrowFunction(cur.initializer) || ts.isFunctionExpression(cur.initializer))
    ) {
      return cur.name.text
    }
    cur = cur.parent
  }
  return '<module>'
}

/**
 * 扫描单个源文件的 AST，返回未授权违规列表与命中的白名单键集合。
 * @param {string} relPath - 相对 frontend/ 的 POSIX 文件路径
 * @param {string} sourceText
 * @param {readonly AllowlistEntry[]} [allowlist]
 * @returns {{ violations: ReadonlyViolation[], matchedKeys: string[] }}
 */
export function scanSourceText(relPath, sourceText, allowlist = ALLOWLIST) {
  const normalizedPath = toPosixPath(relPath)
  const allowSet = new Set(allowlist.map((entry) => allowlistKey(entry.file, entry.symbol)))
  /** @type {Set<string>} */
  const matchedKeys = new Set()
  /** @type {ReadonlyViolation[]} */
  const violations = []

  const sourceFile = ts.createSourceFile(
    normalizedPath,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
  )

  /**
   * @param {ts.Node} node
   * @param {string} token
   * @param {'verb-literal' | 'write-helper-call'} kind
   */
  const recordHit = (node, token, kind) => {
    const symbol = findEnclosingNamedSymbol(node)
    const key = allowlistKey(normalizedPath, symbol)
    if (allowSet.has(key)) {
      matchedKeys.add(key)
      return
    }
    const { line, character } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile))
    violations.push({
      file: normalizedPath,
      line: line + 1,
      column: character + 1,
      token,
      kind,
      symbol,
    })
  }

  /** @param {ts.Node} node */
  const visit = (node) => {
    if (
      ts.isTypeNode(node) ||
      ts.isTypeAliasDeclaration(node) ||
      ts.isInterfaceDeclaration(node) ||
      ts.isImportDeclaration(node) ||
      ts.isExportDeclaration(node)
    ) {
      return
    }

    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      const normalized = node.text.trim().toUpperCase()
      if (FORBIDDEN_VERBS.has(normalized)) {
        recordHit(node, node.text, 'verb-literal')
      }
    } else if (ts.isCallExpression(node)) {
      if (ts.isIdentifier(node.expression) && FORBIDDEN_CALLS.has(node.expression.text)) {
        recordHit(node.expression, node.expression.text, 'write-helper-call')
      } else if (
        ts.isPropertyAccessExpression(node.expression) &&
        FORBIDDEN_CALLS.has(node.expression.name.text)
      ) {
        recordHit(node.expression.name, node.expression.name.text, 'write-helper-call')
      }
    }

    ts.forEachChild(node, visit)
  }

  visit(sourceFile)
  return { violations, matchedKeys: Array.from(matchedKeys) }
}

/**
 * 递归收集目录下待扫描源码文件（排除 .d.ts），按字典序稳定排序。
 * @param {string} dir
 * @returns {string[]}
 */
function collectSourceFiles(dir) {
  if (!fs.existsSync(dir)) return []
  /** @type {string[]} */
  const results = []
  const entries = fs.readdirSync(dir, { withFileTypes: true })
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      results.push(...collectSourceFiles(fullPath))
    } else if (entry.isFile()) {
      if (entry.name.endsWith('.d.ts')) continue
      if (SCANNED_EXTENSIONS.has(path.extname(entry.name))) {
        results.push(fullPath)
      }
    }
  }
  return results.sort((a, b) => toPosixPath(a).localeCompare(toPosixPath(b)))
}

/**
 * 扫描指定 frontend 根目录下的 `src/lib/api/client/` 并执行过期白名单自检。
 * @param {{ rootDir?: string, allowlist?: readonly AllowlistEntry[] }} [options]
 * @returns {{
 *   scannedFiles: number,
 *   violations: ReadonlyViolation[],
 *   staleAllowlist: AllowlistEntry[],
 *   matchedAllowlistCount: number,
 * }}
 */
export function checkClientApiReadonly(options = {}) {
  const rootDir = options.rootDir ?? FRONTEND_ROOT
  const allowlist = options.allowlist ?? ALLOWLIST
  const clientDir = path.join(rootDir, CLIENT_API_REL_DIR)
  const files = collectSourceFiles(clientDir)

  /** @type {ReadonlyViolation[]} */
  const violations = []
  /** @type {Set<string>} */
  const allMatched = new Set()

  for (const absPath of files) {
    const relPath = toPosixPath(path.relative(rootDir, absPath))
    const content = fs.readFileSync(absPath, 'utf8')
    const res = scanSourceText(relPath, content, allowlist)
    violations.push(...res.violations)
    for (const key of res.matchedKeys) {
      allMatched.add(key)
    }
  }

  const staleAllowlist = allowlist.filter(
    (entry) => !allMatched.has(allowlistKey(entry.file, entry.symbol)),
  )

  return {
    scannedFiles: files.length,
    violations,
    staleAllowlist,
    matchedAllowlistCount: allMatched.size,
  }
}

function main() {
  const result = checkClientApiReadonly()

  if (result.violations.length > 0) {
    console.error('❌ 只读客户端目录 src/lib/api/client/ 发现未授权的 HTTP 写动词或写封装调用：\n')
    for (const v of result.violations) {
      const label = v.kind === 'verb-literal' ? `HTTP 写动词字面量 "${v.token}"` : `写封装调用 ${v.token}()`
      console.error(`  - ${v.file}:${v.line}:${v.column} [${v.symbol}] -> ${label}`)
    }
    console.error('')
    console.error('书面规则：参见 frontend/AGENTS.md「写操作必须用 Server Actions」——')
    console.error('  所有 POST/PUT/PATCH/DELETE 写操作必须写在 src/actions/<模块>.ts（Server Actions），')
    console.error('  禁止放在只读目录 src/lib/api/client/。')
    console.error('例外政策：仅当场景属于指南明文许可的流式响应（SSE）或上传进度追踪时，')
    console.error('  允许在 frontend/scripts/check-client-api-readonly.mjs 的 ALLOWLIST 中提交一行经审查的具名条目。')
    process.exit(1)
  }

  if (result.staleAllowlist.length > 0) {
    console.error('❌ ALLOWLIST 中存在已失效的过期白名单条目（本次扫描未命中，请及时清理）：\n')
    for (const entry of result.staleAllowlist) {
      console.error(`  - ${entry.file}#${entry.symbol} (${entry.category}): ${entry.reason}`)
    }
    console.error('')
    console.error('请从 frontend/scripts/check-client-api-readonly.mjs 的 ALLOWLIST 中移除已迁出或改名的条目。')
    process.exit(1)
  }

  console.log(
    `✓ Client API 只读门禁通过：已扫描 ${result.scannedFiles} 个文件，0 处未授权写动词，白名单命中 ${result.matchedAllowlistCount}/${ALLOWLIST.length} 项。`,
  )
}

const isMainModule =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isMainModule) {
  main()
}
