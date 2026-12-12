import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { FIXTURE_ANSWERS } from "../extensions.fixtures"
import { ExtensionPage } from "./extension-page"

const fetchMock = vi.hoisted(() => vi.fn())
const route = vi.hoisted((): { id: string; search: Record<string, string> } => ({
  id: "paytr",
  search: {},
}))
const navigate = vi.hoisted(() => vi.fn())

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
// Links as plain anchors with their params and search filled in: no router here
vi.mock("@tanstack/react-router", () => ({
  getRouteApi: () => ({
    useParams: () => ({ id: route.id }),
    useSearch: () => route.search,
  }),
  linkOptions: (options: unknown) => options,
  useSearch: () => route.search,
  useNavigate: () => navigate,
  // The forms guard unsaved edits on leaving
  useBlocker: () => ({ status: "idle", proceed: vi.fn(), reset: vi.fn() }),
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

function renderPage(id: string, search: Record<string, string> = {}) {
  route.id = id
  route.search = search
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <ExtensionPage />
    </QueryClientProvider>
  )
}

const scrolled = vi.fn()

describe("ExtensionPage", () => {
  beforeEach(() => {
    scrolled.mockReset()
    Element.prototype.scrollIntoView = scrolled
    fetchMock.mockReset()
    navigate.mockReset()
  })

  it("shows a connected service as one column: its form, what it does, its activity", async () => {
    serve()
    renderPage("paytr")
    expect(await screen.findByRole("heading", { level: 1, name: "PayTR" })).toBeInTheDocument()
    // One muted line under the name: category, maker, the account's facts
    expect(screen.getByText(/^Ödeme · PayTR/)).toBeInTheDocument()
    // No tabs: the parts follow one another
    expect(screen.queryByRole("tablist")).toBeNull()
    const settings = await screen.findByRole("region", { name: "Ayarlar" })
    // Connected: one row, no steps
    expect(await within(settings).findByText("Bağlandı")).toBeInTheDocument()
    expect(screen.queryByRole("list", { name: "Bağlantı adımları" })).toBeNull()
    expect(screen.getByRole("region", { name: "Etkinlik" })).toBeInTheDocument()
    const does = screen.getByRole("region", { name: "Neler yapar" })
    expect(within(does).getByText("Canlıya geçmeden test modu")).toBeInTheDocument()
    // Taksit goes with it, a link to its own page
    expect(screen.getByRole("link", { name: /Taksit/ })).toHaveAttribute(
      "href",
      "/extensions/installments"
    )
    // The form is on the page: no "Yönet" repeating it
    expect(screen.queryByRole("button", { name: "Yönet" })).toBeNull()
  })

  it("holds the service's own form on Kurulum, under the steps to connect", async () => {
    serve()
    renderPage("surat", { part: "setup" })
    const setup = await screen.findByRole("region", { name: "Kurulum" })
    // `?part=setup` scrolls to it
    await waitFor(() => {
      expect(scrolled).toHaveBeenCalled()
    })
    expect(setup).toHaveAttribute("id", "extension-setup")
    const steps = await screen.findByRole("list", { name: "Bağlantı adımları" })
    expect(within(steps).getByText("Bilgileri girin").closest("li")).toHaveAttribute(
      "aria-current",
      "step"
    )
    // The carrier's own cards, as its settings page had them
    expect(await screen.findByText("Faturadaki firma bilgisi")).toBeInTheDocument()
    // "Bağla" leads to the form
    fireEvent.click(screen.getByRole("button", { name: "Bağla" }))
    expect(scrolled).toHaveBeenCalledTimes(2)
  })

  it("turns a switch from the page's action, with the list's call", async () => {
    serve()
    renderPage("cash_on_delivery")
    const turnOn = await screen.findByRole("button", { name: "Aç" })
    await waitFor(() => {
      expect(turnOn).toBeEnabled()
    })
    fireEvent.click(turnOn)
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/admin/features/payments.cash_on_delivery", {
        method: "POST",
        body: { enabled: true },
      })
    })
  })

  it("holds an owner-only AI switch for an admin and says why", async () => {
    serve(ADMIN)
    renderPage("ai_reviews")
    expect(await screen.findByRole("button", { name: "Kapat" })).toBeDisabled()
    expect(screen.getByRole("list", { name: "Önce gerekenler" })).toBeInTheDocument()
    expect(screen.getByText("Yalnız mağaza sahibi değiştirir")).toBeInTheDocument()
  })

  it("leads a tool to its own screen, with no tabs to choose", async () => {
    serve()
    renderPage("wordpress")
    expect(await screen.findByRole("link", { name: "Ekranı aç" })).toHaveAttribute(
      "href",
      "/settings/migration/new"
    )
    expect(screen.queryByRole("tablist")).toBeNull()
  })

  it("offers the packages for an entry the package does not hold", async () => {
    serve()
    renderPage("n11")
    expect(await screen.findByRole("link", { name: "Yükselt" })).toHaveAttribute(
      "href",
      "/settings/subscription"
    )
  })

  it("says so to a role the entry is not offered to", async () => {
    serve(ADMIN)
    renderPage("woocommerce")
    expect(
      await screen.findByText("Bu eklenti burada sunulmuyor: paketiniz ya da rolünüz kapsamıyor.")
    ).toBeInTheDocument()
  })
})
