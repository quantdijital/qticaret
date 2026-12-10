import { screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import {
  PATH,
  REQUEST,
  answer,
  block,
  calls,
  done,
  fetchMock,
  refusal,
  renderCard,
  serve,
} from "./action-card.fixtures"

vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn() }))

const card = () => screen.getByRole("group", { name: "Fiyat güncelleme" })
const inDays = (days: number) => new Date(Date.now() + days * 86_400_000 + 60_000).toISOString()

const PLAN_TEXT =
  "Cuma 12 Aralık 09:00'da uygulanacak · Pazartesi 15 Aralık 09:00'da eski haline dönecek"
const plan = (text = PLAN_TEXT) => ({ run_at: inDays(3), revert_at: inDays(6), text })

const planned = (over: Parameters<typeof block>[0] = {}) =>
  block({ schedule: plan(), can_run_now: false, can_cancel_revert: false, ...over })

const scheduled = (over: Parameters<typeof block>[0] = {}) =>
  planned({ status: "scheduled", can_run_now: true, ...over })

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal("fetch", fetchMock)
})

describe("a planned action card waiting for its click", () => {
  it("says when it runs and is put back, and reads Planla instead of Onayla", async () => {
    serve((method, url) =>
      method === "POST" && url === `${PATH}/confirm`
        ? answer(200, { action: scheduled(), message: null })
        : undefined
    )
    renderCard(planned())
    expect(within(card()).getByText(PLAN_TEXT)).toBeInTheDocument()
    expect(within(card()).queryByRole("button", { name: "Onayla" })).toBeNull()
    await userEvent.click(within(card()).getByRole("button", { name: "Planla" }))
    expect(calls()).toContain(`POST ${PATH}/confirm`)
    expect(await within(card()).findByText("Planlandı")).toBeInTheDocument()
  })

  it("reads Onayla when only a return is planned (it runs on the click)", () => {
    renderCard(
      block({
        schedule: {
          run_at: null,
          revert_at: inDays(2),
          text: "Onaylayınca hemen uygulanacak · Pazar 09:00'da eski haline dönecek",
        },
      })
    )
    expect(within(card()).getByRole("button", { name: "Onayla" })).toBeInTheDocument()
    expect(within(card()).queryByRole("button", { name: "Planla" })).toBeNull()
  })

  it("asks once more for a wide planned change, in planning words", async () => {
    serve((method) => (method === "POST" ? answer(200, { action: scheduled() }) : undefined))
    renderCard(planned({ second_confirm: { text: "Bu geniş kapsamlı bir değişiklik." } }))
    await userEvent.click(within(card()).getByRole("button", { name: "Planla" }))
    const dialog = await screen.findByRole("alertdialog")
    expect(within(dialog).getByText("Bu değişiklik planlansın mı?")).toBeInTheDocument()
    expect(calls()).toEqual([])
    await userEvent.click(within(dialog).getByRole("button", { name: "Evet, planla" }))
    expect(calls()).toContain(`POST ${PATH}/confirm`)
  })

  it("offers Yeniden iste when the planned time went by before the click", async () => {
    serve((method) => (method === "POST" ? refusal(409, "ai.action_schedule_passed") : undefined))
    const { prefill } = renderCard(planned())
    await userEvent.click(within(card()).getByRole("button", { name: "Planla" }))
    expect(await within(card()).findByText(/Planlanan saat geçti/)).toBeInTheDocument()
    await userEvent.click(within(card()).getByRole("button", { name: "Yeniden iste" }))
    expect(prefill).toHaveBeenCalledWith(REQUEST)
  })
})

describe("a planned action card approved", () => {
  it("shows a calm Planlandı badge, the time and how far it is", () => {
    renderCard(scheduled())
    expect(within(card()).getByText("Planlandı")).toBeInTheDocument()
    expect(within(card()).getByText(/3 gün sonra/)).toBeInTheDocument()
    expect(within(card()).queryByRole("button", { name: "Geri al" })).toBeNull()
  })

  it("asks before Şimdi uygula, then runs it", async () => {
    serve((method, url) =>
      method === "POST" && url === `${PATH}/run-now`
        ? answer(200, { action: done({ schedule: plan("Uygulandı") }), message: null })
        : undefined
    )
    renderCard(scheduled())
    await userEvent.click(within(card()).getByRole("button", { name: "Şimdi uygula" }))
    const dialog = await screen.findByRole("alertdialog")
    expect(within(dialog).getByText("Şimdi uygulansın mı?")).toBeInTheDocument()
    expect(calls()).toEqual([])
    await userEvent.click(within(dialog).getByRole("button", { name: "Evet, şimdi uygula" }))
    expect(calls()).toEqual([`POST ${PATH}/run-now`])
    expect(await within(card()).findByText("6 ürünün fiyatı güncellendi.")).toBeInTheDocument()
  })

  it("takes the plan off with the red Planı iptal et", async () => {
    serve((method, url) =>
      method === "POST" && url === `${PATH}/cancel`
        ? answer(200, { action: planned({ status: "cancelled" }), message: null })
        : undefined
    )
    renderCard(scheduled())
    const cancel = within(card()).getByRole("button", { name: "Planı iptal et" })
    expect(cancel).toHaveAttribute("data-variant", "cancel")
    await userEvent.click(cancel)
    expect(calls()).toEqual([`POST ${PATH}/cancel`])
    expect(await within(card()).findByText("Vazgeçildi")).toBeInTheDocument()
  })

  it("leaves Şimdi uygula out when the server does not offer it", () => {
    renderCard(scheduled({ can_run_now: false }))
    expect(within(card()).queryByRole("button", { name: "Şimdi uygula" })).toBeNull()
    expect(within(card()).getByRole("button", { name: "Planı iptal et" })).toBeInTheDocument()
  })
})

describe("a planned action card once it ran", () => {
  it("says the system ran it, in the past tense, with its return to cancel instead of Geri al", async () => {
    const ran = done({
      undo_until: null,
      schedule: plan(
        "Cuma 12 Aralık 09:00'da uygulandı · Pazartesi 15 Aralık 09:00'da eski haline dönecek"
      ),
      can_cancel_revert: true,
    })
    serve((method, url) =>
      method === "POST" && url === `${PATH}/cancel-revert`
        ? answer(200, {
            action: { ...ran, can_cancel_revert: false, undo_until: inDays(0) },
            message: null,
          })
        : undefined
    )
    renderCard(ran)
    expect(
      within(card()).getByText("7 kayıttan 6 tanesi değişti, 1 tanesi zaten öyleydi")
    ).toBeInTheDocument()
    expect(within(card()).getByText(/sistem uyguladı/)).toBeInTheDocument()
    expect(within(card()).queryByRole("button", { name: "Geri al" })).toBeNull()
    const off = within(card()).getByRole("button", { name: "Geri dönüşü iptal et" })
    expect(off).toHaveAttribute("data-variant", "cancel")
    await userEvent.click(off)
    expect(calls()).toEqual([`POST ${PATH}/cancel-revert`])
    expect(await within(card()).findByRole("button", { name: "Geri al" })).toBeInTheDocument()
  })

  it.each([
    ["person", "Planlanmıştı; saatini beklemeden siz uyguladınız."],
    ["scheduler", "Sizin onayınızla planlandı; planlanan saatte uygulandı."],
  ] as const)("says who made the run (%s)", (ranBy, said) => {
    renderCard(done({ schedule: plan("Cuma 12 Aralık 09:00'da uygulandı"), ran_by: ranBy }))
    expect(within(card()).getByText(said)).toBeInTheDocument()
    expect(within(card()).queryByText(/sistem uyguladı/)).toBeNull()
  })

  it("says clearly when the role no longer allows cancelling the return", async () => {
    serve((method) => (method === "POST" ? refusal(403, "ai.action_forbidden") : undefined))
    renderCard(done({ undo_until: null, schedule: plan("… uygulandı"), can_cancel_revert: true }))
    await userEvent.click(within(card()).getByRole("button", { name: "Geri dönüşü iptal et" }))
    expect(await within(card()).findByRole("alert")).toHaveTextContent(
      "Rolünüz artık bu türde değişikliğe izin vermiyor; dönüş planını mağaza sahibi ya da bir yönetici iptal edebilir."
    )
  })

  it("keeps the planned return on a run that wrote part of it", () => {
    renderCard(
      planned({
        status: "failed",
        error: { code: "ai.action_interrupted", message: "İşlem yarıda kaldı." },
        can_cancel_revert: true,
      })
    )
    expect(within(card()).getByText("İşlem yarıda kaldı.")).toBeInTheDocument()
    expect(within(card()).getByRole("button", { name: "Geri dönüşü iptal et" })).toBeInTheDocument()
    expect(within(card()).getByText(/6 gün sonra/)).toBeInTheDocument()
  })

  it("says why a plan was taken off when the server gives a reason, else that it was cancelled", () => {
    const { unmount } = renderCard(
      planned({
        status: "cancelled",
        error: {
          code: "ai.action_approver_removed",
          message: "Onaylayan kişi ekipten çıkarıldığı için plan iptal edildi.",
        },
      })
    )
    expect(
      within(card()).getByText("Onaylayan kişi ekipten çıkarıldığı için plan iptal edildi.")
    ).toBeInTheDocument()
    unmount()
    renderCard(planned({ status: "cancelled" }))
    expect(within(card()).getByText("Plan iptal edildi; hiçbir şey değişmedi.")).toBeInTheDocument()
  })

  it("reads its count ahead while waiting", () => {
    renderCard(planned())
    expect(
      within(card()).getByText("7 kayıttan 6 tanesi değişecek, 1 tanesi zaten öyle")
    ).toBeInTheDocument()
  })

  it.each([
    [
      "ai.action_forbidden_at_run",
      "Planlanan saatte çalıştırılmadı: onaylayan kişi artık ekipte değil ya da rolü bu değişikliğe izin vermiyor.",
    ],
    [
      "ai.action_missed",
      "Planlanan saat kaçırıldı (sunucu o sırada kapalıydı); geç uygulanmadı. Gerekirse yeniden isteyin.",
    ],
  ])("says calmly why it did not run (%s) and offers Yeniden iste", async (code, message) => {
    const { prefill } = renderCard(
      planned({ status: "failed", error: { code, message }, schedule: plan("… uygulanamadı") })
    )
    expect(within(card()).getByText(message)).toBeInTheDocument()
    await userEvent.click(within(card()).getByRole("button", { name: "Yeniden iste" }))
    expect(prefill).toHaveBeenCalledWith(REQUEST)
    expect(calls()).toEqual([])
  })
})
