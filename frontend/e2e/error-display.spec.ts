import { test, expect } from '@playwright/test'
import { displayText, formatError, normalizeError } from '../src/lib/errors/normalize'
import { isUserReadable, sanitizeTraceId } from '../src/lib/errors/copy'

/**
 * 统一异常显示：语义层纯逻辑断言。
 *
 * 这些用例不依赖后端与浏览器，专门守「异常信息不得出现编码类 / 纯英文 / 技术细节」：
 * 只要归一规则被改坏，这里立即失败。
 */
test.describe('错误归一（不上屏技术内容）', () => {
  test('SQL / 约束名不进文案', () => {
    const display = normalizeError({
      status: 400,
      detail: 'duplicate key value violates unique constraint "uq_batch_no"',
    })
    expect(display.title).toMatch(/[\u4e00-\u9fff]/)
    expect(display.description).toMatch(/[\u4e00-\u9fff]/)
    expect(display.description).not.toContain('duplicate key')
    expect(display.description).not.toContain('constraint')
    expect(display.detail).toBeUndefined()
  })

  test('纯英文异常退化为中文兜底', () => {
    const display = normalizeError(new Error('Internal Server Error: connection refused'))
    expect(display.description).toMatch(/[\u4e00-\u9fff]/)
    expect(display.description).not.toContain('connection refused')
  })

  test('错误码与 UUID 不当文案', () => {
    const display = normalizeError({ status: 500, message: 'ERR_BATCH_STATE_4090' })
    expect(display.description).toMatch(/[\u4e00-\u9fff]/)
    expect(display.description).not.toContain('ERR_')
  })

  test('堆栈与文件路径被丢弃', () => {
    const display = normalizeError({
      status: 500,
      detail: 'Traceback (most recent call last):\n  at handle (/home/app/service.py:42)',
    })
    expect(display.description).toMatch(/[\u4e00-\u9fff]/)
    expect(display.description).not.toContain('Traceback')
    expect(display.description).not.toContain('/home/')
  })

  test('可读中文业务原因保留', () => {
    const display = normalizeError({ status: 409, message: '该批次已提交，不能重复提交' })
    expect(display.detail).toBe('该批次已提交，不能重复提交')
    expect(display.title).toMatch(/[\u4e00-\u9fff]/)
  })

  test('状态码映射为固定中文类型', () => {
    expect(normalizeError({ status: 403 }).kind).toBe('forbidden')
    expect(normalizeError({ status: 401 }).kind).toBe('unauthorized')
    expect(normalizeError({ status: 404 }).kind).toBe('notFound')
    expect(normalizeError({ status: 422 }).kind).toBe('validation')
    expect(normalizeError({ status: 503 }).kind).toBe('server')
  })

  test('错误编号只接受安全字符', () => {
    expect(sanitizeTraceId('7f3c1a9e-2b4d-4f6a-9c1e-8d2b5a7c9e10')).toBe(
      '7f3c1a9e-2b4d-4f6a-9c1e-8d2b5a7c9e10',
    )
    expect(sanitizeTraceId('bad id with spaces')).toBeUndefined()
    expect(sanitizeTraceId('<script>')).toBeUndefined()
  })

  test('可读性判定拒绝纯英文', () => {
    expect(isUserReadable('产品批次已锁定')).toBe(true)
    expect(isUserReadable('Operation failed')).toBe(false)
    expect(isUserReadable('HTTP 500')).toBe(false)
  })

  test('统一 Action 失败回执（{ ok:false, error }）走同一归一', () => {
    const display = normalizeError({
      ok: false,
      error: { kind: 'validation', message: '批号不能为空', status: 422 },
    })
    expect(display.kind).toBe('validation')
    expect(display.detail).toBe('批号不能为空')
    expect(display.description).not.toContain('422')
  })

  test('重复归一不叠加标题', () => {
    const once = normalizeError({ status: 500, message: '数据库连接失败' })
    const twice = normalizeError(once)
    expect(twice.title).toBe(once.title)
    expect(displayText(twice)).toBe('服务暂时异常：数据库连接失败')
    // 正文已带「标题：」前缀时不再二次拼接
    expect(displayText({ ...once, title: '操作失败', detail: '操作失败：数据库连接失败' })).toBe(
      '操作失败：数据库连接失败',
    )
  })

  test('formatError 保留中文业务原因、丢弃英文原文', () => {
    expect(formatError(new Error('该批次已锁定，不能修改'), '保存失败')).toBe(
      '保存失败：该批次已锁定，不能修改',
    )
    const technical = formatError(new Error('duplicate key value violates unique constraint'), '保存失败')
    expect(technical).not.toContain('duplicate key')
    expect(technical).toBe('保存失败：请稍后重试；若反复出现，请联系管理员。')
  })
})

/** 页面级中文兜底：不存在的路径必须是中文 404，而不是英文错误页。 */
test('未知路径渲染中文 404', async ({ page }) => {
  await page.goto('/this-path-does-not-exist-qa', { waitUntil: 'domcontentloaded' })
  await expect(page.getByText('页面不存在').first()).toBeVisible({ timeout: 10_000 })
})