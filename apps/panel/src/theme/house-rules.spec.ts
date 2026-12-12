import { readFileSync, readdirSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { describe, expect, it } from "vitest"
import en from "../locales/en.json" with { type: "json" }
import tr from "../locales/tr.json" with { type: "json" }

/**
 * Docs/18 §9 held by a test: colours, corners and shadows come from the
 * theme's tokens, and every text is in both languages, Turkish without
 * exclamation marks. A rule broken on purpose is listed with its reason.
 * The shared primitives and patterns keep the same rules in their own
 * package (packages/admin-ui `src/house-rules.spec.ts`).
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

const PALETTE =
  /\b(?:bg|text|border|ring|fill|stroke|from|to|via|outline|divide)-(?:red|green|blue|yellow|orange|amber|lime|emerald|teal|cyan|sky|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone|black|white)(?:-\d{2,3})?\b/g
const HEX = /#[0-9a-fA-F]{6}\b/g
const PX_CORNER = /\brounded(?:-[a-z]+)?-\[\d+px\]/g

// Colours that are not the theme's on purpose
const ALLOWED: Record<string, string> = {
  // A sent e-mail is drawn on white, as a mail program shows it
  "features/settings/components/template-preview-card.tsx bg-white": "e-mail preview",
  "features/bulk-messages/editor/email-frame.tsx bg-white": "e-mail preview",
  // Cameras read dark modules on white, whatever the theme
  "features/security/components/authenticator-link.tsx bg-white": "QR code",
  "features/settings/components/etbis-qr-field.tsx bg-white": "QR code",
  // A look's miniature draws the shop's colours, its words white on them as the shop shows them
  "features/storefront/gallery/design-thumb.tsx bg-white": "look miniature",
  "features/storefront/gallery/thumb-blocks.tsx bg-white": "look miniature",
  "features/storefront/gallery/design-frame.tsx bg-white": "storefront page behind a look preview",
  // A provider's own mark sits on white, as its usage rules ask (public/marks/README.md)
  "features/extensions/components/extension-mark.tsx bg-white": "brand mark tile",
  // The browser's colour input takes a hex value only
  "features/settings/components/appearance-fields.tsx #000000": "colour input",
  // A value saved for the shop's e-mails (their colour), never the panel's look
  "features/bulk-messages/design/brand.ts #111827": "e-mail colour value",
  // The store app's opening animation draws the platform's own mark (docs/marka), not a shop's theme
  "features/native/intro/intro-markup.ts #131311": "brand mark ink",
  "features/native/intro/intro-markup.ts #EE4E29": "brand mark slash",
}

function breaches(pattern: RegExp, skip: (path: string) => boolean = () => false): string[] {
  return sources().flatMap((path) => {
    const file = relative(SRC, path)
    if (skip(file)) {
      return []
    }
    const text = readFileSync(path, "utf8")
    return [...new Set(text.match(pattern) ?? [])]
      .map((found) => `${file} ${found}`)
      .filter((entry) => !(entry in ALLOWED))
  })
}

interface Tree {
  [key: string]: string | string[] | Tree
}

/** Each text with its key; a list of words (an example's suggestions) as one text. */
function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key
    if (typeof value === "string") {
      return [[path, value] as [string, string]]
    }
    return Array.isArray(value)
      ? [[path, value.join(" ")] as [string, string]]
      : leaves(value, path)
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

describe("the panel's house rules (docs/18 §9)", () => {
  it("takes colours and corners from the theme", () => {
    expect(breaches(PALETTE)).toEqual([])
    // The theme engine and its charts define the colours
    expect(breaches(HEX, (file) => file.startsWith("theme/"))).toEqual([])
    expect(breaches(PX_CORNER)).toEqual([])
  })

  it("types numbers in the panel's own field, never the browser's spinner", () => {
    // The owner, 2026-11-03: "artır azalt ikonları default ikonlar olarak geliyor"
    // (NumberField itself is @qticaret/admin-ui's)
    expect(breaches(/<Input\b[^>]*\btype="number"/g)).toEqual([])
    expect(breaches(/<input\b[^>]*\btype="number"/g)).toEqual([])
  })

  it("shows an example in every text field", () => {
    // The owner, 2026-11-26: "paneldeki inputların büyük çoğunluğunda placeholder yok". The
    // example is a value or a format (ornek@alanadi.com, 0532 123 45 67), never the label again.
    // A field with nothing to show says why in a `// placeholder-exempt: …` line inside its tag
    // (a password or a one-time code). The `placeholder` word inside the tag counts, so that
    // comment does too.
    expect(fieldsWithoutExample()).toEqual([])
  })

  it("opens a record in the standard window, never in a sheet of its own", () => {
    // The owner, 2026-11-06: a row opens one window on the size scale; 2026-12-11: that window is
    // admin-ui's side panel (`DialogContent`), a bottom sheet on a phone. The phone's menu
    // (admin-ui's sidebar) and the full-screen theme editor's own drawers stay sheets. The
    // assistant opens no record: it is a side panel by the owner's wish (adr/0079, "like VS
    // Code's side bar"), on the phone a sheet. "Sayfayı düzenle" opens no record either: it
    // arranges the product page, which follows it behind (the owner, 2026-11-25: not a modal).
    const drawers = new Set([
      "features/storefront/editor/editor-shell.tsx",
      "features/storefront/editor/revisions-sheet.tsx",
      "features/assistant/assistant-panel.tsx",
      // the chat page on a phone: its list of conversations slides in like the menu (no record)
      "features/chat/components/chat-history-sheet.tsx",
      "features/products/layout/layout-sheet.tsx",
      // Eklentiler's detail: the side panel the panel's dialogs are moving to (2026-12-12)
      "features/extensions/components/extension-sheet.tsx",
    ])
    expect(breaches(/from "@qticaret\/admin-ui\/ui\/sheet"/g, (file) => drawers.has(file))).toEqual(
      []
    )
  })

  it("opens no window in the middle of the screen", () => {
    // The owner, 2026-12-11: "ortada 'laps' diye görünmesi hoşuma gitmiyor". A record's window is
    // the side panel, a question opens beside its button. A centred box is left only where the
    // whole screen is the thing: the bulk e-mail's full-screen editor.
    const centred = new Set(["features/bulk-messages/design/full-screen-editor.tsx"])
    expect(breaches(/placement="center"/g, (file) => centred.has(file))).toEqual([])
  })

  it("moves quietly: no transition-all, no fade on content, nothing slow (docs/18 §2)", () => {
    // The owner, 2026-12-12: "sekmeden yeniye geçerken opaklık düşerek geçiyor gibi saçma bir
    // efekt var … gereksiz animasyon kullanılmamalı". Properties are named; content never fades
    // in, out or dims while it loads; a menu or panel takes 200 ms at most. Only a window's
    // backdrop (`bg-(--overlay)`) fades.
    expect(breaches(/\btransition-all\b/g)).toEqual([])
    expect(breaches(/\b(?:isPlaceholderData|stale)\b[^\n]{0,40}\bopacity-\d+/g)).toEqual([])
    expect(
      breaches(/\bduration-(?:[3-9]\d{2}|\d{4,}|\[(?:2[1-9]\d|[3-9]\d{2}|\d{4,})ms\])/g)
    ).toEqual([])
    const fades = sources().flatMap((path) =>
      readFileSync(path, "utf8")
        .split("\n")
        .filter((line) => /\bfade-(?:in|out)\b/.test(line) && !line.includes("bg-(--overlay)"))
        .map((line) => `${relative(SRC, path)} ${line.trim().slice(0, 80)}`)
    )
    expect(fades).toEqual([])
  })

  it("changes screens at once: no view transition, on a phone neither (docs/18 §2)", () => {
    // The owner, 2026-12-12: "sağdan/soldan kayma gibi saçma animasyonlar istemiyoruz"
    expect(breaches(/\b(?:startViewTransition|viewTransition|defaultViewTransition)\b/g)).toEqual(
      []
    )
    const styles = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const path = join(dir, name)
        if (statSync(path).isDirectory()) {
          return styles(path)
        }
        return name.endsWith(".css") &&
          /view-transition-(?:name|class)/.test(readFileSync(path, "utf8"))
          ? [relative(SRC, path)]
          : []
      })
    expect(styles(SRC)).toEqual([])
  })

  it("puts a notice's buttons in AlertAction and its icon level with the first line", () => {
    // The owner, 2026-11-09: "ikon ile metin yatayda hizalanmamış". Words and buttons in one
    // centred flex row put the words 6 px under the icon; `AlertAction` centres the buttons on
    // the first line instead.
    expect(breaches(/<AlertDescription\b[^>]*className="[^"]*items-center/g)).toEqual([])
    // An icon pushed down by a fixed amount fits one line height only: `h-lh` fits them all
    expect(breaches(/\[&>svg\]:translate-y-[\w.[\]-]+/g)).toEqual([])
  })

  it("keeps a character counter in its field's frame", () => {
    // The owner, 2026-12-11: the short description's counter "kartın içinde havada kalmış gibi".
    // A count of characters is admin-ui's FieldCounter, set in the field by CountedField (or in
    // the frame of what it counts, as the editor's); never a loose "84/160" line under a field.
    const ratios = new Set([
      // translated / required languages of a record: a progress figure, not a field's count
      "features/translations/components/missing-translations.tsx }/{",
      // the assistant's message box (Oğuzhan's chat work): its limit shows only once near, in the
      // line under the box beside the keyboard hint, the box having no frame of its own to hold it
      "features/chat/components/chat-composer.tsx } / {",
    ])
    expect(
      breaches(/\}\/\{|\} \/ \{/g, (file) => !file.endsWith(".tsx")).filter(
        (entry) => !ratios.has(entry)
      )
    ).toEqual([])
    // Nor a counter in words ("{{count}} / {{max}} karakter")
    expect(
      leaves(tr)
        // the AI notes' card totals all its notes in its header: no one field's count
        .filter(([key]) => key !== "ai.notes.counter")
        .filter(([, text]) => /\{\{\w+\}\} ?\/ ?\{\{\w+\}\} karakter/.test(text))
        .map(([key]) => key)
    ).toEqual([])
  })

  it("has every text in Turkish and English, Turkish without exclamation marks", () => {
    const turkish = leaves(tr)
    expect(turkish.map(([key]) => key).sort()).toEqual(
      leaves(en)
        .map(([key]) => key)
        .sort()
    )
    expect(turkish.filter(([, text]) => text.includes("!")).map(([key]) => key)).toEqual([])
  })
})
