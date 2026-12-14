/**
 * 法规修订：响应/请求契约全部来自 @/types/generated/schema。
 * revision_type / review_opinion 收窄为本地 enum。
 */

import type { Schemas, QueryOf } from './schema'
import type { RevisionType, ReviewOpinion } from './regulation'

export type RegulationRevision = Schemas['RegulationRevisionResponse']

export type RegulationRevisionFormData = Omit<Schemas['RegulationRevisionCreate'], 'revision_type'> & {
  revision_type: RevisionType
}

export type RegulationRevisionQueryParams = QueryOf<'/api/v1/safety/revisions', 'get'>
