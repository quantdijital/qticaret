/**
 * The name Medusa's store module gives a new store. Provisioning names
 * every shop at setup (`scripts/bootstrap/store-name.ts`); until then the
 * engine's placeholder is no name, and nothing a person sees (a mail's
 * sender, the storefront's title, a legal text) carries it.
 */
export const ENGINE_STORE_NAME = "Medusa Store"

/** The shop's own name, trimmed; null when it has none (empty, or still the engine's placeholder). */
export function ownStoreName(name: string | null | undefined): string | null {
  const trimmed = name?.trim() ?? ""
  return trimmed === "" || trimmed === ENGINE_STORE_NAME ? null : trimmed
}
