import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { PLATFORM_ONLY_FLAGS, matchesSearch } from "./flag-rules"
import { EXTENSIONS } from "./registry"

// Tests run from the package; the backend's registry is the list of flags (adr/0012)
const REGISTRY = join(process.cwd(), "../backend/src/modules/platform-settings/features.ts")

/** Every flag key the backend registers: its `export const NAME = "area.flag"` lines. */
function registeredKeys(): string[] {
  const source = readFileSync(REGISTRY, "utf8")
  return [...source.matchAll(/^export const [A-Z_]+ = "([a-z_]+\.[a-z_]+)"/gm)].map(
    (match) => match[1] ?? ""
  )
}

describe("flag rules", () => {
  it("reads the backend's flags", () => {
    expect(registeredKeys()).toContain("catalog.non_physical")
    expect(registeredKeys().length).toBeGreaterThan(10)
  })

  // Ayarlar > Özellikler is gone (2026-12-12): a flag the shop switches has an entry
  it("gives every registered flag an entry, or names it the platform's", () => {
    const switched = new Set(EXTENSIONS.flatMap((entry) => (entry.flag ? [entry.flag] : [])))
    const platform = new Set<string>(PLATFORM_ONLY_FLAGS)
    const missing = registeredKeys().filter((key) => !switched.has(key) && !platform.has(key))
    expect(missing, "add an entry to EXTENSIONS").toEqual([])
  })

  it("matches every word of a search, Turkish case folded", () => {
    expect(matchesSearch(["Kapıda ödeme", "Müşteri öder"], "KAPIDA")).toBe(true)
    expect(matchesSearch(["İndirim kodu"], "indirim")).toBe(true)
    expect(matchesSearch(["Kapıda ödeme"], "kapıda kargo")).toBe(false)
  })
})
