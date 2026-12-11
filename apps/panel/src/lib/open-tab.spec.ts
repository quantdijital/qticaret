import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { here, openPage, prepareTab, safeBack, showFile } from "./open-tab"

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
})
