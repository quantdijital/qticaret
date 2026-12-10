import { act, fireEvent, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { BlockView, ChatMessageView } from "../components/chat-message"
import {
  PATH,
  REQUEST,
  answer,
  block,
  calls,
  done,
  fetchMock,
  renderCard,
  renderWith,
  serve,
} from "./action-card.fixtures"

vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn() }))

const card = () => screen.getByRole("group", { name: "Fiyat güncelleme" })

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal("fetch", fetchMock)
})

afterEach(() => {
  vi.useRealTimers()
})

describe("a waiting action card", () => {
  it("shows the server's title, sentence, values, counts, warnings and first rows", () => {
    renderCard(block())
    const frame = within(card())
    expect(frame.getByText("Onay bekliyor")).toBeInTheDocument()
    expect(frame.getByText("6 ürünün fiyatı %10 artacak.")).toBeInTheDocument()
    expect(frame.getByText("%10 artış")).toBeInTheDocument()
    expect(frame.getByText("1 ürün maliyetin altına düşüyor")).toBeInTheDocument()
    expect(
      frame.getByText("7 kayıttan 6 tanesi değişecek, 1 tanesi zaten öyle")
    ).toBeInTheDocument()
    // Five rows on the card, the rest behind "Tümünü gör"
    const table = frame.getByRole("table", { name: "Fiyat güncelleme" })
    expect(within(table).getAllByRole("row")).toHaveLength(6)
    expect(frame.getByRole("button", { name: "Tümünü gör (7)" })).toBeInTheDocument()
    expect(frame.getByText("12 dk içinde onaylanmalı")).toBeInTheDocument()
  })

  it("marks a changing row: the old value struck through, the new one in weight", () => {
    renderCard(block())
    const [, row] = within(card()).getAllByRole("row")
    if (!row) {
      throw new Error("no row")
    }
    expect(row).toHaveAttribute("data-changes", "")
    const cells = within(row).getAllByRole("cell")
    expect(cells[1]).toHaveClass("line-through")
    expect(cells[2]).toHaveClass("font-semibold")
  })

  it("offers Onayla and a red Vazgeç", () => {
    renderCard(block())
    expect(within(card()).getByRole("button", { name: "Vazgeç" })).toHaveAttribute(
      "data-variant",
      "cancel"
    )
    expect(within(card()).getByRole("button", { name: "Onayla" })).toBeEnabled()
  })

  it("confirms once however often it is clicked, then shows the outcome and Geri al", async () => {
    let answerConfirm: (value: unknown) => void = () => undefined
    serve((method, url) =>
      method === "POST" && url === `${PATH}/confirm`
        ? new Promise((resolve) => {
            answerConfirm = resolve
          })
        : undefined
    )
    renderCard(block())
    const button = within(card()).getByRole("button", { name: "Onayla" })
    fireEvent.click(button)
    fireEvent.click(button)
    expect(button).toBeDisabled()
    expect(within(card()).getByRole("button", { name: "Vazgeç" })).toBeDisabled()
    await act(async () => {
      answerConfirm(await answer(200, { action: done(), message: null }))
    })
    expect(calls()).toEqual([`POST ${PATH}/confirm`])
    expect(await within(card()).findByText("6 ürünün fiyatı güncellendi.")).toBeInTheDocument()
    expect(within(card()).getByText("Uygulandı")).toBeInTheDocument()
    expect(within(card()).getByRole("button", { name: "Geri al" })).toBeInTheDocument()
    expect(within(card()).getByText("3 dk içinde geri alabilirsiniz")).toBeInTheDocument()
  })

  it("Vazgeç closes it with nothing changed", async () => {
    serve((method, url) =>
      method === "POST" && url === `${PATH}/cancel`
        ? answer(200, { action: block({ status: "cancelled" }) })
        : undefined
    )
    renderCard(block())
    await userEvent.click(within(card()).getByRole("button", { name: "Vazgeç" }))
    expect(
      await within(card()).findByText("Vazgeçtiniz; hiçbir şey değişmedi.")
    ).toBeInTheDocument()
    expect(within(card()).queryByRole("button", { name: "Onayla" })).toBeNull()
  })

  it("asks once more before a large change, in the server's words", async () => {
    serve((method, url) =>
      method === "POST" && url === `${PATH}/confirm`
        ? answer(200, { action: done(), message: null })
        : undefined
    )
    renderCard(
      block({
        summary: "243 ürünün fiyatı değişecek.",
        warnings: [{ code: "large_change", text: "Fiyatlar %60 artıyor" }],
      })
    )
    await userEvent.click(within(card()).getByRole("button", { name: "Onayla" }))
    const dialog = await screen.findByRole("alertdialog")
    expect(
      within(dialog).getByText("243 ürünün fiyatı değişecek. Onaylıyor musunuz?")
    ).toBeInTheDocument()
    expect(within(dialog).getByText("Fiyatlar %60 artıyor")).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
    await userEvent.click(within(dialog).getByRole("button", { name: "Evet, uygula" }))
    await waitFor(() => {
      expect(calls()).toEqual([`POST ${PATH}/confirm`])
    })
  })

  it("asks the server's second question when it sends one; its Vazgeç sends nothing", async () => {
    const text =
      "Bu geniş kapsamlı bir değişiklik: Tüm ürünlerin fiyatı değişecek. Onaylıyor musunuz?"
    renderCard(
      block({
        second_confirm: { text },
        warnings: [{ code: "all_products", text: "Mağazadaki tüm ürünler etkilenir." }],
      })
    )
    await userEvent.click(within(card()).getByRole("button", { name: "Onayla" }))
    const dialog = await screen.findByRole("alertdialog")
    expect(within(dialog).getByText(text)).toBeInTheDocument()
    const cancel = within(dialog).getByRole("button", { name: "Vazgeç" })
    expect(cancel).toHaveAttribute("data-variant", "cancel")
    await userEvent.click(cancel)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("asks nothing more when the server says no second question is needed", async () => {
    serve((method) =>
      method === "POST" ? answer(200, { action: done(), message: null }) : undefined
    )
    renderCard(
      block({
        second_confirm: null,
        warnings: [{ code: "large_change", text: "Fiyatlar %60 artıyor" }],
      })
    )
    await userEvent.click(within(card()).getByRole("button", { name: "Onayla" }))
    expect(screen.queryByRole("alertdialog")).toBeNull()
    await waitFor(() => {
      expect(calls()).toEqual([`POST ${PATH}/confirm`])
    })
  })

  it("turns expired on its own when its time runs out", () => {
    vi.useFakeTimers()
    renderCard(block({ expires_at: new Date(Date.now() + 90_000).toISOString() }))
    expect(within(card()).getByText("2 dk içinde onaylanmalı")).toBeInTheDocument()
    act(() => {
      vi.advanceTimersByTime(31_000)
    })
    expect(within(card()).getByText("Onay için 1 dakikadan az kaldı")).toBeInTheDocument()
    act(() => {
      vi.advanceTimersByTime(60_000)
    })
    expect(within(card()).getByText("Süresi doldu")).toBeInTheDocument()
    expect(within(card()).queryByRole("button", { name: "Onayla" })).toBeNull()
    expect(within(card()).getByRole("button", { name: "Yeniden iste" })).toBeInTheDocument()
  })
})

describe("a done action card", () => {
  it("takes Geri al away when its window closes, without a reload", () => {
    vi.useFakeTimers()
    renderCard(done({ undo_until: new Date(Date.now() + 61_000).toISOString() }))
    expect(within(card()).getByRole("button", { name: "Geri al" })).toBeInTheDocument()
    act(() => {
      vi.advanceTimersByTime(62_000)
    })
    expect(within(card()).queryByRole("button", { name: "Geri al" })).toBeNull()
    expect(within(card()).getByText("6 ürünün fiyatı güncellendi.")).toBeInTheDocument()
  })

  it("offers no Geri al on a kind that cannot be taken back", () => {
    renderCard(done({ reversible: false }))
    expect(within(card()).queryByRole("button", { name: "Geri al" })).toBeNull()
  })

  it("calls a draft's undo Taslağı sil", () => {
    renderCard(done({ kind: "promotions.create_code", table: null }))
    expect(within(card()).getByRole("button", { name: "Taslağı sil" })).toBeInTheDocument()
  })

  it("shows an undone card's outcome from the server", () => {
    renderCard(
      done({
        status: "undone",
        undo_until: null,
        undo_result: { text: "6 ürünün fiyatı eski haline döndü.", changed: 6, failed: 0 },
      })
    )
    expect(within(card()).getByText("Geri alındı")).toBeInTheDocument()
    expect(within(card()).getByText("6 ürünün fiyatı eski haline döndü.")).toBeInTheDocument()
  })
})

describe("the card in a reply", () => {
  it("keeps the model's words outside the card's frame", () => {
    renderWith(
      <ChatMessageView
        message={{
          id: "m2",
          role: "assistant",
          created_at: "",
          blocks: [{ type: "text", text: "Fiyatları hazırladım." }, block()],
        }}
        request={REQUEST}
      />
    )
    expect(screen.getByText("Fiyatları hazırladım.")).toBeInTheDocument()
    expect(within(card()).queryByText("Fiyatları hazırladım.")).toBeNull()
  })

  it("takes the keyboard when it lands fresh", async () => {
    renderWith(<BlockView block={block()} revealFrom={0} request={REQUEST} />)
    await waitFor(() => {
      expect(card()).toHaveFocus()
    })
  })

  it("leaves the keyboard alone when read from history", async () => {
    renderWith(<BlockView block={block()} request={REQUEST} />)
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(card()).not.toHaveFocus()
  })
})
