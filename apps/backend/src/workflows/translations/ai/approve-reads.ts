import type { MedusaContainer } from "@medusajs/framework/types"
import { CONTENT_DRAFTS_MODULE } from "../../../modules/content-drafts"
import type ContentDraftsModuleService from "../../../modules/content-drafts/service"
import { URL_REGISTRY_MODULE } from "../../../modules/url-registry"
import type UrlRegistryModuleService from "../../../modules/url-registry/service"
import { TRANSLATION_PROPOSAL_KIND, proposalOf } from "./steps"

/**
 * What an approval reads (docs/24 C7): the record's open AI suggestion in
 * the language and when it was made, and when a person last wrote what
 * the suggestion would replace. A suggestion older than that write is
 * stale and never applied over it (security review of #537).
 */

/** The newest open suggestion for the record in the language, with when it was made. */
export async function openProposal(
  container: MedusaContainer,
  entity: string,
  id: string,
  locale: string
) {
  const open = await container
    .resolve<ContentDraftsModuleService>(CONTENT_DRAFTS_MODULE)
    .listContentDrafts(
      { entity_type: entity, entity_id: id, kind: TRANSLATION_PROPOSAL_KIND, status: "draft" },
      { take: null, order: { created_at: "DESC" } }
    )
  for (const each of open) {
    const proposal = proposalOf(each.text)
    if (proposal?.locale === locale) {
      return { id: each.id, proposal, made: new Date(each.created_at) }
    }
  }
  return null
}

/** Written after the suggestion was made: a person's later word, never overwritten by it. */
export const changedSince = (made: Date, at: Date | string | null | undefined): boolean =>
  at !== null && at !== undefined && new Date(at).getTime() > made.getTime()

/** When the record's address in the language was last set; null when it has none. */
export async function slugSetAt(
  container: MedusaContainer,
  locale: string,
  type: string,
  id: string
): Promise<Date | null> {
  const [entry] = await container
    .resolve<UrlRegistryModuleService>(URL_REGISTRY_MODULE)
    .listUrlEntries(
      { locale, entity_type: type, entity_id: id, status: "active" },
      { select: ["id", "updated_at"], take: 1, order: { updated_at: "DESC" } }
    )
  return entry ? new Date(entry.updated_at) : null
}
