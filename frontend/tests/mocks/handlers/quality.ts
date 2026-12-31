import type { HttpHandler } from 'msw'
import type { RequestRecorder } from '../../utils/typed-msw'
import {
  createQualityCoreHandlers,
  type QualityCoreHandlerOverrides,
} from './quality-core'
import {
  createQualityQmsHandlers,
  type QualityQmsHandlerOverrides,
} from './quality-qms'
import {
  createQualityDocsStaticHandlers,
  type QualityDocsStaticHandlerOverrides,
} from './quality-docs-static'
import {
  createQualityQcEquipmentHandlers,
  type QualityQcEquipmentHandlerOverrides,
} from './quality-qc-equipment'

export * from './quality-core'
export * from './quality-qms'
export * from './quality-docs-static'
export * from './quality-qc-equipment'

export type QualityHandlerOverrides = QualityCoreHandlerOverrides &
  QualityQmsHandlerOverrides &
  QualityDocsStaticHandlerOverrides &
  QualityQcEquipmentHandlerOverrides

export function createQualityHandlers(
  recorder?: RequestRecorder,
  overrides: QualityHandlerOverrides = {},
): HttpHandler[] {
  return [
    ...createQualityCoreHandlers(recorder, overrides),
    ...createQualityQmsHandlers(recorder, overrides),
    ...createQualityDocsStaticHandlers(recorder, overrides),
    ...createQualityQcEquipmentHandlers(recorder, overrides),
  ]
}
