import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import type { AiUsageReport } from "@/features/ai/api/usage-report"
import { AiUsageReportTab } from "./ai-usage-report"
import { wallet } from "./ai-credits.fixtures"

const sdkFetch = vi.hoisted(() => vi.fn())
const staff = vi.hoisted(() => ({ role: "owner" }))

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: sdkFetch } } }))
vi.mock("@/features/auth/api/staff", () => ({
  useStaff: () => staff,
  useCan: () => staff.role === "owner" || staff.role === "admin",
}))

const funding = { calls: 0, credits: 0, input_tokens: 0, output_tokens: 0 }
const task = { succeeded: 0, refused: 0, failed: 0, own_key_calls: 0, images: 0 }

const EMPTY: AiUsageReport = {
  period: "this_month",
  from: "2026-12-01",
  to: "2026-12-03",
  totals: { calls: 0, succeeded: 0, refused: 0, failed: 0, credits: 0 },
  funding: { platform_credit: funding, own_key: funding },
  tasks: [],
  requesters: [],
  days: [
    { day: "2026-12-01", calls: 0, credits: 0 },
    { day: "2026-12-02", calls: 0, credits: 0 },
  ],
}

const BOTH: AiUsageReport = {
  ...EMPTY,
  totals: { calls: 9, succeeded: 7, refused: 1, failed: 1, credits: 52 },
  funding: {
    platform_credit: { ...funding, calls: 6, credits: 52 },
    own_key: { calls: 3, credits: 0, input_tokens: 900, output_tokens: 300 },
  },
  tasks: [
    {
      ...task,
      id: "image_scene",
      calls: 1,
      succeeded: 1,
      credits: 40,
      input_tokens: 0,
      output_tokens: 0,
    },
    {
      ...task,
      id: "seo_title",
      calls: 8,
      succeeded: 6,
      refused: 1,
      failed: 1,
      credits: 12,
      own_key_calls: 3,
      input_tokens: 900,
      output_tokens: 300,
    },
  ],
  requesters: [
    { id: "user_1", kind: "staff", name: "Ayşe Yılmaz", calls: 6, credits: 52 },
    { id: "user_gone", kind: "staff", name: null, calls: 1, credits: 0 },
    { id: "storefront", kind: "storefront", name: null, calls: 1, credits: 0 },
    { id: null, kind: "system", name: null, calls: 1, credits: 0 },
  ],
  days: [
    { day: "2026-12-01", calls: 4, credits: 40 },
    { day: "2026-12-02", calls: 5, credits: 12 },
  ],
}

function renderTab(report: AiUsageReport, credits: unknown = wallet()) {
  sdkFetch.mockImplementation((url: string) =>
    Promise.resolve(url === "/admin/ai/credits" ? credits : report)
  )
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <AiUsageReportTab />
    </QueryClientProvider>
  )
}

const reportCalls = (): unknown[] =>
  (sdkFetch.mock.calls as [string, unknown][])
    .filter(([url]) => url === "/admin/ai/usage/report")
    .map(([, init]) => init)

beforeEach(() => {
  sdkFetch.mockReset()
  staff.role = "owner"
  window.localStorage.clear()
})

describe("AiUsageReportTab", () => {
  it("says nothing was used in an empty period, with no file to download", async () => {
    renderTab(EMPTY)
    expect(await screen.findByText("Bu dönemde yapay zekâ kullanılmadı.")).toBeInTheDocument()
    expect(screen.queryByRole("table", { name: "Çalışana göre" })).toBeNull()
    expect(screen.queryByRole("button", { name: /Excel/ })).toBeNull()
    expect(reportCalls()).toEqual([{ query: { period: "this_month" } }])
  })

  it("breaks a period on both paths down by task, staff member and funding path", async () => {
    renderTab(BOTH)
    const staffTable = await screen.findByRole("table", { name: "Çalışana göre" })
    for (const who of ["Ayşe Yılmaz", "Ayrılmış çalışan", "Vitrin araması", "Sistem / toplu iş"]) {
      expect(within(staffTable).getByText(who)).toBeInTheDocument()
    }
    // The top spender and its tip
    expect(screen.getByRole("note")).toHaveTextContent(/en çok kredi harcayan 2 iş/)
    expect(screen.getByRole("note")).toHaveTextContent(/sahneye yerleştirme en pahalı iştir/)
    // Both paths used: the funding card says each
    expect(screen.getByText("Ödeme yoluna göre")).toBeInTheDocument()
    expect(screen.getByText("6 kullanım · 52 kredi")).toBeInTheDocument()
    expect(screen.getByText("3 kullanım · 1.200 token")).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/maliyet|₺|\$/i)
  })

  it("leaves the funding card out when only one path was used", async () => {
    renderTab({
      ...BOTH,
      funding: { platform_credit: BOTH.funding.platform_credit, own_key: funding },
    })
    await screen.findByRole("table", { name: "Çalışana göre" })
    expect(screen.queryByText("Ödeme yoluna göre")).toBeNull()
  })

  it("asks again for the period chosen", async () => {
    renderTab(EMPTY)
    await screen.findByText("Bu dönemde yapay zekâ kullanılmadı.")
    await userEvent.click(screen.getByRole("radio", { name: "Geçen ay" }))
    await waitFor(() => {
      expect(reportCalls()).toContainEqual({ query: { period: "last_month" } })
    })
  })

  it("shows nothing of it and asks nothing for another role", async () => {
    staff.role = "operations"
    renderTab(BOTH)
    expect(
      await screen.findByText("Yapay zekâ kullanımını yalnız mağaza sahibi ve yöneticiler görür.")
    ).toBeInTheDocument()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(sdkFetch).not.toHaveBeenCalled()
  })
})
