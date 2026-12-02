import { readFileSync, readdirSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { describe, expect, it } from "vitest"

/**
 * Docs/18 §9 held by a test for the control plane's panel, as the shop
 * panel's own `src/theme/house-rules.spec.ts` holds it there: every text
 * field shows an example (the owner, 2026-11-26), added in stage one of
 * the redesign. A field with nothing to show says why in a
 * `// placeholder-exempt: …` line inside its tag.
 */

// Tests run from the package
const SRC = join(process.cwd(), "src")

function sources(dir = SRC): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) {
      return sources(path)
    }
    return /\.tsx?$/.test(name) && !/\.spec\.tsx?$/.test(name) ? [path] : []
  })
}

// Fields that need no example: the browser draws them, or they hold no words
const NO_EXAMPLE_TYPES = new Set([
  "hidden",
  "checkbox",
  "radio",
  "file",
  "color",
  "date",
  "datetime-local",
  "time",
  "password",
  "range",
])

/** Where a JSX opening tag that starts at `from` ends, past braces and quoted values. */
function tagEnd(text: string, from: number): number {
  let depth = 0
  let quote: string | null = null
  for (let at = from; at < text.length; at++) {
    const char = text.charAt(at)
    if (quote) {
      quote = char === quote ? null : quote
    } else if (depth === 0 && (char === '"' || char === "'")) {
      quote = char
    } else if (char === "{") {
      depth++
    } else if (char === "}") {
      depth--
    } else if (char === ">" && depth === 0 && text.charAt(at - 1) !== "=") {
      return at
    }
  }
  return text.length
}

/** Each text field (`<Input>`, `<Textarea>`) without an example, as `file:line`. */
function fieldsWithoutExample(): string[] {
  return sources().flatMap((path) => {
    const file = relative(SRC, path)
    if (!file.endsWith(".tsx")) {
      return []
    }
    const text = readFileSync(path, "utf8")
    return [...text.matchAll(/<(?:Input|Textarea)\b/g)].flatMap((found) => {
      const tag = text.slice(found.index, tagEnd(text, found.index) + 1)
      const type = /\btype="([^"]+)"/.exec(tag)?.[1]
      const exempt =
        /\bplaceholder\b/.test(tag) ||
        (type !== undefined && NO_EXAMPLE_TYPES.has(type)) ||
        // Shows a value, takes none
        /\breadOnly(?:\s|\/|>|=\{true\})/.test(tag)
      return exempt ? [] : [`${file}:${text.slice(0, found.index).split("\n").length}`]
    })
  })
}

describe("the control plane panel's house rules (docs/18 §9)", () => {
  it("shows an example in every text field", () => {
    // The example is a value or a format (ornek@alanadi.com, 0532 123 45 67), never the
    // label again; a password or a one-time code says why it has none
    expect(fieldsWithoutExample()).toEqual([])
  })
})
