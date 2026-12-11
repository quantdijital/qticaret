import {
  PANEL_FALLBACK_COLOR,
  PANEL_FALLBACK_NAME,
  PANEL_MANIFEST_ICONS,
  panelManifest,
  shortNameOf,
} from "../panel-manifest"
import { ENGINE_STORE_NAME } from "../store-name"

describe("panelManifest", () => {
  it("installs the panel under the shop's name and colour, standalone at the root", () => {
    const manifest = panelManifest({ storeName: " Bıçak Atölyesi ", brandColor: "#AA3311" })
    expect(manifest).toMatchObject({
      id: "/",
      name: "Bıçak Atölyesi",
      start_url: "/",
      scope: "/",
      display: "standalone",
      theme_color: "#aa3311",
      background_color: "#aa3311",
    })
    expect(manifest.icons).toEqual(PANEL_MANIFEST_ICONS)
  })

  it("falls back to the platform's name and colour", () => {
    for (const storeName of [null, undefined, "  ", ENGINE_STORE_NAME]) {
      expect(panelManifest({ storeName, brandColor: null }).name).toBe(PANEL_FALLBACK_NAME)
    }
    expect(panelManifest({ storeName: "A", brandColor: "red" }).theme_color).toBe(
      PANEL_FALLBACK_COLOR
    )
    expect(panelManifest({ storeName: "A", brandColor: "#12345" }).theme_color).toBe(
      PANEL_FALLBACK_COLOR
    )
  })

  it("names icons of the sizes a phone asks for, one of them maskable", () => {
    const icons = panelManifest({ storeName: "A", brandColor: null }).icons
    expect(icons.map((icon) => icon.sizes)).toEqual(expect.arrayContaining(["192x192", "512x512"]))
    expect(icons.some((icon) => icon.purpose === "maskable")).toBe(true)
    expect(icons.every((icon) => icon.src.startsWith("/icons/"))).toBe(true)
  })

  it("carries only the name, the colour and fixed values: nothing else of the shop", () => {
    const manifest = panelManifest({ storeName: "Dükkan", brandColor: "#000000" })
    const text = JSON.stringify(manifest)
    expect(text).not.toMatch(/@|https?:/)
    expect(Object.keys(manifest).sort()).toEqual(
      [
        "background_color",
        "description",
        "dir",
        "display",
        "icons",
        "id",
        "lang",
        "name",
        "orientation",
        "scope",
        "short_name",
        "start_url",
        "theme_color",
      ].sort()
    )
  })
})

describe("shortNameOf", () => {
  it("keeps a short name and cuts a long one at a word", () => {
    expect(shortNameOf("Dükkan")).toBe("Dükkan")
    expect(shortNameOf("Bıçak Atölyesi Ankara")).toBe("Bıçak")
    expect(panelManifest({ storeName: null, brandColor: null }).short_name).toBe("Quant Panel")
  })

  it("cuts a long single word to its first letters", () => {
    expect(shortNameOf("Supercalifragilistic")).toBe("Supercalifra")
  })
})
