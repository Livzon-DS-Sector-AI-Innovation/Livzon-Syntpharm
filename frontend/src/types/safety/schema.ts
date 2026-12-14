/**
 * Safety 模块类型工具：把 OpenAPI 生成类型作为唯一契约来源。
 * 业务侧只在此基础上做 UI 友好的收窄/补全，禁止重新手写 API 契约。
 */
import type { components, paths } from '@/types/generated/schema'

export type Schemas = components['schemas']

/** 取某个 GET 列表接口的 query 参数类型（来自生成的 paths 定义）。 */
export type QueryOf<P extends keyof paths, M extends keyof paths[P]> =
  NonNullable<paths[P][M]> extends { parameters: { query?: infer Q } } ? NonNullable<Q> : never
