import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import type { BulkReport } from "@/features/bulk-messages/api/types"
import { report } from "@/features/bulk-messages/bulk-messages.fixtures"
import { EngagementCard } from "@/features/bulk-messages/report/engagement-card"
import type { Engagement } from "./api"
import { AutomationMetricsCard } from "./automation-metrics-card"
import { EmailTrackingCard } from "./email-tracking-card"

const fetchMock = vi.hoisted(() => vi.fn())

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const ENGAGEMENT: Engagement = {
  sent: 1200,
  delivered: 1194,
  opened: 430,
  clicked: 61,
  opens: 702,
  clicks: 95,
  open_rate: 0.36,
  click_rate: 0.0511,
  click_to_open: 0.1419,
}

function renderWith(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}>{children}</QueryClientProvider>)
}

const tile = (label: string) => screen.getByText(label).closest("div") as HTMLElement

describe("a campaign's opens and clicks (docs/27 M5)", () => {
  it("shows the estimated counts and rates", () => {
    renderWith(<EngagementCard report={{ ...report(), engagement: ENGAGEMENT }} />)
    expect(within(tile("Teslim edilen (tahmini)")).getByText("1.194")).toBeInTheDocument()
    expect(within(tile("Açan (tahmini)")).getByText("430")).toBeInTheDocument()
    expect(within(tile("Açan (tahmini)")).getByText("Oran: %36")).toBeInTheDocument()
    expect(within(tile("Tıklayan (tahmini)")).getByText("Oran: %5,1")).toBeInTheDocument()
    expect(screen.getByText(/Sayılar tahminidir/)).toBeInTheDocument()
  })

  it("says there is no measurement instead of showing zeros", () => {
    renderWith(<EngagementCard report={{ ...report(), engagement: null }} />)
    expect(screen.getByText(/Bu kampanya için ölçüm yok/)).toBeInTheDocument()
    expect(screen.queryByText("Açan (tahmini)")).not.toBeInTheDocument()
  })

  it("shows nothing for a text campaign", () => {
    const sms: BulkReport = { ...report(), channel: "sms", engagement: null }
    const { container } = renderWith(<EngagementCard report={sms} />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe("the automations' opens and clicks", () => {
  beforeEach(() => {
    fetchMock.mockReset()
  })

  const answer = (over: object) => {
    fetchMock.mockResolvedValue({
      metrics: {
        measuring: true,
        person_tracking: false,
        months: ["2026-11", "2026-10", "2026-09"],
        automations: [],
        ...over,
      },
    })
  }

  it("lists each automation by its message's name", async () => {
    answer({
      automations: [{ template: "cart.reminder", engagement: { ...ENGAGEMENT, delivered: null } }],
    })
    renderWith(<AutomationMetricsCard />)
    expect(await screen.findByText("Terk edilmiş sepet hatırlatması")).toBeInTheDocument()
    expect(screen.queryByText("Teslim edilen (tahmini)")).not.toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith("/admin/messaging/email-metrics")
  })

  it("explains an empty card: nothing measured yet, or measurement off", async () => {
    answer({})
    const { unmount } = renderWith(<AutomationMetricsCard />)
    expect(await screen.findByText(/ölçülen otomatik pazarlama e-postası yok/)).toBeInTheDocument()
    unmount()
    answer({ measuring: false })
    renderWith(<AutomationMetricsCard />)
    expect(await screen.findByText(/E-posta ölçümü kapalı/)).toBeInTheDocument()
  })
})

describe("the measurement settings", () => {
  const STORED = { email_measure_enabled: true, email_person_tracking: false }

  beforeEach(() => {
    fetchMock.mockReset()
    fetchMock.mockImplementation((_path: string, init?: { body?: object }) =>
      Promise.resolve({ section: "marketing", values: { ...STORED, ...init?.body }, version: 1 })
    )
  })

  it("counts by default and keeps person-level tracking off", async () => {
    renderWith(<EmailTrackingCard />)
    expect(await screen.findByRole("switch", { name: "Açılma ve tıklamaları say" })).toBeChecked()
    expect(screen.getByRole("switch", { name: "Kişi bazlı izleme" })).not.toBeChecked()
    expect(screen.getByText(/Varsayılan: kapalı/)).toBeInTheDocument()
  })

  it("saves only what changed, and needs counting for person-level tracking", async () => {
    renderWith(<EmailTrackingCard />)
    await userEvent.click(await screen.findByRole("switch", { name: "Kişi bazlı izleme" }))
    await userEvent.click(screen.getByRole("button", { name: "Kaydet" }))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/admin/platform-settings/marketing",
        expect.objectContaining({ method: "POST", body: { email_person_tracking: true } })
      )
    })
    await userEvent.click(screen.getByRole("switch", { name: "Açılma ve tıklamaları say" }))
    expect(screen.getByRole("switch", { name: "Kişi bazlı izleme" })).toBeDisabled()
  })
})
