import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { LOCALE_ROOTS, isLocaleRoot, isReservedRootSegment } from "../paths"

/**
 * The storefront's own routes answer before the URL registry does: a
 * record whose path starts in one of them would never be reached. Every
 * root segment the storefront serves must be one the backend keeps
 * (docs/13 §2.2, adr/0017 Ek 2026-11-23).
 */

const STOREFRONT = join(__dirname, "../../../../../storefront/src")
const APP = join(STOREFRONT, "app")
const ROUTE_MAP = join(__dirname, "../../../../../../packages/ui/src/routes.ts")
const LOCALE_LIST = join(__dirname, "../../../../../../packages/types/src/locale.ts")

// A route folder holds a page or a route handler somewhere below it
const isRoute = (folder: string): boolean =>
  readdirSync(folder, { withFileTypes: true }).some((entry) =>
    entry.isDirectory()
      ? isRoute(join(folder, entry.name))
      : /^(?:page|route)\.(?:tsx?|jsx?)$/.test(entry.name)
  )

/** The root segments the app router serves; route groups `(x)` are looked into. */
function rootSegments(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const name = entry.name
    // Catch-alls and dynamic segments ask the backend; `_x` is private, `%5Fx` Next's own
    if (!entry.isDirectory() || name.startsWith("[") || /^(?:_|%5F)/i.test(name)) {
      return []
    }
    if (name.startsWith("(") && name.endsWith(")")) {
      return rootSegments(join(folder, name))
    }
    return isRoute(join(folder, name)) ? [name] : []
  })
}

/**
 * The string literals of an exported `const NAME = [...] as const` in the
 * storefront's paths file; a root taken from the route map (`rootOf("cart")`)
 * is the map's, read by `routeMapRoots`.
 */
function listOf(source: string, name: string): string[] {
  const body = new RegExp(`export const ${name} = \\[([\\s\\S]*?)\\] as const`).exec(source)?.[1]
  if (body === undefined) {
    throw new Error(`${name} not found in the storefront's paths file`)
  }
  return [
    ...body
      .replace(/\/\/.*$/gm, "")
      .replace(/\w+\("[^"]*"\)/g, "")
      .matchAll(/"([^"]+)"/g),
  ].map((match) => match[1] ?? "")
}

/** The Turkish root segment of every system page in the storefront's route map (docs/24 B-1). */
function routeMapRoots(): string[] {
  const source = readFileSync(ROUTE_MAP, "utf8")
  return [...source.matchAll(/\btr: "\/([^"/]+)/g)].map((match) => match[1] ?? "")
}

describe("the storefront's own root segments", () => {
  const segments = rootSegments(APP)

  it("finds the app's routes", () => {
    expect(segments).toEqual(expect.arrayContaining(["sepet", "blog", "yasal"]))
  })

  it.each(segments)("keeps /%s reserved in the backend", (segment) => {
    expect(isReservedRootSegment(segment)).toBe(true)
  })

  it("reserves the storefront's system roots, index pages and route map in the backend", () => {
    const source = readFileSync(join(STOREFRONT, "lib/seo/paths.ts"), "utf8")
    const roots = listOf(source, "SYSTEM_ROOTS")
    // The index pages and every other page root come from the route map
    const indexes = routeMapRoots()

    expect(roots.length).toBeGreaterThan(0)
    expect(indexes.length).toBeGreaterThan(0)
    for (const segment of [...roots, ...indexes]) {
      expect([segment, isReservedRootSegment(segment)]).toEqual([segment, true])
    }
  })

  it("mirrors the backend's language roots in the storefront, outside its system roots", () => {
    const source = readFileSync(join(STOREFRONT, "lib/seo/paths.ts"), "utf8")
    // The storefront's roots are the route map's prefixed languages (docs/24 B-2),
    // which are the platform's one list in `@qticaret/types/locale`
    expect(source).toMatch(/export const LOCALE_ROOTS = PREFIXED_LOCALES\b/)
    expect(readFileSync(ROUTE_MAP, "utf8")).toMatch(
      /export const PREFIXED_LOCALES = STOREFRONT_EXTRA_LOCALES\b/
    )
    const mirrored = listOf(readFileSync(LOCALE_LIST, "utf8"), "STOREFRONT_EXTRA_LOCALES")
    const system = listOf(source, "SYSTEM_ROOTS")

    expect(mirrored).toEqual([...LOCALE_ROOTS])
    // `/en` answers as any unknown address until English pages exist (docs/24 §3 "0")
    expect(system.filter((segment) => isLocaleRoot(segment))).toEqual([])
  })
})
