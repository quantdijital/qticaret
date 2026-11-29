// @vitest-environment jsdom
import { act } from "react"
import type { ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { BAND_CLOSED_KEY, LanguagesProvider } from "@qticaret/ui/hooks/use-languages"
import type { LanguagesValue } from "@qticaret/ui/hooks/use-languages"
import { languageLinksOf } from "@qticaret/ui/lib/languages"
import { languageSetupOf } from "@/lib/views/languages"
import { LanguageBand } from "../../../../../packages/themes/atolye/src/frame/LanguageBand"
import { LanguageSwitch } from "../../../../../packages/themes/atolye/src/frame/LanguageSwitch"

/*
 * The language switcher and band (docs/24 B-6, §5 row 1, K2): links only
 * while the shop serves more than one language; the band only in the
 * browser, never for a crawler, and closing it only hides it.
 */

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const BROWSER = "Mozilla/5.0 (Macintosh) AppleWebKit/605 Safari/605"
const GOOGLEBOT = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"

const english = languageSetupOf({ storefront_locales: ["en"] })
const valueOn = (path: string, current: "tr" | "en" = "tr"): LanguagesValue => ({
  current,
  links: languageLinksOf(path, current, english.locales),
  band: english.band,
})
const OFF: LanguagesValue = { current: "tr", links: [], band: null }

const withLanguages = (value: LanguagesValue, node: ReactNode) => (
  <LanguagesProvider value={value}>{node}</LanguagesProvider>
)

function browserSays(agent: string, languages: string[]) {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(agent)
  vi.spyOn(navigator, "languages", "get").mockReturnValue(languages)
}

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  window.localStorage.clear()
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => {
    root.unmount()
  })
  host.remove()
  vi.restoreAllMocks()
})

describe("languageSetupOf", () => {
  it("serves no language and no band for a shop without one, or no answer", () => {
    expect(languageSetupOf(null)).toEqual({ locales: [], band: null })
    expect(languageSetupOf({ storefront_locales: [] })).toEqual({ locales: [], band: null })
    expect(languageSetupOf({ storefront_locales: ["xx", "tr"] })).toEqual({
      locales: [],
      band: null,
    })
  })

  it("gives the band's words in each served language, none when off or in a preview", () => {
    expect(english.locales).toEqual(["en"])
    expect(english.band?.en?.text).toBe("This page is available in English")
    expect(english.band?.tr?.link).toBe("Türkçe görüntüle")
    expect(languageSetupOf({ storefront_locales: ["en"], language_banner: false }).band).toBeNull()
    expect(languageSetupOf({ storefront_locales: ["en"] }, true).band).toBeNull()
  })
})

describe("LanguageSwitch", () => {
  it("draws nothing while the shop serves one language, or where it is switched off", () => {
    expect(renderToString(<LanguageSwitch place="footer" label="Dil" />)).toBe("")
    expect(renderToString(withLanguages(OFF, <LanguageSwitch place="header" label="Dil" />))).toBe(
      ""
    )
    expect(
      renderToString(
        withLanguages(valueOn("/sepet"), <LanguageSwitch place="footer" show={false} label="Dil" />)
      )
    ).toBe("")
  })

  it("links the same system page in the other language with hreflang and lang, in the server's HTML", () => {
    const html = renderToString(
      withLanguages(valueOn("/sepet"), <LanguageSwitch place="footer" label="Dil" />)
    )
    host.innerHTML = html
    const links = [...host.querySelectorAll("a")]
    expect(links.map((link) => link.getAttribute("href"))).toEqual(["/sepet", "/en/cart"])
    expect(links[1]?.getAttribute("hreflang")).toBe("en")
    expect(links[1]?.getAttribute("lang")).toBe("en")
    expect(links[1]?.textContent).toBe("English")
    expect(links[0]?.getAttribute("aria-current")).toBe("true")
    expect(host.querySelector("nav")?.getAttribute("aria-label")).toBe("Dil")
  })

  it("offers only the other languages in the header, a record page to the language's home", () => {
    host.innerHTML = renderToString(
      withLanguages(valueOn("/urun/kamp-bicagi"), <LanguageSwitch place="header" label="Dil" />)
    )
    expect([...host.querySelectorAll("a")].map((link) => link.getAttribute("href"))).toEqual([
      "/en",
    ])
  })
})

describe("LanguageBand", () => {
  const band = () =>
    withLanguages(valueOn("/sepet"), <LanguageBand label="Dil önerisi" aboveBottomBar={false} />)

  it("is never in the server's HTML", () => {
    browserSays(BROWSER, ["en-GB"])
    expect(renderToString(band())).toBe("")
  })

  it("offers the visitor's language in that language, kept out of snippets", () => {
    browserSays(BROWSER, ["en-GB", "en"])
    act(() => {
      root.render(band())
    })
    const aside = host.querySelector("aside")
    expect(aside?.textContent).toContain("This page is available in English")
    expect(aside?.hasAttribute("data-nosnippet")).toBe(true)
    expect(aside?.getAttribute("lang")).toBe("en")
    expect(aside?.querySelector("a")?.getAttribute("href")).toBe("/en/cart")
  })

  it("is not drawn for a crawler, a reader of the page's language or a shop that turned it off", () => {
    browserSays(GOOGLEBOT, ["en"])
    act(() => {
      root.render(band())
    })
    expect(host.querySelector("aside")).toBeNull()
    browserSays(BROWSER, ["tr-TR", "en"])
    act(() => {
      root.render(band())
    })
    expect(host.querySelector("aside")).toBeNull()
    browserSays(BROWSER, ["en"])
    act(() => {
      root.render(
        withLanguages(
          { ...valueOn("/sepet"), band: null },
          <LanguageBand label="Dil önerisi" aboveBottomBar={false} />
        )
      )
    })
    expect(host.querySelector("aside")).toBeNull()
  })

  it("only hides when closed: the address stays, the choice is remembered for the band alone", () => {
    browserSays(BROWSER, ["en"])
    const before = window.location.href
    act(() => {
      root.render(band())
    })
    act(() => {
      host.querySelector<HTMLButtonElement>("aside button")?.click()
    })
    expect(host.querySelector("aside")).toBeNull()
    expect(window.location.href).toBe(before)
    expect(window.localStorage.getItem(BAND_CLOSED_KEY)).toBe("closed")
    expect(document.cookie).toBe("")
    // The next page does not offer it again
    act(() => {
      root.unmount()
    })
    root = createRoot(host)
    act(() => {
      root.render(band())
    })
    expect(host.querySelector("aside")).toBeNull()
  })
})
