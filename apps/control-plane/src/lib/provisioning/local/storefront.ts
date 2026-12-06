import { mkdir } from "node:fs/promises"
import { join, relative } from "node:path"
import type { ShopLayout } from "./layout"
import { writePrivateFile } from "./private-files"
import type { ShopProcess } from "./process"

/**
 * A local shop's storefront (adr/0061 Ek 2026-11-29): `next dev` of
 * `apps/storefront` on the backend's port + 2000, pointed at the shop's own
 * backend, so its panel's "Mağazayı görüntüle", the theme editor's preview
 * and its messages' links open this shop's storefront, never the main
 * development shop's on localhost:8000. Its Next output and tsconfig are the
 * shop's own (`apps/storefront/.shops/<slug>/`): a second `next dev` with the
 * same output would meet the first one's lock, and Next rewrites the
 * tracked tsconfig when it misses its own output's type folders.
 */

/** Backend 9200–9299, panel 10200–10299, storefront 11200–11299 (no 8000/5173/9000/9100). */
export const LOCAL_STOREFRONT_OFFSET = 2000

/** The shop's panel's offset (process.ts `LOCAL_PANEL_OFFSET`), named here for its origin. */
const PANEL_OFFSET = 1000

export const localStorefrontPort = (port: number): number => port + LOCAL_STOREFRONT_OFFSET

/** The shop's storefront's origin on this machine. */
export const localStorefrontOrigin = (port: number): string =>
  `http://localhost:${String(localStorefrontPort(port))}`

/** The shop's own panel's origin on this machine (its backend's port + 1000). */
export const localPanelOrigin = (port: number): string =>
  `http://localhost:${String(port + PANEL_OFFSET)}`

/** The argv its storefront runs with; also what its pid's command line must end with. */
export const storefrontArgs = (layout: ShopLayout, storefrontPort: number): string[] => [
  layout.storefrontNext,
  "dev",
  "--port",
  String(storefrontPort),
]

export const storefrontProcess = (layout: ShopLayout, port: number): ShopProcess => {
  const storefrontPort = localStorefrontPort(port)
  return {
    pidFile: layout.storefrontPidFile,
    logFile: join(layout.logDir, "storefront.log"),
    cwd: layout.storefrontDir,
    args: storefrontArgs(layout, storefrontPort),
    port: storefrontPort,
  }
}

/** Next's `distDir` and `typescript.tsconfigPath` for the shop: relative to the storefront's folder. */
const ownPaths = (layout: ShopLayout) => ({
  distDir: relative(layout.storefrontDir, layout.storefrontBuildDir),
  tsconfig: relative(layout.storefrontDir, layout.storefrontTsconfig),
})

/**
 * The storefront's environment: its backend, its own origin, the panel that
 * frames its previews, its Next output. Every value the storefront's
 * `.env.local` (the main development shop's) could also set is given here:
 * Next never lets a file override a variable the process already has, an
 * empty one included. The publishable key is left empty, so the storefront
 * asks its own backend's `/dev/storefront-key`. The one secret is the
 * shop's `STOREFRONT_IP_SECRET` (the storefront signs the shopper's address
 * with it, its backend checks); never logged.
 */
export function storefrontEnv(
  layout: ShopLayout,
  port: number,
  shop: Readonly<Record<string, string>>,
  base: NodeJS.ProcessEnv = process.env
): Record<string, string> {
  const own = ownPaths(layout)
  return {
    PATH: base["PATH"] ?? "",
    ...(base["HOME"] ? { HOME: base["HOME"] } : {}),
    NODE_ENV: "development",
    NEXT_TELEMETRY_DISABLED: "1",
    // One more dev server per started shop: its heap kept bounded on a developer's machine
    NODE_OPTIONS: "--max-old-space-size=2048",
    MEDUSA_BACKEND_URL: `http://localhost:${String(port)}`,
    STOREFRONT_ORIGIN: localStorefrontOrigin(port),
    STOREFRONT_PUBLISHABLE_KEY: "",
    STOREFRONT_IP_SECRET: shop["STOREFRONT_IP_SECRET"] ?? "",
    PANEL_ORIGIN: localPanelOrigin(port),
    STOREFRONT_DIST_DIR: own.distDir,
    STOREFRONT_TSCONFIG: own.tsconfig,
  }
}

/**
 * The tsconfig the shop's Next reads: the storefront's own, extended, with
 * the type folders Next asks for already listed, so it has nothing to add
 * (and were it to, it writes here, never into the tracked file).
 */
export function storefrontTsconfigText(layout: ShopLayout): string {
  const { distDir } = ownPaths(layout)
  return `${JSON.stringify(
    {
      // Relative to the shop's folder, as tried with Turbopack (16.4)
      extends: relative(layout.storefrontShopDir, join(layout.storefrontDir, "tsconfig.json")),
      include: [`${distDir}/types/**/*.ts`, `${distDir}/dev/types/**/*.ts`],
    },
    null,
    2
  )}\n`
}

/** The shop's storefront folder and its tsconfig, written before each start. */
export async function prepareStorefront(layout: ShopLayout): Promise<void> {
  await mkdir(layout.storefrontShopDir, { recursive: true, mode: 0o700 })
  // Written whole through a temporary file: a link put in its place is replaced, never followed
  await writePrivateFile(layout.storefrontTsconfig, storefrontTsconfigText(layout))
}
