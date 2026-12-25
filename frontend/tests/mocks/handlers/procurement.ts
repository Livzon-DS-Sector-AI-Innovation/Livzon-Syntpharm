import type { HttpHandler } from 'msw'
import type { components } from '@/types/generated/schema'
import { mockTypedGet, type RequestRecorder } from '../../utils/typed-msw'

export type SupplierSchema = components['schemas']['SupplierResponse']
export type PurchaseOrderLineSchema = components['schemas']['PurchaseOrderLineResponse']
export type PurchaseRequestSchema = components['schemas']['PurchaseRequestResponse']
export type ContractRecordSchema = components['schemas']['ContractRecordResponse']
export type InvoiceRecordSchema = components['schemas']['InvoiceRecognitionRecordResponse']

export function buildSupplier(overrides?: Partial<SupplierSchema>): SupplierSchema {
  return {
    id: 'sup-1',
    supplier_code: 'SUP-001',
    supplier_name: '华东化工有限公司',
    material_code: 'MAT-001',
    material_name: '无水乙醇',
    manufacturer_code: 'MFG-001',
    manufacturer_name: '江苏溶剂厂',
    purchase_category: '原辅料',
    last_updated_by: '王采购',
    last_updated_date: '2026-12-01',
    import_file_name: '供应商清单_2026.xlsx',
    import_sheet_name: 'Sheet1',
    import_row_number: 2,
    import_columns: ['供应商代码', '供应商名称', '物料名称', '采购品类名称'],
    raw_data: {
      供应商代码: 'SUP-001',
      供应商名称: '华东化工有限公司',
      物料名称: '无水乙醇',
      采购品类名称: '原辅料',
    },
    created_at: '2026-12-01T08:00:00Z',
    updated_at: '2026-12-01T08:00:00Z',
    ...overrides,
  }
}

export function buildPurchaseOrderLine(
  overrides?: Partial<PurchaseOrderLineSchema>,
): PurchaseOrderLineSchema {
  return {
    request_id: 'pr-1',
    category: 'hardware',
    category_label: '五金材料',
    request_department: '设备工程部',
    request_date: '2026-12-10',
    item_id: 'pri-1',
    item_sequence: 1,
    product_name: '304不锈钢法兰',
    specification: 'DN80 PN16',
    purpose: '管路维修',
    material: '304不锈钢',
    brand: '宝钢',
    quantity: '10',
    unit: '片',
    unit_price: '85.00',
    total_amount: '850.00',
    remarks: '急用',
    ...overrides,
  }
}

export function buildPurchaseRequest(
  overrides?: Partial<PurchaseRequestSchema>,
): PurchaseRequestSchema {
  return {
    id: 'pr-1',
    category: 'hardware',
    request_department: '101合成车间',
    request_date: '2026-12-12',
    status: 'pending_department_head',
    total_amount: '1200.00',
    rejected_step: null,
    status_updated_at: '2026-12-12T09:00:00Z',
    created_at: '2026-12-12T08:30:00Z',
    updated_at: '2026-12-12T09:00:00Z',
    items: [
      {
        id: 'pri-1',
        sequence: 1,
        product_name: '耐酸密封垫片',
        specification: 'DN50',
        purpose: '反应釜检修',
        material: 'PTFE',
        brand: '科德宝',
        quantity: '20',
        unit: '个',
        unit_price: '60.00',
        total_amount: '1200.00',
        remarks: '',
      },
    ],
    approvals: [],
    ...overrides,
  }
}

export function buildContractRecord(
  overrides?: Partial<ContractRecordSchema>,
): ContractRecordSchema {
  return {
    id: 'con-1',
    title: '2026年12月原料药辅料采购合同',
    category: 'raw-materials',
    contract_number: 'LZNX-2026-1201',
    contract_date: '2026-12-01',
    seller_name: '华东化工有限公司',
    filename: 'LZNX-2026-1201.docx',
    content_type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    file_size: 24576,
    payload: {},
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
    ...overrides,
  }
}

export function buildInvoiceRecord(
  overrides?: Partial<InvoiceRecordSchema>,
): InvoiceRecordSchema {
  return {
    id: 'inv-1',
    file_name: '电子发票_001.pdf',
    include_details: true,
    invoice_number: '26322000000123456789',
    invoice_date: '2026-12-15',
    seller_name: '宁波精密仪器有限公司',
    total_tax_amount: '130.00',
    total_amount_with_tax_small: '1130.00',
    raw_text: '',
    line_items: [
      {
        project_name: '*仪器仪表*压力变送器',
        unit: '台',
        quantity: '2',
      },
    ],
    created_at: '2026-12-15T10:00:00Z',
    ...overrides,
  }
}

export interface ProcurementMockFixtures {
  suppliers?: SupplierSchema[]
  supplierColumns?: string[]
  purchaseOrders?: PurchaseOrderLineSchema[]
  purchaseRequests?: PurchaseRequestSchema[]
  contracts?: ContractRecordSchema[]
  invoiceRecords?: InvoiceRecordSchema[]
}

/** Procurement 模块可复用类型化 MSW handlers。 */
export function createProcurementHandlers(
  recorder?: RequestRecorder,
  fixtures: ProcurementMockFixtures = {},
): HttpHandler[] {
  const suppliers = fixtures.suppliers ?? [buildSupplier()]
  const supplierColumns = fixtures.supplierColumns ?? [
    '供应商代码',
    '供应商名称',
    '物料名称',
    '采购品类名称',
  ]
  const purchaseOrders = fixtures.purchaseOrders ?? [buildPurchaseOrderLine()]
  const purchaseRequests = fixtures.purchaseRequests ?? [buildPurchaseRequest()]
  const contracts = fixtures.contracts ?? [buildContractRecord()]
  const invoiceRecords = fixtures.invoiceRecords ?? [buildInvoiceRecord()]

  return [
    mockTypedGet(
      '/api/v1/procurement/suppliers',
      () => ({
        code: 200,
        message: 'success',
        data: suppliers,
        meta: {
          page: 1,
          page_size: 20,
          total: suppliers.length,
          columns: supplierColumns,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/procurement/purchase-orders',
      () => ({
        code: 200,
        message: 'success',
        data: purchaseOrders,
        meta: {
          page: 1,
          page_size: 20,
          total: purchaseOrders.length,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/procurement/purchase-requests',
      () => ({
        code: 200,
        message: 'success',
        data: purchaseRequests,
        meta: {
          page: 1,
          page_size: 20,
          total: purchaseRequests.length,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/procurement/purchase-requests/{request_id}',
      ({ params }) => ({
        code: 200,
        message: 'success',
        data: purchaseRequests.find((item) => item.id === params.request_id) ?? purchaseRequests[0],
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/procurement/contracts',
      () => ({
        code: 200,
        message: 'success',
        data: contracts,
        meta: {
          page: 1,
          page_size: 12,
          total: contracts.length,
        },
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/procurement/contracts/{contract_id}',
      ({ params }) => ({
        code: 200,
        message: 'success',
        data: contracts.find((item) => item.id === params.contract_id) ?? contracts[0],
      }),
      recorder,
    ),
    mockTypedGet(
      '/api/v1/procurement/invoices/recognition-records',
      () => ({
        code: 200,
        message: 'success',
        data: invoiceRecords,
        meta: {
          page: 1,
          page_size: 20,
          total: invoiceRecords.length,
        },
      }),
      recorder,
    ),
  ]
}
