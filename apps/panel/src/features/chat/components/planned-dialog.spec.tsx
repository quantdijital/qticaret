import { screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import {
  ID,
  PATH,
  answer,
  block,
  calls,
  fetchMock,
  refusal,
  renderWith,
  serve,
} from "../actions/action-card.fixtures"
import type { PlannedAction } from "../api/types"
import { PlannedButton } from "./planned-dialog"

// The list is read through the SDK, the clicks through `fetch`: both answered by the same `serve`
vi.mock("@/lib/sdk", () => ({
  sdk: {
    client: {
      fetch: async (url: string): Promise<unknown> => {
        const { fetchMock: fetched } = await import("../actions/action-card.fixtures")
        const response = (await fetched(url, { method: "GET" })) as Response
        if (!response.ok) {
          throw Object.assign(new Error("refused"), { status: response.status })
        }
        return (await response.json()) as unknown
      },
    },
  },
}))

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
  Link: ({
    children,
    params,
    onClick,
  }: {
    children: ReactNode
    params: { conversationId: string }
    onClick?: () => void
  }) => (
    <a href={`/chat/${params.conversationId}`} onClick={onClick}>
      {children}
    </a>
  ),
}))

const LIST = "/admin/ai/chat/scheduled"

const row = (over: Partial<PlannedAction> = {}): PlannedAction => ({
  action_id: ID,
  kind: "products.update_prices",
  title: "Fiyat güncelleme",
  summary: "6 ürünün fiyatı %10 azalacak.",
  status: "scheduled",
  schedule_text: "Cuma 12 Aralık 09:00'da uygulanacak",
  run_at: new Date(Date.now() + 86_400_000).toISOString(),
  revert_at: null,
  ran_at: null,
  error: null,
  mine: true,
  by: null,
  orphaned: false,
  conversation_id: "aichat_01JABCDEFGHJKMNPQRSTVW",
  can_cancel: true,
  can_cancel_revert: false,
  can_run_now: true,
  ...over,
})

const openDialog = async () => {
  await userEvent.click(await screen.findByRole("button", { name: /Planlananlar/ }))
  return screen.findByRole("dialog")
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal("fetch", fetchMock)
})

describe("Planlananlar", () => {
  it("is not offered to someone with nothing planned", async () => {
    serve((_method, url) => (url === LIST ? answer(200, { scope: "own", actions: [] }) : undefined))
    renderWith(<PlannedButton compact={false} />)
    await vi.waitFor(() => {
      expect(calls()).toContain(`GET ${LIST}`)
    })
    expect(screen.queryByRole("button", { name: /Planlananlar/ })).toBeNull()
  })

  it("is offered to an owner even when empty, and says so", async () => {
    serve((_method, url) => (url === LIST ? answer(200, { scope: "all", actions: [] }) : undefined))
    renderWith(<PlannedButton compact={false} />)
    const dialog = await openDialog()
    expect(within(dialog).getByText(/Mağazadaki bütün planlı değişiklikler/)).toBeInTheDocument()
    expect(within(dialog).getByText(/Planlanmış bir değişiklik yok/)).toBeInTheDocument()
  })

  it("is hidden when the list cannot be read", async () => {
    serve(() => refusal(403, "not_allowed"))
    renderWith(<PlannedButton compact />)
    await vi.waitFor(() => {
      expect(calls()).toContain(`GET ${LIST}`)
    })
    expect(screen.queryByRole("button", { name: /Planlananlar/ })).toBeNull()
  })

  it("lists upcoming and recent ones, with who approved another's and no link to theirs", async () => {
    serve((_method, url) =>
      url === LIST
        ? answer(200, {
            scope: "all",
            actions: [
              row(),
              row({
                action_id: "aiact_01JABCDEFGHJKMNPQRSTVX",
                mine: false,
                by: "Ayşe Kaya",
                conversation_id: null,
                can_run_now: false,
              }),
              row({
                action_id: "aiact_01JABCDEFGHJKMNPQRSTVY",
                status: "failed",
                can_cancel: false,
                can_run_now: false,
                error: { code: "ai.action_missed", message: "Planlanan saat kaçırıldı." },
              }),
            ],
          })
        : undefined
    )
    renderWith(<PlannedButton compact={false} />)
    expect(await screen.findByRole("button", { name: /Planlananlar/ })).toHaveTextContent("2")
    const dialog = await openDialog()
    const upcoming = within(dialog).getByRole("region", { name: "Yaklaşan" })
    const recent = within(dialog).getByRole("region", { name: "Son 7 gün" })
    expect(within(upcoming).getAllByRole("listitem")).toHaveLength(2)
    expect(within(upcoming).getByText("Onaylayan: Ayşe Kaya")).toBeInTheDocument()
    expect(within(upcoming).getAllByRole("link", { name: "Sohbete git" })).toHaveLength(1)
    expect(within(upcoming).getAllByRole("button", { name: "Şimdi uygula" })).toHaveLength(1)
    expect(within(upcoming).getAllByRole("button", { name: "Planı iptal et" })).toHaveLength(2)
    expect(within(recent).getByText("Planlanan saat kaçırıldı.")).toBeInTheDocument()
    expect(within(recent).queryByRole("button")).toBeNull()
  })

  it("marks a plan whose approver left the team, cancellable by an owner", async () => {
    serve((_method, url) =>
      url === LIST
        ? answer(200, {
            scope: "all",
            actions: [
              row({
                status: "done",
                mine: false,
                orphaned: true,
                conversation_id: null,
                can_cancel: false,
                can_run_now: false,
                can_cancel_revert: true,
              }),
            ],
          })
        : undefined
    )
    renderWith(<PlannedButton compact={false} />)
    const dialog = await openDialog()
    expect(within(dialog).getByText("Onaylayan ekipten çıkarıldı")).toBeInTheDocument()
    expect(within(dialog).queryByText(/Onaylayan:/)).toBeNull()
    expect(within(dialog).queryByRole("link")).toBeNull()
    expect(within(dialog).getByRole("button", { name: "Geri dönüşü iptal et" })).toBeInTheDocument()
  })

  it("cancels a row and reads the list again", async () => {
    let cancelled = false
    serve((method, url) => {
      if (method === "POST" && url === `${PATH}/cancel`) {
        cancelled = true
        return answer(200, { action: block({ status: "cancelled" }), message: null })
      }
      if (url === LIST) {
        return answer(200, {
          scope: "own",
          actions: [
            cancelled ? row({ status: "cancelled", can_cancel: false, can_run_now: false }) : row(),
          ],
        })
      }
      return undefined
    })
    renderWith(<PlannedButton compact={false} />)
    const dialog = await openDialog()
    await userEvent.click(within(dialog).getByRole("button", { name: "Planı iptal et" }))
    expect(calls()).toContain(`POST ${PATH}/cancel`)
    expect(await within(dialog).findByRole("region", { name: "Son 7 gün" })).toBeInTheDocument()
    expect(calls().filter((each) => each === `GET ${LIST}`).length).toBeGreaterThan(1)
  })

  it("asks before running a row now, and says why when it is no longer planned", async () => {
    serve((method, url) => {
      if (method === "POST" && url === `${PATH}/run-now`) {
        return refusal(409, "ai.action_not_open")
      }
      return url === LIST ? answer(200, { scope: "own", actions: [row()] }) : undefined
    })
    renderWith(<PlannedButton compact={false} />)
    const dialog = await openDialog()
    await userEvent.click(within(dialog).getByRole("button", { name: "Şimdi uygula" }))
    const ask = await screen.findByRole("alertdialog")
    expect(calls()).not.toContain(`POST ${PATH}/run-now`)
    await userEvent.click(within(ask).getByRole("button", { name: "Evet, şimdi uygula" }))
    expect(calls()).toContain(`POST ${PATH}/run-now`)
    expect(await screen.findByText("Bu işlem artık açık değil.")).toBeInTheDocument()
  })

  it("opens with focus on its close button, never on a row's 'Şimdi uygula'", async () => {
    serve((_method, url) =>
      url === LIST ? answer(200, { scope: "own", actions: [row()] }) : undefined
    )
    renderWith(<PlannedButton compact={false} />)
    const dialog = await openDialog()
    expect(within(dialog).getByRole("button", { name: "Şimdi uygula" })).toBeInTheDocument()
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(dialog.querySelector('[data-slot="dialog-close"]'))
    })
  })
})
