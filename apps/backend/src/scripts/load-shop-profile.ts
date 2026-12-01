import path from "node:path"
import type { ExecArgs } from "@medusajs/framework/types"
import { isLocalEnv, parseEnv } from "../lib/env"
import { applyProfile } from "./shop-profile/apply"
import { hideDemoCategories } from "./shop-profile/demo"
import { applyProfileLayout } from "./shop-profile/layout"
import { readProfile } from "./shop-profile/profile"

// `medusa exec` refuses `--options` it does not know; plain arguments pass
const ALLOW_FLAG = "allow-non-local"
const HIDE_DEMO = "hide-demo"
const ONLY_LAYOUT = "only-layout"
const WORDS = [ALLOW_FLAG, HIDE_DEMO, ONLY_LAYOUT]

/**
 * Usage: pnpm --filter @qticaret/backend shop:profile <folder> [hide-demo] [only-layout] [allow-non-local]
 *
 * Loads a shop profile (`<folder>/profil.json`, F18): the shop's name,
 * settings sections, content pages, a migration bundle, menus and its own
 * design (into the design's draft; publishing stays the panel's).
 * `hide-demo` takes the demo seed's categories off the storefront (they
 * stay, inactive). `only-layout` loads the design alone, for a preview in
 * another shop: its settings, menus and pages stay as they are, but for a
 * page the design names that the shop lacks (made, title only).
 * Outside development/test only with the explicit flag, for a new tenant.
 */
export default async function run({ container, args }: ExecArgs): Promise<void> {
  if (!isLocalEnv(parseEnv()) && !args.includes(ALLOW_FLAG)) {
    throw new Error(`shop profile: refusing outside development/test; pass ${ALLOW_FLAG}`)
  }
  const folder = args.find((arg) => !WORDS.includes(arg))
  if (!folder) {
    throw new Error("shop profile: name the profile's folder")
  }
  const loaded = await readProfile(path.resolve(folder))
  if (args.includes(ONLY_LAYOUT)) {
    if (!(await applyProfileLayout(container, loaded, { makeMissingPages: true }))) {
      throw new Error("shop profile: only-layout, but the profile has no layout")
    }
    return
  }
  await applyProfile(container, loaded)
  if (args.includes(HIDE_DEMO)) {
    await hideDemoCategories(container)
  }
}
