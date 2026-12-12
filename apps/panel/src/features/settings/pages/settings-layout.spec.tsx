import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { SettingsHomePage } from "./settings-home-page"
import { SettingsLayout } from "./settings-layout"

const path = vi.hoisted(() => ({ current: "/settings/sms/netgsm" }))
// What the signed-in role may (adr/0040): the owner unless a test says otherwise
const staff = vi.hoisted(() => ({ allowed: (capability: string) => capability !== "" }))

vi.mock("@/features/auth/api/staff", () => ({
  useCapabilities: () => staff.allowed,
}))

// The package's flags: Trendyol on unless a test says otherwise
const flags = vi.hoisted(() => ({ on: new Set(["marketplaces.trendyol"]) }))

vi.mock("@/features/settings/api/features", () => ({
  useFeatureLookup: () => (key: string) => flags.on.has(key),
}))

// Links as plain anchors and the address from the test: rendered without a router
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children, ...props }: { to: string; children: ReactNode }) => {
    // activeOptions is the router's, not an attribute of the anchor
    const rest = Object.fromEntries(
      Object.entries(props).filter(([name]) => name !== "activeOptions")
    )
    return (
      <a href={to} {...rest}>
        {children}
      </a>
    )
  },
  Outlet: () => null,
  useNavigate: () => vi.fn(),
  useRouterState: ({ select }: { select: (state: { location: { pathname: string } }) => string }) =>
    select({ location: { pathname: path.current } }),
}))

describe("Settings menu", () => {
  it("shows every group open with its sections, the current page marked, and closes one on a click", async () => {
    render(<SettingsLayout />)

    const shop = screen.getByRole("button", { name: "Mağaza" })
    // E-mail and SMS joined Mağaza (the owner, 2026-12-12): two groups
    expect(screen.queryByRole("button", { name: "İletişim ve pazarlama" })).toBeNull()
    for (const name of ["Mağaza", "Sistem"]) {
      expect(screen.getByRole("button", { name })).toHaveAttribute("aria-expanded", "true")
    }
    // An SMS provider's page belongs to E-mail and SMS, where SMS is a tab
    expect(screen.getByRole("link", { name: "E-posta ve SMS" })).toHaveAttribute(
      "aria-current",
      "page"
    )
    expect(screen.getByRole("link", { name: "Görünüm" })).toHaveAttribute(
      "href",
      "/settings/appearance"
    )

    await userEvent.click(shop)
    expect(shop).toHaveAttribute("aria-expanded", "false")
    expect(screen.queryByRole("link", { name: "Görünüm" })).toBeNull()
  })

  // jsdom has no layout: this pins the classes that keep a banner over the page from making
  // a short settings page scroll (the menu never sets the row's height) and hide its bar
  it("never sets the page's height and scrolls without a bar", () => {
    render(<SettingsLayout />)

    const menu = screen.getByRole("navigation", { name: "Ayarlar" })
    expect(menu).toHaveClass("lg:[contain:size]", "lg:self-stretch", "lg:scrollbar-none")
    expect(menu).not.toHaveClass("lg:self-start")
  })
})

describe("Settings home", () => {
  it("links every section under its group, with a line on what it holds", () => {
    render(<SettingsHomePage />)

    // Kargo ve teslimat, KDV oranları and Ürün özellikleri are menu items (the owner, 2026-12-12)
    expect(screen.queryByRole("heading", { name: "Satış ve teslimat" })).toBeNull()
    for (const name of [/Kargo ve teslimat/, /KDV oranları/, /Ürün özellikleri/]) {
      expect(screen.queryByRole("link", { name })).toBeNull()
    }
    // F14: moving the shop in, the owner's
    expect(screen.getByRole("link", { name: /Taşıma.*yönlendirin/ })).toHaveAttribute(
      "href",
      "/settings/migration"
    )
    // Accounting, warehouses and SMS are tabs of invoices, shipping and e-mail now; the
    // storefront's parts are under Storefront in the main menu (adr/0049)
    // adr/0061 Ek C14: Subscription joined the system group; maintenance came from the
    // storefront preferences (the owner, 2026-11-16)
    // adr/0071 §13: AI joined the system group
    // Ekip is a tab of Güvenlik and İşler one of Denetim kaydı (the owner, 2026-11-23)
    // adr/0061 Ek "Destek talepleri": Destek joined the system group (the owner's)
    // adr/0092: Pazaryerleri joined the selling group; it, Ödeme, Pazarlama and
    // Entegrasyonlar moved to Eklentiler (2026-12-12)
    // Yapay zekâ and Özellikler went to Eklentiler too (2026-12-12)
    expect(screen.getAllByRole("link")).toHaveLength(12)
    expect(screen.queryByRole("link", { name: /^Ekip/ })).toBeNull()
    expect(screen.queryByRole("link", { name: /^İşler/ })).toBeNull()
    expect(screen.getByRole("link", { name: /Güvenlik.*ekip üyeleri/ })).toHaveAttribute(
      "href",
      "/settings/security"
    )
    expect(screen.queryByRole("link", { name: /Yapay zekâ/ })).toBeNull()
    expect(screen.queryByRole("link", { name: /Özellikler/ })).toBeNull()
    expect(screen.getByRole("link", { name: /Bakım modu/ })).toHaveAttribute(
      "href",
      "/settings/maintenance"
    )
    expect(screen.getByRole("link", { name: /Abonelik.*limitler/ })).toHaveAttribute(
      "href",
      "/settings/subscription"
    )
    expect(screen.queryByRole("link", { name: /^Vitrin/ })).toBeNull()
    // SEO's one home (the owner, 2026-11-23): its line says what is inside
    expect(
      screen.getByRole("link", { name: /^SEO.*Öneriler, denetim, yönlendirmeler, site araması/ })
    ).toHaveAttribute("href", "/settings/seo")
  })

  it("offers operations staff only what they may use: no settings to change", () => {
    staff.allowed = (capability) => ["orders", "stock", "moderation"].includes(capability)
    render(<SettingsHomePage />)

    // Integrations show the shop's set-up and its failures: those who set it up (F12.2).
    // Maintenance shows them whether the storefront is dark, its switch read-only, as the
    // storefront preferences page did (adr/0053). Denetim kaydı, with its jobs, is not
    // theirs (the owner, 2026-11-23). SEO's daily work is theirs as it was under Pazarlama;
    // its settings tabs are not (the owner, 2026-11-23)
    expect(screen.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "/settings/maintenance",
      "/settings/seo",
      "/settings/security",
    ])
    expect(screen.queryByRole("heading", { name: "Satış ve teslimat" })).toBeNull()
    staff.allowed = () => true
  })

  it("leaves the connected services to Eklentiler: nothing reachable twice", () => {
    flags.on = new Set(["marketplaces.trendyol", "marketplaces.n11"])
    render(<SettingsHomePage />)
    for (const path of [
      "/settings/payments",
      "/settings/marketing",
      "/settings/integrations",
      "/settings/marketplaces/trendyol",
    ]) {
      expect(
        screen.getAllByRole("link").filter((link) => link.getAttribute("href") === path)
      ).toEqual([])
    }
    flags.on = new Set(["marketplaces.trendyol"])
  })
})
