import { http, HttpResponse, type HttpHandler } from 'msw'
import type { Regulation, RegulationListResponse } from '@/lib/api/client/administration/regulation'
import type { RequestRecorder } from '../../utils/typed-msw'

/**
 * 行政模块（administration）MSW handlers。
 *
 * 注：`backend/app/modules/administration/api.py` 目前仅注册模块根路由，
 * gift-inventories / gift-requisitions / regulations / vehicles 子路由尚未导出到
 * OpenAPI（`@/types/generated/schema`）。此处按前端契约构造标准 API Response Envelope
 * (`{ code, message, data, meta }`)；待后端接口上线并导出 OpenAPI 后再替换为 `mockTypedGet`。
 */

export interface GiftInventoryFixture {
  id: string
  name: string
  specification?: string
  unit: string
  opening_stock: number
  incoming_qty?: number
  closing_stock: number
  unit_price?: number
  total_amount?: number
  status: string
  remarks?: string
}

export interface GiftRequisitionFixture {
  id: string
  seq_no?: number
  department: string
  item_name: string
  unit_price?: number
  quantity: number
  total_amount?: number
  recipient: string
  requisition_date: string
  remarks?: string
}

export interface VehicleFixture {
  id: string
  plate_number: string
  brand?: string
  model?: string
  color?: string
  mileage?: number
  status: string
  owner_department?: string
  photo_data?: string
  photo_type?: string
}

export function buildGiftInventory(overrides?: Partial<GiftInventoryFixture>): GiftInventoryFixture {
  return {
    id: 'gift-inv-1',
    name: '商务保温杯',
    specification: '500ml 礼盒装',
    unit: '个',
    opening_stock: 40,
    incoming_qty: 20,
    closing_stock: 52,
    unit_price: 88.5,
    total_amount: 4602,
    status: '可用',
    ...overrides,
  }
}

export function buildGiftRequisition(overrides?: Partial<GiftRequisitionFixture>): GiftRequisitionFixture {
  return {
    id: 'gift-req-1',
    seq_no: 1,
    department: '研发中心',
    item_name: '定制笔记本礼盒',
    unit_price: 45,
    quantity: 6,
    total_amount: 270,
    recipient: '周行政',
    requisition_date: '2026-12-10',
    remarks: '客户来访接待',
    ...overrides,
  }
}

export function buildRegulation(overrides?: Partial<Regulation>): Regulation {
  return {
    id: 'reg-1',
    title: '员工差旅报销管理制度',
    category: '行政',
    version: '2026版',
    content: '本制度规定公司员工因公出差的交通、住宿及补助标准。',
    file_name: '差旅报销制度.pdf',
    file_type: 'application/pdf',
    file_data: null,
    remarks: null,
    created_at: '2026-12-01T08:00:00Z',
    updated_at: '2026-12-10T08:00:00Z',
    ...overrides,
  }
}

export function buildVehicle(overrides?: Partial<VehicleFixture>): VehicleFixture {
  return {
    id: 'veh-1',
    plate_number: '粤C·88612',
    brand: '丰田',
    model: '凯美瑞',
    color: '珍珠白',
    mileage: 32500,
    status: '可用',
    owner_department: '行政部',
    ...overrides,
  }
}

export interface AdministrationHandlerOptions {
  giftInventories?: GiftInventoryFixture[]
  giftRequisitions?: GiftRequisitionFixture[]
  regulations?: Regulation[]
  vehicles?: VehicleFixture[]
}

function recordRequest(recorder: RequestRecorder | undefined, request: Request): URL {
  const url = new URL(request.url)
  recorder?.requests.push({
    method: request.method,
    pathname: url.pathname,
    searchParams: url.searchParams,
  })
  return url
}

export function createAdministrationHandlers(
  recorder?: RequestRecorder,
  options: AdministrationHandlerOptions = {},
): HttpHandler[] {
  const giftInventories = options.giftInventories ?? [buildGiftInventory()]
  const giftRequisitions = options.giftRequisitions ?? [buildGiftRequisition()]
  const regulations = options.regulations ?? [buildRegulation()]
  const vehicles = options.vehicles ?? [buildVehicle()]

  return [
    http.get('*/api/v1/administration/gift-inventories', ({ request }) => {
      const url = recordRequest(recorder, request)
      const page = Number(url.searchParams.get('page') ?? 1)
      const pageSize = Number(url.searchParams.get('page_size') ?? 20)
      return HttpResponse.json(
        {
          code: 200,
          message: 'success',
          data: giftInventories,
          meta: { page, page_size: pageSize, total: giftInventories.length },
        },
        { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } },
      )
    }),
    http.get('*/api/v1/administration/gift-requisitions', ({ request }) => {
      const url = recordRequest(recorder, request)
      const page = Number(url.searchParams.get('page') ?? 1)
      const pageSize = Number(url.searchParams.get('page_size') ?? 20)
      return HttpResponse.json(
        {
          code: 200,
          message: 'success',
          data: giftRequisitions,
          meta: { page, page_size: pageSize, total: giftRequisitions.length },
        },
        { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } },
      )
    }),
    http.get('*/api/v1/administration/regulations', ({ request }) => {
      const url = recordRequest(recorder, request)
      const page = Number(url.searchParams.get('page') ?? 1)
      const pageSize = Number(url.searchParams.get('page_size') ?? 20)
      const body: RegulationListResponse = {
        code: 200,
        message: 'success',
        data: regulations,
        meta: { page, page_size: pageSize, total: regulations.length },
      }
      return HttpResponse.json(body, {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      })
    }),
    http.get('*/api/v1/administration/vehicles', ({ request }) => {
      const url = recordRequest(recorder, request)
      const page = Number(url.searchParams.get('page') ?? 1)
      const pageSize = Number(url.searchParams.get('page_size') ?? 20)
      return HttpResponse.json(
        {
          code: 200,
          message: 'success',
          data: vehicles,
          meta: { page, page_size: pageSize, total: vehicles.length },
        },
        { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } },
      )
    }),
  ]
}

export function mockAdministrationHttpError(
  pathname:
    | '/api/v1/administration/gift-inventories'
    | '/api/v1/administration/gift-requisitions'
    | '/api/v1/administration/regulations'
    | '/api/v1/administration/vehicles',
  status: number,
  recorder?: RequestRecorder,
): HttpHandler {
  return http.get(`*${pathname}`, ({ request }) => {
    recordRequest(recorder, request)
    return HttpResponse.json(
      { code: status, message: '行政服务暂不可用', detail: '行政服务暂不可用' },
      { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } },
    )
  })
}
