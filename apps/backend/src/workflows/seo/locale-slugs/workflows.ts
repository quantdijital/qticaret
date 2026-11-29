import { MedusaError } from "@medusajs/framework/utils"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
} from "@medusajs/framework/workflows-sdk"
import { acquireLockStep, releaseLockStep } from "@medusajs/medusa/core-flows"
import { ValidationError } from "../../../lib/errors"
import { URL_REGISTRY_MODULE } from "../../../modules/url-registry"
import type UrlRegistryModuleService from "../../../modules/url-registry/service"
import type { PathClaim } from "../../../modules/url-registry/service"
import type { UrlOwner } from "../../../modules/url-registry/validation"
import { claimMissing, unclaimPaths } from "../../catalog/entity-paths"
import { LANDINGS_LOCK } from "../../content/landing-originality"
import { ownerState } from "../redirects/owners"
import { forgetResolutionsStep } from "../steps/forget-resolutions"
import { assertTranslatedLocale, carriesOthers, planLocaleSlug } from "./plan"
import type { LocaleSlugInput } from "./plan"

/**
 * A record's slug in another language (docs/24 §3 C3, §7 K10, K11): set,
 * changed or taken away within that language only. The default language's
 * paths are never read for it nor touched; they follow the record's handle.
 */

// One writer at a time: a category's subtree and its landing pages move
// together, and landing saves claim under the same lock
const SLUG_LOCK = { key: LANDINGS_LOCK.key, timeout: LANDINGS_LOCK.timeout, ttl: 60 }

export const claimLocaleSlugStep = createStep(
  "seo-claim-locale-slug",
  async (input: LocaleSlugInput, { container }) => {
    const wanted = await planLocaleSlug(container, input)
    const claims = await claimMissing(container, wanted, input.locale)
    const [own] = wanted
    return new StepResponse({ path: own?.path ?? null, moved: claims.length }, claims)
  },
  async (claims: PathClaim[] | undefined, { container }) => {
    if (claims?.length) {
      await unclaimPaths(container, claims)
    }
  }
)

interface Removed {
  id: string
  /** Kept reserved (the page was live) or given up. */
  kept: boolean
}

/**
 * Takes a record's path in a language away: kept reserved when its page
 * is live, so no other record takes the address at once, else given up.
 * A category whose subtree or landing pages are built on it there refuses.
 */
export const removeLocaleSlugStep = createStep(
  "seo-remove-locale-slug",
  async (input: UrlOwner & { locale: string }, { container }) => {
    assertTranslatedLocale(input.locale)
    const registry = container.resolve<UrlRegistryModuleService>(URL_REGISTRY_MODULE)
    const owner = { entity_type: input.entity_type, entity_id: input.entity_id }
    const [active] = await registry.listUrlEntries(
      { ...owner, locale: input.locale, status: "active" },
      { take: 1 }
    )
    if (!active) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, "seo.locale_slug_missing")
    }
    if (await carriesOthers(container, owner, input.locale)) {
      throw new ValidationError("seo.locale_slug_carries", { field: "locale" })
    }
    const kept = (await ownerState(container, owner)).kind === "live"
    const key = { ...owner, locale: input.locale, path: active.path }
    if (kept) {
      await registry.releasePath(key)
    } else {
      await registry.freePath(key)
    }
    return new StepResponse({ path: active.path }, { id: active.id, kept } satisfies Removed)
  },
  async (removed: Removed | undefined, { container }) => {
    if (!removed) {
      return
    }
    const registry = container.resolve<UrlRegistryModuleService>(URL_REGISTRY_MODULE)
    if (removed.kept) {
      await registry.updateUrlEntries({ id: removed.id, status: "active" })
    } else {
      await registry.restorePaths([removed.id])
    }
  }
)

export const setLocaleSlugWorkflow = createWorkflow(
  "seo-set-locale-slug",
  (input: LocaleSlugInput) => {
    acquireLockStep(SLUG_LOCK)
    const result = claimLocaleSlugStep(input)
    forgetResolutionsStep()
    releaseLockStep({ key: SLUG_LOCK.key })
    return new WorkflowResponse(result)
  }
)

export const removeLocaleSlugWorkflow = createWorkflow(
  "seo-remove-locale-slug",
  (input: UrlOwner & { locale: string }) => {
    acquireLockStep(SLUG_LOCK)
    const result = removeLocaleSlugStep(input)
    forgetResolutionsStep()
    releaseLockStep({ key: SLUG_LOCK.key })
    return new WorkflowResponse(result)
  }
)
