import type { MedusaContainer } from "@medusajs/framework/types"
import { logger } from "../../lib/logging"
import { readStoredLayout } from "../../lib/storefront/layout"
import { CONTENT_MODULE } from "../../modules/content"
import type ContentModuleService from "../../modules/content/service"
import { PLATFORM_SETTINGS_MODULE } from "../../modules/platform-settings"
import type PlatformSettingsModuleService from "../../modules/platform-settings/service"
import { saveContentWorkflow } from "../../workflows/content/workflows"
import { setFeatureFlagWorkflow } from "../../workflows/platform-settings/set-feature-flag"
import { saveLayoutDraftWorkflow } from "../../workflows/storefront/layout"
import { defaultLayout } from "../../workflows/storefront/layout-default"
import { layoutRow } from "../../workflows/storefront/layout-row"
import { saveLayoutTextsWorkflow } from "../../workflows/storefront/layout-texts"
import { legacySettings } from "../../workflows/storefront/layout-shared"
import { linkFromHref } from "../../workflows/storefront/menu-hrefs"
import {
  composeLayout,
  layoutFileFlags,
  parseLayoutFile,
  resolveHrefs,
  resolveImages,
} from "./layout-file"
import type { LayoutFile } from "./layout-file"
import { profileImageResolver } from "./layout-images"
import { profileFile } from "./profile"
import type { LoadedProfile } from "./profile"

const readJson = async (loaded: LoadedProfile, name: string): Promise<unknown> =>
  JSON.parse(await profileFile(loaded, name)) as unknown

/**
 * The pages the layout names, by handle. With `makeMissing` (loading the
 * layout alone, for a preview) a page the shop lacks is made as the
 * profile lists it, title and status only; a page it has is left as it is.
 */
async function pageIds(
  container: MedusaContainer,
  loaded: LoadedProfile,
  file: LayoutFile,
  makeMissing: boolean
): Promise<Map<string, string>> {
  const handles = file.pages.map((page) => page.handle)
  const ids = new Map<string, string>()
  if (handles.length === 0) {
    return ids
  }
  const found = await container
    .resolve<ContentModuleService>(CONTENT_MODULE)
    .listContentEntries({ kind: "page", handle: handles }, { select: ["id", "handle"] })
  for (const page of found) {
    ids.set(page.handle, page.id)
  }
  for (const handle of handles) {
    const listed = loaded.profile.pages.find((page) => page.handle === handle)
    if (ids.has(handle) || !makeMissing || !listed) {
      continue
    }
    const { result } = await saveContentWorkflow(container).run({
      input: {
        kind: "page" as const,
        values: { title: listed.title, handle, status: listed.status },
      },
    })
    ids.set(handle, result.id)
    logger.info({ event: "shop_profile.page_saved", handle, made: true }, "content page saved")
  }
  return ids
}

/** Turns on each flag the layout's sections need (the marketing sections), as the panel's switch does. */
async function enableFlags(container: MedusaContainer, file: LayoutFile): Promise<void> {
  const settings = container.resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
  for (const key of layoutFileFlags(file)) {
    if (await settings.isFeatureEnabled(key)) {
      continue
    }
    await setFeatureFlagWorkflow(container).run({
      input: { key, enabled: true, actor_id: null },
    })
    logger.info({ event: "shop_profile.feature_enabled", key }, "feature flag turned on")
  }
}

/**
 * The profile's design (`layout`) written into the design's draft through
 * the theme editor's own save (`saveLayoutDraftWorkflow`), then its texts
 * in other languages (`layout_texts`) as the editor saves them. Nothing is
 * published: what shoppers see changes when staff publish in the panel.
 * The design's pictures (`$image`) go into the media library first, its
 * theme (`theme`) over the draft's, both as the panel would save them.
 * Safe to run again: the home page and the named pages are replaced.
 */
export async function applyProfileLayout(
  container: MedusaContainer,
  loaded: LoadedProfile,
  { makeMissingPages = false }: { makeMissingPages?: boolean } = {}
): Promise<boolean> {
  if (!loaded.profile.layout) {
    return false
  }
  const file = parseLayoutFile(await readJson(loaded, loaded.profile.layout), loaded.profile.layout)
  // The pages first: a link to one is a link to its record once it has an address
  const ids = await pageIds(container, loaded, file, makeMissingPages)
  const linked = await resolveHrefs(file, (link) => linkFromHref(container, link))
  const resolved = (await resolveImages(
    linked,
    profileImageResolver(container, loaded)
  )) as LayoutFile
  const row = await layoutRow(container)
  const draft = row ? readStoredLayout(row.draft) : await defaultLayout(container)
  const shopTheme = file.theme ? (await legacySettings(container)).theme : null
  const document = composeLayout(
    draft,
    resolved,
    ids,
    shopTheme as unknown as Record<string, unknown> | null
  )
  await saveLayoutDraftWorkflow(container).run({ input: { document } })
  // After the save (which keeps a section whose flag is off): a refused design turns nothing on
  await enableFlags(container, file)
  logger.warn(
    { event: "shop_profile.layout_drafted", pages: file.pages.length },
    "design written into its draft: publish it in the theme editor to show it"
  )
  for (const [locale, name] of Object.entries(loaded.profile.layout_texts)) {
    await saveLayoutTextsWorkflow(container).run({
      input: {
        locale,
        texts: await readJson(loaded, name),
        actor: "human",
        user_id: null,
      },
    })
    logger.info({ event: "shop_profile.layout_texts_saved", locale }, "design texts saved")
  }
  return true
}
