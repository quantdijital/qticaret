import { act, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { InstallCard } from "./install-card"
import { captureInstallPrompt, INSTALL_CARD_KEY } from "./install-prompt"

const ANDROID =
  "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"
const ANDROID_TABLET =
  "Mozilla/5.0 (Linux; Android 15; Pixel Tablet) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1"
const DESKTOP =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

function as(agent: string, { standalone = false } = {}) {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(agent)
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({ matches: standalone && query.includes("standalone") }))
  )
}

/** Chrome's install offer, as the browser fires it; answered with `outcome`. */
function offerInstall(outcome: "accepted" | "dismissed") {
  const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
    prompt: vi.fn(() => Promise.resolve()),
    userChoice: Promise.resolve({ outcome, platform: "web" }),
  })
  act(() => {
    window.dispatchEvent(event)
  })
  return event
}

describe("the install card (adr/0094 Ek 2026-12-11)", () => {
  beforeAll(() => {
    captureInstallPrompt()
  })

  beforeEach(() => {
    window.localStorage.clear()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    act(() => {
      window.dispatchEvent(new Event("appinstalled"))
    })
  })

  it("is not drawn on a computer, a tablet or the panel already on the home screen", () => {
    as(DESKTOP)
    const { unmount } = render(<InstallCard />)
    expect(screen.queryByText("Üst paneli telefona kur")).not.toBeInTheDocument()
    unmount()
    as(ANDROID_TABLET)
    const tablet = render(<InstallCard />)
    expect(screen.queryByText("Üst paneli telefona kur")).not.toBeInTheDocument()
    tablet.unmount()
    as(IPHONE, { standalone: true })
    render(<InstallCard />)
    expect(screen.queryByText("Üst paneli telefona kur")).not.toBeInTheDocument()
  })

  it("tells an iPhone the way through Safari's Share", () => {
    as(IPHONE)
    render(<InstallCard />)
    expect(screen.getByText("Üst paneli telefona kur")).toBeInTheDocument()
    expect(screen.getByText(/Paylaş › Ana Ekrana Ekle/)).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Kur" })).not.toBeInTheDocument()
  })

  it("asks Android's own install question, held from boot, and goes once installed", async () => {
    as(ANDROID)
    const event = offerInstall("accepted")
    expect(event.defaultPrevented).toBe(true)
    const user = userEvent.setup()
    render(<InstallCard />)
    await user.click(screen.getByRole("button", { name: "Kur" }))
    expect(event.prompt).toHaveBeenCalled()
    await waitFor(() => {
      expect(screen.queryByText("Üst paneli telefona kur")).not.toBeInTheDocument()
    })
    expect(window.localStorage.getItem(INSTALL_CARD_KEY)).toBe("1")
  })

  it("points Android to the menu with no question held, or once it was turned down", async () => {
    as(ANDROID)
    const first = render(<InstallCard />)
    expect(screen.getByText(/Uygulamayı yükle/)).toBeInTheDocument()
    first.unmount()
    offerInstall("dismissed")
    const user = userEvent.setup()
    render(<InstallCard />)
    await user.click(screen.getByRole("button", { name: "Kur" }))
    expect(await screen.findByText(/Uygulamayı yükle/)).toBeInTheDocument()
    expect(screen.getByText("Üst paneli telefona kur")).toBeInTheDocument()
  })

  it("closes for good", async () => {
    as(IPHONE)
    const user = userEvent.setup()
    const { unmount } = render(<InstallCard />)
    await user.click(screen.getByRole("button", { name: "Kapat" }))
    expect(screen.queryByText("Üst paneli telefona kur")).not.toBeInTheDocument()
    unmount()
    render(<InstallCard />)
    expect(screen.queryByText("Üst paneli telefona kur")).not.toBeInTheDocument()
  })

  it("draws and closes for the visit with no browser storage at all", async () => {
    as(IPHONE)
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked")
    })
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked")
    })
    const user = userEvent.setup()
    render(<InstallCard />)
    await user.click(screen.getByRole("button", { name: "Kapat" }))
    expect(screen.queryByText("Üst paneli telefona kur")).not.toBeInTheDocument()
  })
})
