import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { AiNotesCard } from "./ai-notes-card"

/**
 * Settings › Yapay zekâ › Mağaza notları (adr/0093 Ek 2026-12-06): the
 * shop's notes with where each came from, added from an example or from
 * scratch, changed and deleted from ⋯, the count against the limits and
 * the two switches. The owner and admins write; others only read.
 */

const fetchMock = vi.hoisted(() => vi.fn())
const can = vi.hoisted(() => ({ settings: true }))
vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("@/features/auth/api/staff", () => ({ useCan: () => can.settings }))

interface Note {
  id: string
  text: string
  source: "person" | "assistant"
  updated_by_name: string | null
  created_at: string
  updated_at: string
}

const LIMITS = { text: 300, count: 30, total: 4000 }
let notes: Note[]
let switches: { enabled: boolean; in_texts: boolean }
const writes: { url: string; method: string; body: unknown }[] = []

const note = (id: string, text: string, source: Note["source"] = "person"): Note => ({
  id,
  text,
  source,
  updated_by_name: "Ayşe Kaya",
  created_at: "2026-12-06T09:00:00.000Z",
  updated_at: "2026-12-06T09:00:00.000Z",
})

beforeEach(() => {
  can.settings = true
  writes.length = 0
  notes = [
    note("ainote_1", "Bize 'siz' diye hitap et."),
    note("ainote_2", "Kargo 150 TL üstü ücretsiz.", "assistant"),
  ]
  switches = { enabled: true, in_texts: false }
  fetchMock.mockReset()
  fetchMock.mockImplementation((url: string, init?: { method?: string; body?: unknown }) => {
    const method = init?.method ?? "GET"
    if (url === "/admin/platform-settings/ai_notes") {
      if (method === "POST") {
        writes.push({ url, method, body: init?.body })
        switches = { ...switches, ...(init?.body as object) }
      }
      return Promise.resolve({ section: "ai_notes", values: switches, version: 1 })
    }
    if (url === "/admin/ai/notes" && method === "GET") {
      return Promise.resolve({ notes, limits: LIMITS })
    }
    writes.push({ url, method, body: init?.body })
    if (url === "/admin/ai/notes") {
      const made = note(`ainote_${String(notes.length + 1)}`, (init?.body as { text: string }).text)
      notes = [...notes, made]
      return Promise.resolve({ note: made })
    }
    const id = url.split("/").pop() ?? ""
    if (method === "DELETE") {
      notes = notes.filter((each) => each.id !== id)
      return Promise.resolve({ id, deleted: true })
    }
    const text = (init?.body as { text: string }).text
    notes = notes.map((each) => (each.id === id ? { ...each, text } : each))
    return Promise.resolve({ note: notes.find((each) => each.id === id) })
  })
})

function renderCard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <AiNotesCard />
    </QueryClientProvider>
  )
  return userEvent.setup()
}

describe("AiNotesCard", () => {
  it("lists the notes with their source, last editor, count and switches", async () => {
    renderCard()
    const list = await screen.findByRole("list", { name: "Mağaza notları" })
    expect(within(list).getByText("Bize 'siz' diye hitap et.")).toBeInTheDocument()
    expect(within(list).getByText("Siz yazdınız")).toBeInTheDocument()
    expect(within(list).getByText("Yardımcı önerdi")).toBeInTheDocument()
    expect(within(list).getAllByText("Son düzenleyen: Ayşe Kaya")).toHaveLength(2)
    expect(screen.getByText("2/30 not · 52/4.000 karakter")).toBeInTheDocument()
    expect(await screen.findByRole("switch", { name: "Notları kullan" })).toBeChecked()
    expect(screen.getByRole("switch", { name: "Metin üretiminde de kullan" })).not.toBeChecked()
  })

  it("adds a note in a dialog, its Vazgeç red, with a counter", async () => {
    const user = renderCard()
    await user.click(await screen.findByRole("button", { name: "Not ekle" }))
    const dialog = await screen.findByRole("dialog", { name: "Not ekle" })
    expect(within(dialog).getByRole("button", { name: "Vazgeç" })).toHaveAttribute(
      "data-variant",
      "cancel"
    )
    await user.type(within(dialog).getByRole("textbox", { name: "Not" }), "Marka başta.")
    expect(within(dialog).getByText("12/300")).toBeInTheDocument()
    await user.click(within(dialog).getByRole("button", { name: "Kaydet" }))
    await waitFor(() => {
      expect(writes).toEqual([
        { url: "/admin/ai/notes", method: "POST", body: { text: "Marka başta." } },
      ])
    })
    expect(await screen.findByText("Marka başta.")).toBeInTheDocument()
  })

  it("offers examples when empty; a click fills the dialog", async () => {
    notes = []
    const user = renderCard()
    await user.click(
      await screen.findByRole("button", { name: "150 TL ve üzeri siparişlerde kargo ücretsiz." })
    )
    const dialog = await screen.findByRole("dialog", { name: "Not ekle" })
    expect(within(dialog).getByRole("textbox", { name: "Not" })).toHaveValue(
      "150 TL ve üzeri siparişlerde kargo ücretsiz."
    )
    await user.click(within(dialog).getByRole("button", { name: "Kaydet" }))
    await waitFor(() => {
      expect(writes.at(-1)?.body).toEqual({ text: "150 TL ve üzeri siparişlerde kargo ücretsiz." })
    })
  })

  it("changes a note and deletes one from its ⋯ menu", async () => {
    const user = renderCard()
    await user.click(
      await screen.findByRole("button", {
        name: "\"Bize 'siz' diye hitap et.\" notu için işlemler",
      })
    )
    await user.click(await screen.findByRole("menuitem", { name: "Düzenle" }))
    const dialog = await screen.findByRole("dialog", { name: "Notu düzenle" })
    const box = within(dialog).getByRole("textbox", { name: "Not" })
    await user.clear(box)
    await user.type(box, "Bize 'sen' de.")
    await user.click(within(dialog).getByRole("button", { name: "Kaydet" }))
    await waitFor(() => {
      expect(writes.at(-1)).toEqual({
        url: "/admin/ai/notes/ainote_1",
        method: "POST",
        body: { text: "Bize 'sen' de." },
      })
    })

    await user.click(
      await screen.findByRole("button", {
        name: '"Kargo 150 TL üstü ücretsiz." notu için işlemler',
      })
    )
    await user.click(await screen.findByRole("menuitem", { name: "Sil" }))
    const ask = await screen.findByRole("alertdialog", { name: "Not silinsin mi?" })
    await user.click(within(ask).getByRole("button", { name: "Sil" }))
    await waitFor(() => {
      expect(writes.at(-1)).toEqual({
        url: "/admin/ai/notes/ainote_2",
        method: "DELETE",
        body: undefined,
      })
    })
  })

  it("turns the notes off with its switch", async () => {
    const user = renderCard()
    await user.click(await screen.findByRole("switch", { name: "Notları kullan" }))
    await waitFor(() => {
      expect(writes).toEqual([
        { url: "/admin/platform-settings/ai_notes", method: "POST", body: { enabled: false } },
      ])
    })
  })

  it("closes adding at thirty notes", async () => {
    notes = Array.from({ length: 30 }, (_, at) =>
      note(`ainote_f${String(at)}`, `Not ${String(at)}`)
    )
    renderCard()
    await screen.findByText("Not 0")
    expect(screen.getByRole("button", { name: "Not ekle" })).toBeDisabled()
  })

  it("is read only for other roles: no adding, no ⋯, switches off limits, no examples", async () => {
    can.settings = false
    renderCard()
    expect(await screen.findByText("Bize 'siz' diye hitap et.")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Not ekle" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /notu için işlemler/ })).not.toBeInTheDocument()
    expect(await screen.findByRole("switch", { name: "Notları kullan" })).toBeDisabled()
  })
})
