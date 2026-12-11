import { describe, expect, it } from "vitest"
import { previewAddress, previewPathIn, storefrontHome } from "./preview-url"

describe("where 'Mağazayı görüntüle' goes", () => {
  it("opens the bound domain over https, whatever else is known", () => {
    expect(
      storefrontHome("magaza.example.com", "https://vitrin.example.net", "http://localhost:8000")
    ).toBe("https://magaza.example.com")
    expect(storefrontHome("magaza.example.com", null, null)).toBe("https://magaza.example.com")
  })

  it("opens the address the backend gives while no domain is bound, before the dev fallback", () => {
    expect(storefrontHome(null, "https://vitrin.example.net", "http://localhost:8000")).toBe(
      "https://vitrin.example.net"
    )
    expect(storefrontHome("", "http://localhost:8000", null)).toBe("http://localhost:8000")
  })

  it("falls back to the storefront it frames only when the backend gives nothing usable", () => {
    expect(storefrontHome(null, null, "http://localhost:8000")).toBe("http://localhost:8000")
    expect(storefrontHome(undefined, undefined, "http://localhost:8000")).toBe(
      "http://localhost:8000"
    )
    expect(storefrontHome(null, "javascript:alert(1)", "http://localhost:8000")).toBe(
      "http://localhost:8000"
    )
  })

  it("refuses an address out of shape: another scheme, no scheme, or more than an origin", () => {
    expect(storefrontHome(null, null, null)).toBeNull()
    for (const served of [
      "javascript:alert(1)",
      "data:text/html,x",
      "//vitrin.example.com",
      "vitrin.example.com",
      "https://",
    ]) {
      expect(storefrontHome(null, served, null)).toBeNull()
    }
    // A path or query never rides along
    expect(storefrontHome(null, "https://vitrin.example.net/yol?x=1", null)).toBe(
      "https://vitrin.example.net"
    )
    for (const host of ["magaza.example.com/yol", "kisi@kotu.example", "bozuk host"]) {
      expect(storefrontHome(host, "https://vitrin.example.net", null)).toBeNull()
    }
  })
})

describe("the preview's address as the server signs it, no origin configured in the panel", () => {
  const path = "/onizleme/sfl_abc.x.y"

  it("opens the shop's domain when one is bound", () => {
    expect(previewAddress({ path, url: `https://magaza.example.com${path}` }, null)).toBe(
      `https://magaza.example.com${path}`
    )
  })

  it("opens the platform storefront the server names while no domain is bound", () => {
    expect(previewAddress({ path, url: `https://vitrin.example.net${path}` }, null)).toBe(
      `https://vitrin.example.net${path}`
    )
  })

  it("has none when the server knows no address either (the 'address needed' message)", () => {
    expect(previewAddress({ path, url: path }, null)).toBeNull()
  })
})

describe("the preview's address in a storefront language (adr/0089 Ek C5)", () => {
  const SIGNED = {
    path: "/onizleme/sfs_abc.x.y",
    url: "https://magaza.example.com/onizleme/sfs_abc.x.y",
  }

  it("keeps the Turkish address as it was", () => {
    expect(previewAddress(SIGNED, "http://localhost:8000", "/urun/a")).toBe(
      "http://localhost:8000/onizleme/sfs_abc.x.y?sayfa=%2Furun%2Fa"
    )
    expect(previewAddress(SIGNED, null, null, null, "tr")).toBe(SIGNED.url)
  })

  it("opens the preview under the language's prefix, page and draft page kept", () => {
    expect(previewAddress(SIGNED, "http://localhost:8000", "/urun/a", "cnt_1", "en")).toBe(
      "http://localhost:8000/en/preview/sfs_abc.x.y?sayfa=%2Furun%2Fa&icerik=cnt_1"
    )
    expect(previewAddress(SIGNED, null, null, null, "en")).toBe(
      "https://magaza.example.com/en/preview/sfs_abc.x.y"
    )
  })

  it("moves only the preview's own folder, and no language it does not know", () => {
    expect(previewPathIn("/onizleme/sfl_1.a.b", "en")).toBe("/en/preview/sfl_1.a.b")
    expect(previewPathIn("/onizlemeler/x", "en")).toBe("/onizlemeler/x")
    expect(previewPathIn("/onizleme/sfl_1.a.b", "de")).toBe("/onizleme/sfl_1.a.b")
  })
})
