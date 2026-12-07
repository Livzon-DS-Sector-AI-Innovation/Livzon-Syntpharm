import type { components } from '@/types/generated/schema'

export type RawMaterial = components['schemas']['RawMaterialResponse']
export type RawMaterialListResponse = components['schemas']['RawMaterialListResponse']
export type PackagingMaterial = components['schemas']['PackagingMaterialResponse']
export type PackagingMaterialListResponse =
  components['schemas']['PackagingMaterialListResponse']
export type ProductInventory = components['schemas']['ProductInventoryResponse']
export type ProductInventoryListResponse =
  components['schemas']['ProductInventoryListResponse']
export type WarehouseFeishuConfig =
  components['schemas']['WarehouseFeishuConfigResponse']
export type WarehouseFeishuConfigUpsert =
  components['schemas']['WarehouseFeishuConfigUpsert']
export type WarehouseFeishuConnectivityResult =
  components['schemas']['WarehouseFeishuConnectivityResult']
export type WarehouseFeishuTable =
  components['schemas']['WarehouseFeishuTableResponse']
export type WarehouseFeishuBusinessDomain =
  WarehouseFeishuTable['business_domain']
export type WarehouseFeishuTableEnablePayload =
  components['schemas']['WarehouseFeishuTableEnablePayload']
export type WarehouseFeishuTableBatchEnablePayload =
  components['schemas']['WarehouseFeishuTableBatchEnablePayload']
export type WarehouseFeishuTableSyncResult =
  components['schemas']['WarehouseFeishuTableSyncResult']
export type WarehouseFeishuRawRecordData =
  components['schemas']['WarehouseFeishuRawRecordData']
export type WarehouseFeishuRawRecord =
  components['schemas']['WarehouseFeishuRawRecordResponse']
export type WarehouseFeishuField =
  components['schemas']['WarehouseFeishuFieldResponse']
export type WarehouseFeishuWsStatus =
  components['schemas']['WarehouseFeishuWsStatus']

// ── 原料入库自动化（一期）─────────────────────────────────────────────

export type SupplierReportExtraction =
  components['schemas']['SupplierReportExtractionResponse']
export type SupplierReportExtractionListResponse =
  components['schemas']['SupplierReportExtractionListApiResponse']
export type SupplierReportConfirmPayload =
  components['schemas']['SupplierReportConfirmPayload']
export type InboundRecord = components['schemas']['InboundRecordResponse']
export type InboundRecordListResponse =
  components['schemas']['InboundRecordListApiResponse']
export type TankerInboundRecord =
  components['schemas']['TankerInboundRecordResponse']
export type TankerRecordListResponse =
  components['schemas']['TankerRecordListApiResponse']
export type InboundSyncLog = components['schemas']['InboundSyncLogResponse']
export type InboundSyncLogListResponse =
  components['schemas']['InboundSyncLogListApiResponse']
export type InboundSyncTrigger =
  components['schemas']['InboundSyncTriggerResponse']
export type ExcelWriteRequest = components['schemas']['ExcelWriteRequest']
export type TankerMaterialRule =
  components['schemas']['TankerMaterialRuleResponse']
export type TankerMaterialRuleUpsert =
  components['schemas']['TankerMaterialRuleUpsert']

// ── 物料档案（物料主数据）────────────────────────────────────────────

export type MaterialMaster = components['schemas']['MaterialMasterResponse']
export type MaterialMasterUpsert = components['schemas']['MaterialMasterUpsert']
export type MaterialMasterListResponse =
  components['schemas']['MaterialMasterListApiResponse']
export type MaterialOcrJobState = components['schemas']['MaterialOcrJobState']
export type MaterialOcrResult = components['schemas']['MaterialOcrResultPayload']
export type MaterialOcrAccepted = components['schemas']['AsyncJobAccepted']
