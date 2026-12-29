# ADR-014: Frontend API Type Alias Layer and Name-Collision CI Guard

## Status

Accepted — approved by the project owner as part of the frontend API contract type migration program.

## Context

`frontend/AGENTS.md`（类型系统 / API 类型来源）requires all API request and response types to come from the OpenAPI-generated schema (`@/types/generated/schema`) rather than handwritten TypeScript interfaces. Despite the rule, hundreds of handwritten API interfaces accumulated under `frontend/src/types/` and inline inside `frontend/src/actions/` and `frontend/src/lib/api/`, creating two systemic problems:

1. **Silent contract drift**: When a backend field is renamed or its type changes, generated types update via OpenAPI sync, but handwritten interfaces keep claiming the old shape exists. Strict `tsc` passes while runtime pages break silently.
2. **High fan-out migration cost**: Domain type names such as `Employee`, `Instrument`, `DeviationLedgerItem`, and `InspectionStandard` are imported across dozens of pages, components, stores, and actions. Forcing every consumer to import `components['schemas']['...']` directly would create high-churn mechanical diffs and brittle raw schema names throughout UI code.
3. **No mechanical enforcement**: OpenAPI drift CI verifies that `schema.ts` matches `backend/openapi.json`, but nothing prevented developers from declaring a duplicate handwritten `interface` with the same name as a generated schema.
4. **Ambiguity on mixed-use types**: Types passed both over the API wire and into local component/form state were sometimes treated as "UI types" and kept handwritten, reintroducing drift.

## Decision

1. **Generated Types are the sole contract seam; one-line aliases are compliant.**
   Every type that crosses an API boundary (`fetch`, `apiGet`, `apiPost`, `apiFetch`, `lib/api/*`, `actions/*`) must bind directly to `@/types/generated/schema` (`components['schemas'][...]` or `operations[...]`). Domain files under `frontend/src/types/` may expose stable consumer-facing names exclusively as **one-line type aliases** to generated types:
   ```ts
   export type Foo = components['schemas']['FooResponse']
   export type FooQuery = NonNullable<operations['list_foo_api_v1_foo_get']['parameters']['query']>
   ```
   Because an alias is a name binding rather than a copied shape, there is no second source of truth: any backend schema change breaks strict `tsc` at every consumer site immediately.

2. **Mixed-use counts as API contract.**
   If a type is used both in an API call and in UI components/forms/stores, it is classified as an API contract type and must bind to Generated Types. Only pure UI-only types (component props, local UI state, view-only helpers that never carry wire payloads) may remain handwritten.

3. **Backend response models come first.**
   Where a backend endpoint currently emits untyped `dict`, `Any`, or a bare envelope without a concrete `data` schema, the backend `response_model` must be typed first, `backend/openapi.json` and `frontend/src/types/generated/schema.ts` regenerated, and the frontend alias bound to the newly generated schema.

4. **Single codegen path.**
   `openapi-typescript` (invoked via `frontend/scripts/generate-api.mjs`) is the sole OpenAPI type generator. The unused `openapi-typescript-codegen` dependency is removed.

5. **Zero-exemption CI name-collision check.**
   Once all modules are migrated, frontend CI runs a name-collision check across all files under `frontend/src/types/` (top-level and subdirectories, excluding `generated/`). Any handwritten `interface` or object-literal `type` whose name collides with a schema in `frontend/src/types/generated/schema.ts` fails CI with zero exemptions.

## Consequences

- **Compile-time drift detection**: Renaming or removing a backend response field fails `pnpm typecheck` across all affected frontend consumers without requiring bespoke contract tests per type.
- **Stable consumer imports**: High-fan-out domain files keep existing import paths and domain names, avoiding unnecessary churn across UI components.
- **Cleaner type surface**: Dead legacy interfaces are deleted module by module instead of lingering as ghost contracts.
- **Known enforcement boundary**: The CI name-collision check blocks duplicate handwritten shapes that share a generated schema name, while handwritten shapes invented under novel names continue to be caught during code review under `frontend/AGENTS.md`（类型系统 / API 类型来源）.
- **Domain glossary unchanged**: Aliasing is a TypeScript contract-binding mechanism, not a new business domain concept, so `GLOSSARY.md` requires no update.
