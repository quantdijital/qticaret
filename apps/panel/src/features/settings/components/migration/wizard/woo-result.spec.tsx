import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import type { MigrationJob } from "@/features/settings/api/migration"
import { ResultStep } from "@/features/settings/components/migration/wizard/result-step"

const fetchMock = vi.hoisted(() => vi.fn())

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }))
vi.mock("@/lib/reauth", () => ({
  withReauth: (call: (extra: object) => Promise<unknown>) => call({}),
  isReauthCancelled: () => false,
}))
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
}))

const job = (woocommerce: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  ({
    id: "ajob_1",
    type: "migration.run",
    status: "succeeded",
    progress: 100,
    has_result: true,
    error_message: null,
    input: { source: "woocommerce" },
    created_at: "2026-12-04T09:00:00.000Z",
    finished_at: "2026-12-04T09:20:00.000Z",
    result_summary: {
      run_id: "mrun_7",
      mode: "apply",
      kinds: ["customer", "order"],
      counts: {
        customer: { read: 20, created: 12, found: 6, skipped: 2, failed: 0 },
        order: { read: 50, created: 41, updated: 5, found: 3, skipped: 1, failed: 0 },
      },
      problems: [],
      woocommerce: {
        not_moved: { coupons: 4, subscription_lines: 2, virtual_lines: 0 },
        guests: 7,
        orders_after: null,
        since: null,
        paused: null,
        ...woocommerce,
      },
      ...extra,
    },
  }) as unknown as MigrationJob

const connected = {
  key_configured: true,
  accounts: [
    {
      provider: "woocommerce",
      state: "connected",
      settings: { site_url: "https://magazaniz.com" },
      secrets: { consumer_key: true, consumer_secret: true },
    },
  ],
}

const render_ = (element: React.ReactNode) =>
  render(<QueryClientProvider client={new QueryClient()}>{element}</QueryClientProvider>)

describe("a WooCommerce transfer's result", () => {
  beforeEach(() => {
    fetchMock.mockReset()
  })

  it("counts people and orders and lists every kind that did not move, with why", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(connected))
    render_(<ResultStep job={job({}, { problems_omitted: 120 })} file={null} />)

    const tiles = within(await screen.findByTestId("woo-tiles"))
    expect(tiles.getByText("Yeni müşteri").previousSibling).toHaveTextContent("12")
    expect(tiles.getByText("Üye olmadan alışveriş yapan").previousSibling).toHaveTextContent("7")
    expect(tiles.getByText("Güncellenen sipariş").previousSibling).toHaveTextContent("5")
    expect(tiles.getByText("Sorun").previousSibling).toHaveTextContent("3")

    const notMoved = within(screen.getByTestId("woo-not-moved"))
    expect(notMoved.getByText("Taşınmayanlar")).toBeInTheDocument()
    expect(notMoved.getByText("Kampanyalar ekranından yeniden kurulur.")).toBeInTheDocument()
    expect(notMoved.getByText("Bu altyapıda abonelik yok.")).toBeInTheDocument()
    expect(notMoved.queryByText(/sanal ürün/)).not.toBeInTheDocument()
    expect(notMoved.getByText("120 sorun daha var; hepsi raporda.")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /Raporu indir/ })).toBeInTheDocument()
    // People and orders only: no redirect list of its own
    expect(screen.queryByText(/Yönlendirme listesini indir/)).not.toBeInTheDocument()
  })

  it("offers to delete the key once the move is done", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(connected))
    render_(<ResultStep job={job({})} file={null} />)

    const offer = await screen.findByTestId("woo-key-offer")
    expect(offer).toHaveTextContent(
      "Taşıma bittiyse anahtarı silin; eski site kapanınca alan adı başkasına geçebilir."
    )
    expect(within(offer).getByRole("button", { name: "Anahtarı sil" })).toBeInTheDocument()
  })

  it("says a paused run paused, offers no key removal, and continues it", async () => {
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(
        url.endsWith("/restart") ? { async_job: { id: "ajob_2", status: "queued" } } : connected
      )
    )
    const onRestarted = vi.fn()
    render_(
      <ResultStep
        job={job({
          paused: { code: "woocommerce.site_busy", message: "Site şu an yoğun." },
        })}
        file={null}
        onRestarted={onRestarted}
      />
    )

    const paused = screen.getByTestId("woo-paused")
    expect(paused).toHaveTextContent("Aktarım duraklatıldı: Site şu an yoğun.")
    expect(screen.queryByTestId("woo-key-offer")).not.toBeInTheDocument()
    await userEvent.click(within(paused).getByRole("button", { name: "Kaldığı yerden sürdür" }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/admin/migrations/mrun_7/restart", {
        method: "POST",
        body: {},
      })
    })
    await waitFor(() => {
      expect(onRestarted).toHaveBeenCalledWith(expect.objectContaining({ id: "ajob_2" }))
    })
  })
})
