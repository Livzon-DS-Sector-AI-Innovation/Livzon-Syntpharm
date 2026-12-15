/**
 * 安全知识库 UI 类型：API 契约来自 @/types/generated/schema；
 * 仅保留知识卡片内容的 UI 收窄。
 */

import type { Schemas } from './schema'

export type SafetyKnowledgeArticle = Omit<Schemas['SafetyKnowledgeArticleResponse'], 'knowledge_card'> & {
  knowledge_card?: KnowledgeCardContent | null
  card_version?: number
}

/** 知识卡片 6 维度结构化内容 */
export interface KnowledgeCardContent {
  hazard_type_definitions?: string | null
  hazard_category_criteria?: string | null
  hazard_level_criteria?: string | null
  key_defect_examples?: string | null
  rectification_requirements?: string | null
  legal_basis_clauses?: string | null
}

export type {
  SafetyKnowledgeArticleFormData,
  SafetyKnowledgeArticleQueryParams,
} from './contracts'
