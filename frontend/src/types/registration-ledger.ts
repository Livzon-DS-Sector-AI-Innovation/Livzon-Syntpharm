import type { components } from '@/types/generated/schema'

export type DomesticApproval = components['schemas']['DomesticApprovalResponse']
export type OverseasApproval = components['schemas']['OverseasApprovalResponse']
export type InternationalReview = components['schemas']['InternationalReviewResponse']
export type CoppCertificate = components['schemas']['CoppCertificateResponse']
export type WcCertificate = components['schemas']['WcCertificateResponse']

/**
 * 即将到期/已过期的证书条目（概览页"需要关注"预警）
 *
 * 契约模型来自后端 OpenAPI；仅把 `ledger_type` 从 `string` 收敛为字面量联合，
 * 以便前端做标签映射与台账定位链接。
 */
export type ExpiringCertificateItem = Omit<
  components['schemas']['ExpiringCertificateItem'],
  'ledger_type'
> & {
  /** 来源子表；certificate = 主证书表（registration_certificates） */
  ledger_type: 'domestic' | 'overseas' | 'copp' | 'wc' | 'certificate'
}

/** 契约模型，来自后端 OpenAPI（`expiring_certificates` 后端恒返回数组，故收紧为非可选） */
export type LedgerSummary = Omit<components['schemas']['LedgerSummary'], 'expiring_certificates'> & {
  expiring_certificates: ExpiringCertificateItem[]
}

export type ReviewingDrug = components['schemas']['ReviewingDrugItem']
