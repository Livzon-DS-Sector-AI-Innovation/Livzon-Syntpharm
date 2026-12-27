import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  ALLOWLIST,
  checkClientApiReadonly,
  scanSourceText,
} from '../../scripts/check-client-api-readonly.mjs'

describe('check-client-api-readonly.mjs（只读客户端目录写动词门禁）', () => {
  it('忽略单行注释、块注释与 JSDoc 中的 HTTP 写动词', () => {
    const code = `
      // POST /api/v1/energy/targets moved to actions/energy.ts
      /* PUT / PATCH / DELETE 仅作文档说明 */
      /**
       * 后端 \`POST /hazards/{id}/ai/run/{n}\` 已改为异步提交
       */
      export function readOnly() {
        return 'GET'
      }
    `
    const res = scanSourceText('src/lib/api/client/sample.ts', code, [])
    expect(res.violations).toEqual([])
  })

  it('忽略 TypeScript 类型标注与 import/export 路径中的字面量', () => {
    const code = `
      import type { Foo } from './POST'
      export type { Bar } from './DELETE'
      type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
      interface RequestSpec {
        method: 'POST' | 'DELETE'
      }
      export function describeMethod(m: 'POST' | 'GET'): HttpMethod {
        return m as 'PUT'
      }
    `
    const res = scanSourceText('src/lib/api/client/types-only.ts', code, [])
    expect(res.violations).toEqual([])
  })

  it('拦截大小写 HTTP 写动词字面量、无插值模板字面量及 apiPost/apiDelete 调用', () => {
    const code = `
      export async function writeA() {
        return fetch('/api/v1/x', { method: 'post' })
      }
      export async function writeB() {
        return fetch('/api/v1/x', { method: 'Put' })
      }
      export async function writeC() {
        return fetch('/api/v1/x', { method: \`DELETE\` })
      }
      export async function writeD() {
        return apiPost('/api/v1/x', {})
      }
      export async function writeE(client: { apiPatch: (u: string) => void }) {
        return client.apiPatch('/api/v1/x')
      }
    `
    const res = scanSourceText('src/lib/api/client/bad.ts', code, [])
    expect(res.violations.map((v) => ({ symbol: v.symbol, token: v.token, kind: v.kind }))).toEqual([
      { symbol: 'writeA', token: 'post', kind: 'verb-literal' },
      { symbol: 'writeB', token: 'Put', kind: 'verb-literal' },
      { symbol: 'writeC', token: 'DELETE', kind: 'verb-literal' },
      { symbol: 'writeD', token: 'apiPost', kind: 'write-helper-call' },
      { symbol: 'writeE', token: 'apiPatch', kind: 'write-helper-call' },
    ])
  })

  it('将局部变量赋值内的 fetch 与 new Promise 匿名回调准确归属到外层具名函数', () => {
    const code = `
      export async function uploadDocCheckFile(formData: FormData) {
        const res = await fetch('/api/v1/quality/upload', { method: 'POST', body: formData })
        return res.json()
      }

      function streamImport(path: string) {
        return new Promise((resolve) => {
          const request = new XMLHttpRequest()
          request.open('POST', path)
          resolve(request)
        })
      }

      export const arrowUpload = () => {
        const resp = fetch('/api/v1/a', { method: 'PUT' })
        return resp
      }
    `
    const allowlist = [
      {
        file: 'src/lib/api/client/mixed.ts',
        symbol: 'uploadDocCheckFile',
        category: 'permitted-exception' as const,
        reason: 'test',
      },
      {
        file: 'src/lib/api/client/mixed.ts',
        symbol: 'streamImport',
        category: 'permitted-exception' as const,
        reason: 'test',
      },
    ]

    const res = scanSourceText('src/lib/api/client/mixed.ts', code, allowlist)
    expect(res.matchedKeys).toEqual([
      'src/lib/api/client/mixed.ts#uploadDocCheckFile',
      'src/lib/api/client/mixed.ts#streamImport',
    ])
    expect(res.violations).toHaveLength(1)
    expect(res.violations[0].symbol).toBe('arrowUpload')
    expect(res.violations[0].token).toBe('PUT')
  })

  it('将模块顶层写动词归属为 <module> 并拦截', () => {
    const code = `
      const METHOD = 'POST'
      export const x = METHOD
    `
    const res = scanSourceText('src/lib/api/client/top.ts', code, [])
    expect(res.violations).toHaveLength(1)
    expect(res.violations[0].symbol).toBe('<module>')
  })

  it('在存在未命中的过期白名单条目时报告 staleAllowlist', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'client-readonly-test-'))
    try {
      const clientDir = path.join(tmpRoot, 'src/lib/api/client')
      fs.mkdirSync(clientDir, { recursive: true })
      fs.writeFileSync(
        path.join(clientDir, 'clean.ts'),
        `export function listItems() { return fetch('/api/v1/items') }\n`,
        'utf8',
      )

      const result = checkClientApiReadonly({
        rootDir: tmpRoot,
        allowlist: [
          {
            file: 'src/lib/api/client/removed.ts',
            symbol: 'oldHelper',
            category: 'permitted-exception',
            reason: 'stale entry',
          },
        ],
      })

      expect(result.violations).toEqual([])
      expect(result.staleAllowlist).toHaveLength(1)
      expect(result.staleAllowlist[0].symbol).toBe('oldHelper')
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true })
    }
  })

  it('在当前仓库真实代码树上零违规且全部白名单条目均被命中', () => {
    const result = checkClientApiReadonly()
    expect(result.scannedFiles).toBeGreaterThan(0)
    expect(result.violations).toEqual([])
    expect(result.staleAllowlist).toEqual([])
    expect(result.matchedAllowlistCount).toBe(ALLOWLIST.length)
  })
})
