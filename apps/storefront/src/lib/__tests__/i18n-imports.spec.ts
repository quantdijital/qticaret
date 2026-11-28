import { readFileSync, readdirSync } from "node:fs"
import { join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

/**
 * The fixed Turkish `t` of `@/lib/i18n` is the tests' (docs/24 B-3): a
 * page, screen or view that imports it speaks Turkish under `/en` too.
 * They take the request's words (`requestT()`) or the `t` handed to them.
 */
const SRC = fileURLToPath(new URL("../..", import.meta.url))

const isTest = (path: string): boolean =>
  /(^|\/)__tests__\//.test(path) || /\.(spec|test)\.tsx?$/.test(path) || path.startsWith("test/")

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      return entry.name === "node_modules" ? [] : sources(path)
    }
    return /\.tsx?$/.test(entry.name) ? [path] : []
  })
}

/** `import { t } from "@/lib/i18n"` (or `{ MESSAGES, t as words }`), not a type nor another name. */
const FIXED_T =
  /import\s*\{([^}]*)\}\s*from\s*"(@\/lib\/i18n|\.\.?\/(?:\.\.\/)*(?:lib\/)?i18n|\.)"/g

const importsFixedT = (source: string): boolean =>
  [...source.matchAll(FIXED_T)].some((match) =>
    (match[1] ?? "").split(",").some((name) => /^\s*t(\s+as\s+\w+)?\s*$/.test(name))
  )

describe("the fixed Turkish words", () => {
  it("recognizes the import it forbids", () => {
    expect(importsFixedT('import { t } from "@/lib/i18n"')).toBe(true)
    expect(importsFixedT('import { MESSAGES, t as words } from "@/lib/i18n"')).toBe(true)
    expect(importsFixedT('import { wordsIn } from "@/lib/i18n"')).toBe(false)
    expect(importsFixedT('import { requestT } from "@/lib/i18n/request"')).toBe(false)
    expect(importsFixedT('import type { Translate } from "@qticaret/ui"')).toBe(false)
  })

  it("are imported by no page, screen or view, only by tests", () => {
    const offenders = sources(SRC)
      .map((path) => relative(SRC, path))
      .filter((path) => !isTest(path))
      .filter((path) => importsFixedT(readFileSync(join(SRC, path), "utf8")))
    expect(offenders).toEqual([])
  })
})
