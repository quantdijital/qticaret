import type { AiServiceView } from "@/features/ai/api/ai"

/**
 * The own-key table on Settings › Yapay zekâ (adr/0085 Ek 2026-12-03):
 * own keys are a privilege the platform grants. Granted: the table
 * (`shown`). Not granted, with a key stored from before: the table, so
 * the owner can see and remove it, under one line that it is not used
 * (`stored`). Otherwise nothing of it (`hidden`): AI runs on credits.
 */
export function ownKeysShown(
  services: readonly AiServiceView[],
  ownKeys: boolean
): "shown" | "stored" | "hidden" {
  if (ownKeys) {
    return "shown"
  }
  const stored = services.some(
    (service) => service.funding === "own_key" && service.status !== "not_connected"
  )
  return stored ? "stored" : "hidden"
}

/**
 * Whether a text service is connected with the shop's own key: the only
 * kind a shopper's search runs on (adr/0077 §7; backend `usableServices`
 * under the shop's `own_keys`).
 */
export const hasOwnTextKey = (services: readonly AiServiceView[], ownKeys: boolean): boolean =>
  ownKeys &&
  services.some(
    (service) =>
      service.funding === "own_key" &&
      service.status === "connected" &&
      service.capabilities.includes("text")
  )
