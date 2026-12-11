import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  here,
  openPage,
  prepareOutsideTab,
  prepareTab,
  safeBack,
  showFile,
  showOutside,
} from "./open-tab"

const native = vi.hoisted(() => ({ on: false }))

vi.mock("@/features/native/platform", () => ({ isNativeApp: () => native.on }))

const setStandalone = (value: boolean | undefined) => {
  Object.defineProperty(navigator, "standalone", { value, configurable: true })
}

describe("open-tab", () => {
  let go: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    go = vi.spyOn(here, "go").mockImplementation(() => undefined)
    window.history.replaceState(null, "", "/orders/order_1?tab=notes")
  })

  afterEach(() => {
    vi.restoreAllMocks()
    setStandalone(undefined)
    native.on = false
  })

  it("opens a page in a new tab and leaves the panel where it was", () => {
    const tab = { opener: {} as unknown }
    const open = vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window)

    openPage("/print/orders?kind=slip&ids=order_1")

    expect(open).toHaveBeenCalledWith("/print/orders?kind=slip&ids=order_1", "_blank")
    expect(tab.opener).toBeNull()
    expect(go).not.toHaveBeenCalled()
  })

  it("opens the page in the panel's own tab, with the way back, when no tab opens", () => {
    vi.spyOn(window, "open").mockReturnValue(null)

    openPage("/print/orders?kind=slip&ids=order_1")

    expect(go).toHaveBeenCalledWith(
      "/print/orders?kind=slip&ids=order_1&back=%2Forders%2Forder_1%3Ftab%3Dnotes"
    )
  })

  it("comes back only to one of the panel's own pages", () => {
    expect(safeBack("/orders/order_1?tab=notes")).toBe("/orders/order_1?tab=notes")
    expect(safeBack(undefined)).toBeNull()
    expect(safeBack("https://example.com")).toBeNull()
    expect(safeBack("//example.com")).toBeNull()
    expect(safeBack("/\\example.com")).toBeNull()
    expect(safeBack("/\t/example.com")).toBeNull()
    expect(safeBack("javascript:alert(1)")).toBeNull()
  })

  it("fills the tab opened at the click with the file", () => {
    const tab = { opener: {} as unknown, location: { href: "" } }
    vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window)

    const prepared = prepareTab({ blob: true })
    showFile(prepared, "blob:http://localhost/1", "labels.pdf")

    expect(tab.location.href).toBe("blob:http://localhost/1")
    expect(tab.opener).toBeNull()
  })

  it("saves a file made in the browser in iOS's home-screen panel, opening no sheet", () => {
    setStandalone(true)
    const open = vi.spyOn(window, "open")
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined)

    const prepared = prepareTab({ blob: true })
    showFile(prepared, "blob:http://localhost/1", "labels.pdf")

    expect(open).not.toHaveBeenCalled()
    expect(click).toHaveBeenCalledTimes(1)
    const link = click.mock.contexts[0] as HTMLAnchorElement
    expect(link.download).toBe("labels.pdf")
    expect(link.isConnected).toBe(false)
    expect(go).not.toHaveBeenCalled()
  })

  it("still opens a link from the server in iOS's home-screen panel's sheet", () => {
    setStandalone(true)
    const tab = { opener: {} as unknown, location: { href: "" } }
    vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window)

    showFile(prepareTab({ blob: false }), "https://files.example.com/label.pdf", "label.pdf")

    expect(tab.location.href).toBe("https://files.example.com/label.pdf")
  })

  it("goes to a link from the server in this tab when no tab opened", () => {
    showFile(null, "https://files.example.com/label.pdf", "label.pdf")

    expect(go).toHaveBeenCalledWith("https://files.example.com/label.pdf")
  })

  describe("in the store app", () => {
    beforeEach(() => {
      native.on = true
    })

    it("opens a panel page in the app itself, with its way back, trying no tab", () => {
      const open = vi.spyOn(window, "open")

      openPage("/print/orders?kind=slip&ids=order_1")

      expect(open).not.toHaveBeenCalled()
      expect(go).toHaveBeenCalledWith(
        "/print/orders?kind=slip&ids=order_1&back=%2Forders%2Forder_1%3Ftab%3Dnotes"
      )
    })

    it("hands the storefront's preview to the phone's browser, never a tab", () => {
      const open = vi.spyOn(window, "open")

      const tab = prepareOutsideTab()
      showOutside(tab, "https://shop.example.com/?preview=signed")

      expect(open).not.toHaveBeenCalled()
      expect(go).toHaveBeenCalledWith("https://shop.example.com/?preview=signed")
    })

    it("sends nothing but a web address out of the app", () => {
      showOutside(null, "javascript:alert(1)")

      expect(go).not.toHaveBeenCalled()
    })
  })

  describe("the storefront's preview in a browser", () => {
    it("fills the tab opened at the click", () => {
      const tab = { opener: {} as unknown, location: { href: "" } }
      const open = vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window)

      showOutside(prepareOutsideTab(), "https://shop.example.com/?preview=signed")

      expect(open).toHaveBeenCalledWith("about:blank", "_blank")
      expect(tab.location.href).toBe("https://shop.example.com/?preview=signed")
      expect(tab.opener).toBeNull()
      expect(go).not.toHaveBeenCalled()
    })

    it("leaves the panel where it was when the pop-up was blocked", () => {
      vi.spyOn(window, "open").mockReturnValue(null)

      showOutside(prepareOutsideTab(), "https://shop.example.com/?preview=signed")

      expect(go).not.toHaveBeenCalled()
    })
  })
})
