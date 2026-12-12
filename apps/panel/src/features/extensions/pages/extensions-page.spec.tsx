import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { FIXTURE_ANSWERS } from "../extensions.fixtures"
import { ExtensionsPage } from "./extensions-page"

const fetchMock = vi.hoisted(() => vi.fn())
const search = vi.hoisted(() => ({ current: {} }))
const navigate = vi.hoisted(() => vi.fn())

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
// Links as plain anchors with their params and search filled in: no router here
vi.mock("@tanstack/react-router", () => ({
  linkOptions: (options: unknown) => options,
  useSearch: () => search.current,
  useNavigate: () => navigate,
  Link: ({
    to,
    params,
    search: query,
    children,
    ...rest
  }: {
    to: string
    params?: Record<string, string>
    search?: Record<string, string>
    children: ReactNode
  }) => {
    const path = to.replace(/\$(\w+)/g, (_, name: string) => params?.[name] ?? "")
    const tail =
      query && Object.keys(query).length > 0 ? `?${new URLSearchParams(query).toString()}` : ""
    return (
      <a href={`${path}${tail}`} {...rest}>
        {children}
      </a>
    )
  },
}))

const OWNER = { role: "owner", can: { settings: true, migration: true, audit: false } }
const ADMIN = { role: "admin", can: { settings: true, migration: false, audit: false } }

function serve(staff: typeof OWNER = OWNER) {
  fetchMock.mockImplementation((url: string, init?: { method?: string }) => {
    if (url === "/admin/staff/me") {
      return Promise.resolve(staff)
    }
    if (init?.method === "POST") {
      return Promise.resolve({ feature: { key: "x", enabled: true } })
    }
    const answer = FIXTURE_ANSWERS[url]
    return answer === undefined ? Promise.reject(new Error(`no ${url}`)) : Promise.resolve(answer)
  })
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <ExtensionsPage />
    </QueryClientProvider>
  )
}

const section = (name: string) => {
  const heading = screen.getByRole("heading", { name })
  const found = heading.closest("section")
  if (!found) {
    throw new Error(`no section ${name}`)
  }
  return found
}

describe("ExtensionsPage", () => {
  beforeEach(() => {
    fetchMock.mockReset()
    navigate.mockReset()
    search.current = {}
  })

  it("lists the entries by category with where each stands", async () => {
    serve()
    renderPage()
    await screen.findByText("En çok 9 taksit")
    const payments = section("Ödeme")
    expect(within(payments).getByText("En çok 9 taksit")).toBeInTheDocument()
    expect(within(payments).getByText("Ziraat Bankası · 24 saat süre")).toBeInTheDocument()
    expect(within(payments).getByRole("button", { name: "Bağla: iyzico" })).toBeInTheDocument()
    // Foreign sales wait for the platform's legal step: a held switch, its reason said
    expect(within(payments).getByRole("switch", { name: "Yurt dışı satış" })).toBeDisabled()
    expect(within(payments).getByText("Platform açınca kullanılır")).toBeInTheDocument()
    // A carrier the overview does not offer is not listed
    expect(within(section("Kargo")).queryByText("DHL eCommerce")).toBeNull()
  })

  it("puts what waits for the shop on top, each with its action on the entry's Kurulum", async () => {
    serve()
    renderPage()
    const box = await screen.findByRole("region", { name: "Sizi bekleyenler" })
    expect(await within(box).findByText("· Barkod aralığında 40 numara kaldı")).toBeInTheDocument()
    expect(within(box).getByRole("link", { name: "Aralık ekle" })).toHaveAttribute(
      "href",
      "/extensions/ptt?part=setup"
    )
    expect(within(box).getByRole("link", { name: "Hesabı bağla" })).toHaveAttribute(
      "href",
      "/extensions/trendyol?part=setup"
    )
    expect(screen.getByText("2 eklentide eksik var")).toBeInTheDocument()
  })

  it("shows the connected services as cards, each a link to its page", async () => {
    serve()
    renderPage()
    await screen.findByRole("heading", { name: "Bağlı hizmetler" })
    const list = within(section("Bağlı hizmetler"))
    expect(list.getByRole("link", { name: /PayTR/ })).toHaveAttribute("href", "/extensions/paytr")
    expect(list.getByRole("link", { name: /Aras Kargo/ })).toHaveAttribute(
      "href",
      "/extensions/aras"
    )
  })

  it("turns a flag with the same call as Ayarlar > Özellikler", async () => {
    serve()
    renderPage()
    const toggle = await screen.findByRole("switch", { name: "Kapıda ödeme" })
    fireEvent.click(toggle)
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/admin/features/payments.cash_on_delivery", {
        method: "POST",
        body: { enabled: true },
      })
    })
  })

  it("asks before collections go off, as Özellikler does", async () => {
    serve()
    renderPage()
    fireEvent.click(await screen.findByRole("switch", { name: "Koleksiyonlar" }))
    expect(await screen.findByRole("alertdialog")).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalledWith(
      "/admin/features/catalog.collections",
      expect.anything()
    )
  })

  it("holds an owner-only switch for an admin, and hides the migration", async () => {
    serve(ADMIN)
    renderPage()
    expect(await screen.findByRole("switch", { name: "Yorum ve sorular" })).toBeDisabled()
    expect(screen.queryByRole("heading", { name: "Taşıma" })).toBeNull()
  })

  it("offers the packages for what the package does not hold", async () => {
    serve()
    renderPage()
    await screen.findByRole("heading", { name: "Pazaryeri" })
    const market = section("Pazaryeri")
    expect(within(market).getByRole("link", { name: "Yükselt" })).toHaveAttribute(
      "href",
      "/settings/subscription"
    )
    expect(screen.getByRole("link", { name: "Paketleri gör" })).toBeInTheDocument()
  })

  it("narrows to one category from the address", async () => {
    search.current = { category: "shipping" }
    serve()
    renderPage()
    await screen.findByRole("heading", { name: "Kargo" })
    expect(screen.queryByRole("heading", { name: "Ödeme" })).toBeNull()
    expect(screen.queryByRole("region", { name: "Sizi bekleyenler" })).toBeNull()
  })

  it("opens an entry's page from its row, and Bağla on the page's Kurulum", async () => {
    serve()
    renderPage()
    fireEvent.click(await screen.findByRole("button", { name: "Sürat Kargo" }))
    expect(navigate).toHaveBeenLastCalledWith({
      to: "/extensions/$id",
      params: { id: "surat" },
      search: {},
    })
    fireEvent.click(screen.getByRole("button", { name: "Bağla: Sürat Kargo" }))
    expect(navigate).toHaveBeenLastCalledWith({
      to: "/extensions/$id",
      params: { id: "surat" },
      search: { part: "setup" },
    })
    // No side panel any more: the page is the detail
    expect(screen.queryByRole("dialog")).toBeNull()
  })
})
