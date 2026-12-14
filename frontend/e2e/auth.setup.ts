import { chromium, expect } from '@playwright/test'
import path from 'path'
import fs from 'fs'

import { BACKEND_ORIGIN, FRONTEND_ORIGIN } from '../playwright.config'

const authFile = path.join(__dirname, '.auth', 'storageState.json')

async function saveStorageState(context: import('@playwright/test').BrowserContext) {
  const dir = path.dirname(authFile)
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true })
  }
  await context.storageState({ path: authFile })
}

async function globalSetup(config: { projects?: Array<{ use?: { baseURL?: string } }> }) {
  const baseURL = config.projects?.[0]?.use?.baseURL || FRONTEND_ORIGIN
  const apiURL = BACKEND_ORIGIN
  const e2eSecret = process.env.E2E_AUTH_SECRET || 'e2e-test-secret'
  
  const browser = await chromium.launch()
  const context = await browser.newContext()
  const page = await context.newPage()
  
  try {
    const injectedToken = process.env.E2E_AUTH_TOKEN?.trim()
    if (injectedToken) {
      // dev 栈的 APP_ENV 不是 test/e2e，test-login 会返回 404；此时允许直接注入已有令牌。
      // 只写登录态、跳过能源造数：造数是能源用例自己的前置，不该把整套 E2E 绑在测试后端上。
      await context.addCookies([{
        name: 'auth_token',
        value: injectedToken,
        domain: new URL(baseURL).hostname,
        path: '/'
      }])
      await saveStorageState(context)
      console.log('已使用 E2E_AUTH_TOKEN 注入登录态，跳过 test-login 与能源造数')
      return
    }

    // 使用 test-login 端点获取 token
    const loginResponse = await page.request.post(`${apiURL}/api/v1/identity/auth/test-login`, {
      headers: {
        'X-E2E-Secret': e2eSecret
      }
    })
    
    if (!loginResponse.ok()) {
      const errorText = await loginResponse.text()
      console.error(`Login failed: ${loginResponse.status()} ${loginResponse.statusText()}`)
      console.error(`Response body: ${errorText}`)
      throw new Error(`Login failed with status ${loginResponse.status()}`)
    }
    
    const { token } = await loginResponse.json()
    expect(token).toBeTruthy()
    
    // 设置认证状态
    await context.addCookies([{
      name: 'auth_token',
      value: token,
      domain: new URL(baseURL).hostname,
      path: '/'
    }])
    
    // 创建测试车间
    const workshopResponse = await page.request.post(`${apiURL}/api/v1/energy/workshops`, {
      headers: {
        'Authorization': `Bearer ${token}`
      },
      data: {
        // AI 分析页的车间列表按 production_only 过滤，只认 models.PRODUCTION_WORKSHOPS 里的名字，
        // 自定义名字会让下拉框恒为「暂无数据」，TC1 选不到车间。
        name: '101车间',
        code: 'E2E-001',
        location: '测试地点',
        is_active: true,
        category: 'workshop'
      }
    })
    
    // 严格验证车间可用：干净库上创建成功；重复运行时 409 表示已存在，回查它的 id。
    let workshop: { code: number; data: { id: string } }
    if (workshopResponse.status() === 409) {
      const existingResponse = await page.request.get(`${apiURL}/api/v1/energy/workshops?category=workshop`, {
        headers: { 'Authorization': `Bearer ${token}` },
      })
      expect(existingResponse.ok()).toBe(true)
      const existingData = await existingResponse.json()
      const items = existingData.data?.items || existingData.items || existingData.data || []
      const existing = items.find((w: { code?: string }) => w.code === 'E2E-001')
      workshop = { code: 200, data: { id: String(existing?.id ?? '') } }
    } else {
      if (!workshopResponse.ok()) {
        const errorText = await workshopResponse.text()
        throw new Error(`Failed to create workshop: ${workshopResponse.status()} ${errorText}`)
      }
      workshop = await workshopResponse.json()
    }

    expect(workshop.code).toBe(200)
    expect(workshop.data.id).toBeTruthy()
    
    // 验证车间可以被查询到
    const listResponse = await page.request.get(`${apiURL}/api/v1/energy/workshops?category=workshop`, {
      headers: {
        'Authorization': `Bearer ${token}`
      }
    })
    
    if (!listResponse.ok()) {
      const errorText = await listResponse.text()
      console.error(`List workshops failed: ${listResponse.status()} ${listResponse.statusText()}`)
      console.error(`Response body: ${errorText}`)
      throw new Error(`List workshops failed with status ${listResponse.status()}`)
    }
    
    const listData = await listResponse.json()
    console.log('Workshop list response:', JSON.stringify(listData, null, 2))
    expect(listData.code).toBe(200)
    
    // Check if items exist and have length
    const items = listData.data?.items || listData.items || listData.data || []
    expect(Array.isArray(items)).toBe(true)
    expect(items.length).toBeGreaterThan(0)
    
    // 创建测试能耗数据（用于能源单耗分析测试）
    const energyDataResponse = await page.request.post(`${apiURL}/api/v1/energy/monthly/batch`, {
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      data: {
        records: [
          {
            workshop_id: workshop.data.id,
            energy_type: 'electricity',
            record_date: '2026-01-15',
            value: 50000,
            unit: 'kWh',
            source: 'manual',
            remark: 'E2E test data'
          }
        ]
      }
    })
    
    // 409 = 该记录已存在（重复运行时正常），等价于造数完成；其余状态码仍视为失败。
    if (!energyDataResponse.ok() && energyDataResponse.status() !== 409) {
      const errorText = await energyDataResponse.text()
      console.error(`Failed to create energy data: ${energyDataResponse.status()} ${errorText}`)
      throw new Error(`Failed to create energy data: ${energyDataResponse.status()}`)
    }
    
    console.log('Energy data created successfully')

    // 为 production「车间 → 产品 → 台账」下钻用例准备一条车间产品。
    // 重复创建可能失败（同名/同车间已存在），不影响用例，故只记录不抛错。
    const productSeedResponse = await page.request.post(`${apiURL}/api/v1/production/products`, {
      headers: { 'Authorization': `Bearer ${token}` },
      data: {
        workshop: '101车间',
        name: 'E2E 验证产品',
        description: 'E2E 动态下钻用例所需',
      },
    })
    if (!productSeedResponse.ok()) {
      console.log(`Workshop product seed skipped: ${productSeedResponse.status()}`)
    }

    // 保存认证状态
    await saveStorageState(context)
  } finally {
    await browser.close()
  }
}

export default globalSetup
