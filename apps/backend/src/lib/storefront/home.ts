import type { MedusaContainer } from "@medusajs/framework/types"
import type { Env } from "../env"
import { parseEnv, storefrontOrigin } from "../env"
import { PLATFORM_SETTINGS_MODULE } from "../../modules/platform-settings"
import type { SeoSettings } from "../../modules/platform-settings/sections"
import type PlatformSettingsModuleService from "../../modules/platform-settings/service"

const HTTP = new Set(["http:", "https:"])

/** An address's origin when it is an http(s) one, else null. */
function httpOrigin(address: string): string | null {
  try {
    const url = new URL(address)
    return HTTP.has(url.protocol) ? url.origin : null
  } catch {
    return null
  }
}

/**
 * Where the panel's "Mağazayı görüntüle" opens (the owner, 2026-11-16):
 * the shop's bound domain over https, else the storefront's origin as the
 * operator set it (`STOREFRONT_ORIGIN`; on a developer's machine
 * localhost:8000 when unset), else null (no button). Never from a
 * request: the domain is the SEO section's validated host, the origin the
 * validated environment. An origin only, so no path or query rides along.
 */
export function storefrontHome(
  canonicalHost: string | null | undefined,
  env: Pick<Env, "STOREFRONT_ORIGIN" | "NODE_ENV"> = parseEnv()
): string | null {
  if (canonicalHost) {
    // A host alone (the SEO schema's): one that reads as more (a path, a user) is none
    const origin = httpOrigin(`https://${canonicalHost}`)
    return origin === `https://${canonicalHost.toLowerCase()}` ? origin : null
  }
  const origin = storefrontOrigin(env)
  return origin ? httpOrigin(origin) : null
}

/**
 * Where a signed link staff open (a draft's or a look's preview, the theme
 * editor's frame, the maintenance bypass) points: the same address as
 * "Mağazayı görüntüle" (`storefrontHome`), so a shop with no domain bound
 * yet still previews on its platform storefront; with one bound, that
 * domain as before. Message links keep their own rule (`storefrontUrlOf`),
 * and the canonical address the storefront declares is not touched.
 */
export async function previewOrigin(
  container: Pick<MedusaContainer, "resolve">,
  env: Pick<Env, "STOREFRONT_ORIGIN" | "NODE_ENV"> = parseEnv()
): Promise<string | null> {
  const seo = (await container
    .resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
    .getSection("seo")) as unknown as SeoSettings
  return storefrontHome(seo.canonical_host, env)
}

/** A signed path and the address it opens: absolute when the storefront's origin is known. */
export async function previewLink(
  container: Pick<MedusaContainer, "resolve">,
  path: string,
  env: Pick<Env, "STOREFRONT_ORIGIN" | "NODE_ENV"> = parseEnv()
): Promise<{ url: string; path: string }> {
  const origin = await previewOrigin(container, env)
  return { url: origin ? `${origin}${path}` : path, path }
}
