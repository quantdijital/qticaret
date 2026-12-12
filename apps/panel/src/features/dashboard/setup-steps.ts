/**
 * The setup checklist (docs/17): which steps a new shop needs before it
 * can sell, and how each is judged done. No React or SDK here, so the
 * rules are unit-tested on their own. The shop's usage report sends the
 * same steps to the control plane as yes/no (adr/0061 Ek C21,
 * `apps/backend/src/lib/control-plane/setup-facts.ts`): change both together.
 */

/** The name Medusa's store model starts with; bootstrap refuses it (docs/17). */
export const DEFAULT_STORE_NAME = "Medusa Store"

export interface SetupFacts {
  storeName: string | null
  hasDefaultCurrency: boolean
  regionCount: number
  locationCount: number
  shippingOptionCount: number
  /** A card provider account (PayTR, iyzico) usable in Settings > Payment (F5). */
  paymentConnected: boolean
  publishedProductCount: number
}

export type SetupStepKey =
  "storeName" | "currency" | "region" | "location" | "shipping" | "payment" | "product"

export interface SetupStep {
  key: SetupStepKey
  /** The panel's screen that completes it; none for a step set up with the shop (currency, region). */
  panelPath?: string
  isDone: (facts: SetupFacts) => boolean
}

const isStoreNamed = ({ storeName }: SetupFacts): boolean => {
  const name = storeName?.trim() ?? ""
  return name !== "" && name !== DEFAULT_STORE_NAME
}

export const SETUP_STEPS: readonly SetupStep[] = [
  { key: "storeName", panelPath: "/settings/store", isDone: isStoreNamed },
  // Set when the shop is installed (bootstrap); support finishes it if missing
  { key: "currency", isDone: (facts) => facts.hasDefaultCurrency },
  { key: "region", isDone: (facts) => facts.regionCount > 0 },
  {
    key: "location",
    panelPath: "/settings/shipping?part=locations",
    isDone: (facts) => facts.locationCount > 0,
  },
  {
    key: "shipping",
    panelPath: "/settings/shipping",
    isDone: (facts) => facts.shippingOptionCount > 0,
  },
  {
    key: "payment",
    panelPath: "/extensions?category=payments",
    isDone: (facts) => facts.paymentConnected,
  },
  {
    key: "product",
    panelPath: "/products/new",
    isDone: (facts) => facts.publishedProductCount > 0,
  },
]

export interface SetupStatus {
  steps: { step: SetupStep; isDone: boolean }[]
  doneCount: number
  /** The first open step, offered as the next thing to do; null once all are done. */
  nextKey: SetupStepKey | null
}

export function setupStatus(facts: SetupFacts): SetupStatus {
  const steps = SETUP_STEPS.map((step) => ({ step, isDone: step.isDone(facts) }))
  return {
    steps,
    doneCount: steps.filter((entry) => entry.isDone).length,
    nextKey: steps.find((entry) => !entry.isDone)?.step.key ?? null,
  }
}
