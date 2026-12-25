import { create } from 'zustand'
import type {
  Batch,
  BatchMaterial,
  ProductionPlan,
  BatchQueryParams,
  PlanQueryParams,
} from '@/types/production'

// ============ Store State Types ============

interface ProductionState {
  // Batch state
  batches: Batch[]
  currentBatch: Batch | null
  batchMaterials: BatchMaterial[]
  batchQueryParams: BatchQueryParams
  batchTotal: number
  batchLoading: boolean

  // Plan state
  plans: ProductionPlan[]
  currentPlan: ProductionPlan | null
  planQueryParams: PlanQueryParams
  planTotal: number
  planLoading: boolean

  // Actions
  // Batch actions
  setBatches: (batches: Batch[]) => void
  setCurrentBatch: (batch: Batch | null) => void
  setBatchMaterials: (materials: BatchMaterial[]) => void
  setBatchQueryParams: (params: Partial<BatchQueryParams>) => void
  setBatchTotal: (total: number) => void
  setBatchLoading: (loading: boolean) => void
  addBatch: (batch: Batch) => void
  updateBatch: (id: string, batch: Partial<Batch>) => void
  removeBatch: (id: string) => void

  // Plan actions
  setPlans: (plans: ProductionPlan[]) => void
  setCurrentPlan: (plan: ProductionPlan | null) => void
  setPlanQueryParams: (params: Partial<PlanQueryParams>) => void
  setPlanTotal: (total: number) => void
  setPlanLoading: (loading: boolean) => void
  addPlan: (plan: ProductionPlan) => void
  updatePlan: (id: string, plan: Partial<ProductionPlan>) => void
  removePlan: (id: string) => void

  // Reset actions
  resetBatchState: () => void
  resetPlanState: () => void
  resetAll: () => void
}

const initialBatchState = {
  batches: [] as Batch[],
  currentBatch: null,
  batchMaterials: [] as BatchMaterial[],
  batchQueryParams: { page: 1, page_size: 20 } as BatchQueryParams,
  batchTotal: 0,
  batchLoading: false,
}

const initialPlanState = {
  plans: [] as ProductionPlan[],
  currentPlan: null,
  planQueryParams: { page: 1, page_size: 20 } as PlanQueryParams,
  planTotal: 0,
  planLoading: false,
}

export const useProductionStore = create<ProductionState>((set) => ({
  // Initial Batch state
  ...initialBatchState,

  // Initial Plan state
  ...initialPlanState,

  // ============ Batch Actions ============
  setBatches: (batches) => set({ batches }),
  setCurrentBatch: (batch) => set({ currentBatch: batch }),
  setBatchMaterials: (materials) => set({ batchMaterials: materials }),
  setBatchQueryParams: (params) =>
    set((state) => ({ batchQueryParams: { ...state.batchQueryParams, ...params } })),
  setBatchTotal: (total) => set({ batchTotal: total }),
  setBatchLoading: (loading) => set({ batchLoading: loading }),

  addBatch: (batch) =>
    set((state) => ({ batches: [batch, ...state.batches] })),

  updateBatch: (id, updates) =>
    set((state) => ({
      batches: state.batches.map((b) => (b.id === id ? { ...b, ...updates } : b)),
      currentBatch: state.currentBatch?.id === id ? { ...state.currentBatch, ...updates } : state.currentBatch,
    })),

  removeBatch: (id) =>
    set((state) => ({
      batches: state.batches.filter((b) => b.id !== id),
      currentBatch: state.currentBatch?.id === id ? null : state.currentBatch,
    })),

  // ============ Plan Actions ============
  setPlans: (plans) => set({ plans }),
  setCurrentPlan: (plan) => set({ currentPlan: plan }),
  setPlanQueryParams: (params) =>
    set((state) => ({ planQueryParams: { ...state.planQueryParams, ...params } })),
  setPlanTotal: (total) => set({ planTotal: total }),
  setPlanLoading: (loading) => set({ planLoading: loading }),

  addPlan: (plan) =>
    set((state) => ({ plans: [plan, ...state.plans] })),

  updatePlan: (id, updates) =>
    set((state) => ({
      plans: state.plans.map((p) => (p.id === id ? { ...p, ...updates } : p)),
      currentPlan: state.currentPlan?.id === id ? { ...state.currentPlan, ...updates } : state.currentPlan,
    })),

  removePlan: (id) =>
    set((state) => ({
      plans: state.plans.filter((p) => p.id !== id),
      currentPlan: state.currentPlan?.id === id ? null : state.currentPlan,
    })),

  // ============ Reset Actions ============
  resetBatchState: () => set(initialBatchState),
  resetPlanState: () => set(initialPlanState),

  resetAll: () =>
    set({
      ...initialBatchState,
      ...initialPlanState,
    }),
}))