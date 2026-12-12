import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { turnAnswerOf } from "../api/chat"
import { messageOf } from "../api/read"
import type { Block } from "../api/types"
import { BlockView, ChatMessageView } from "../components/chat-message"

/**
 * "Bunu mağaza notlarına ekleyeyim mi?" (adr/0093 Ek 2026-12-06): the
 * reply's offered note, saved as the assistant's on "Kaydet", turned down
 * on "Hayır", never saved twice; the server's refusal reads on the card.
 * A block this panel does not know draws nothing.
 */

const fetchMock = vi.hoisted(() => vi.fn())
const can = vi.hoisted(() => ({ settings: true }))
vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("@/features/auth/api/staff", () => ({ useCan: () => can.settings }))
vi.mock("@/features/auth/api/me", () => ({ useCurrentUser: () => ({ id: "user_1" }) }))
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children, className }: { to: string; children: ReactNode; className?: string }) => (
    <a href={to} className={className}>
      {children}
    </a>
  ),
  useNavigate: () => vi.fn(),
}))

const TEXT = "Kargo 150 TL üstü ücretsiz."
let kept: string[]
const posts: unknown[] = []

function draw(block: Block) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <BlockView block={block} />
    </QueryClientProvider>
  )
}

beforeEach(() => {
  can.settings = true
  kept = []
  posts.length = 0
  window.localStorage.clear()
  fetchMock.mockReset()
  fetchMock.mockImplementation((url: string, init?: { method?: string; body?: unknown }) => {
    if (url === "/admin/ai/notes" && (init?.method ?? "GET") === "GET") {
      return Promise.resolve({
        notes: kept.map((text, index) => ({
          id: `ainote_${String(index)}`,
          text,
          source: "assistant",
          updated_by_name: null,
          created_at: "2026-12-06T09:00:00.000Z",
          updated_at: "2026-12-06T09:00:00.000Z",
        })),
        limits: { text: 300, count: 30, total: 4000 },
      })
    }
    posts.push(init?.body)
    kept.push((init?.body as { text: string }).text)
    return Promise.resolve({ note: { id: "ainote_x", text: TEXT, source: "assistant" } })
  })
})

describe("the offered note's card", () => {
  it("saves the note as the assistant's once, then reads saved with a link to the notes", async () => {
    draw({ type: "note_suggestion", text: TEXT })
    expect(screen.getByText("Bunu mağaza notlarına ekleyeyim mi?")).toBeInTheDocument()
    expect(screen.getByText(TEXT)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Hayır" }).className).toContain(
      "text-destructive-text"
    )

    await userEvent.click(screen.getByRole("button", { name: "Kaydet" }))

    expect(await screen.findByText("Not kaydedildi")).toBeInTheDocument()
    expect(posts).toEqual([{ text: TEXT, source: "assistant" }])
    expect(screen.getByRole("link", { name: "Notları aç" })).toHaveAttribute(
      "href",
      "/extensions/$id"
    )
    expect(screen.queryByRole("button", { name: "Kaydet" })).not.toBeInTheDocument()
  })

  it("reads saved when the notes already hold the text (a reload): no second save", async () => {
    kept = [`  ${TEXT} `]
    draw({ type: "note_suggestion", text: TEXT })
    expect(await screen.findByText("Not kaydedildi")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Kaydet" })).not.toBeInTheDocument()
  })

  it("shows the server's refusal and keeps the card", async () => {
    fetchMock.mockImplementation((url: string, init?: { method?: string }) =>
      (init?.method ?? "GET") === "GET"
        ? Promise.resolve({ notes: [], limits: { text: 300, count: 30, total: 4000 } })
        : Promise.reject(
            Object.assign(new Error("En çok 30 not tutulabilir."), {
              status: 400,
              message: "En çok 30 not tutulabilir. Yeni not için önce birini silin.",
            })
          )
    )
    draw({ type: "note_suggestion", text: TEXT })
    await userEvent.click(screen.getByRole("button", { name: "Kaydet" }))
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "En çok 30 not tutulabilir. Yeni not için önce birini silin."
    )
    expect(screen.getByRole("button", { name: "Kaydet" })).toBeEnabled()
  })

  it("goes on 'Hayır' and stays away for the same text", async () => {
    const first = draw({ type: "note_suggestion", text: TEXT })
    await userEvent.click(screen.getByRole("button", { name: "Hayır" }))
    expect(screen.queryByText(TEXT)).not.toBeInTheDocument()
    first.unmount()

    draw({ type: "note_suggestion", text: TEXT })
    expect(screen.queryByText(TEXT)).not.toBeInTheDocument()
    expect(posts).toEqual([])
  })

  it("is not drawn for a role that does not write notes", () => {
    can.settings = false
    const { container } = draw({ type: "note_suggestion", text: TEXT })
    // Its box stays empty and takes no room (`empty:hidden`)
    expect(container.firstElementChild).toBeEmptyDOMElement()
    expect(container.firstElementChild?.className).toContain("empty:hidden")
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("is read from the server only as one line within the note's limit", () => {
    const blocks = messageOf({
      id: "m1",
      role: "assistant",
      blocks: [
        { type: "note_suggestion", text: ` ${TEXT} ` },
        { type: "note_suggestion", text: "iki\nsatır" },
        { type: "note_suggestion", text: "x".repeat(301) },
        { type: "note_suggestion", text: 5 },
      ],
    })?.blocks
    expect(blocks).toEqual([{ type: "note_suggestion", text: TEXT }])
  })
})

describe("a block this panel does not know", () => {
  it("draws nothing rather than breaking the reply", () => {
    const strange = { type: "video", url: "https://ornek.com" } as unknown as Block
    const { container } = draw(strange)
    expect(container).toBeEmptyDOMElement()
  })
})

describe("the shop notes' quiet line", () => {
  const reply = (notes_used?: number) => ({
    id: "m1",
    role: "assistant" as const,
    created_at: "2026-12-06T09:00:00.000Z",
    blocks: [{ type: "text" as const, text: "Tamam." }],
    ...(notes_used === undefined ? {} : { notes_used }),
  })

  it("says the notes were used, linking to them, only when they were", () => {
    const client = new QueryClient()
    const { rerender } = render(
      <QueryClientProvider client={client}>
        <ChatMessageView message={reply(2)} />
      </QueryClientProvider>
    )
    expect(screen.getByRole("link", { name: "Mağaza notlarınız kullanıldı" })).toHaveAttribute(
      "href",
      "/extensions/$id"
    )
    rerender(
      <QueryClientProvider client={client}>
        <ChatMessageView message={reply()} />
      </QueryClientProvider>
    )
    expect(screen.queryByText("Mağaza notlarınız kullanıldı")).not.toBeInTheDocument()
  })
})

describe("a turn's answer", () => {
  const body = (notes_used: unknown) => ({
    conversation: { id: "aichat_1", title: "x", created_at: "2026-12-06T09:00:00.000Z" },
    user_message: { id: "u1", role: "user", blocks: [{ type: "text", text: "Soru" }] },
    message: { id: "m1", role: "assistant", blocks: [{ type: "text", text: "Cevap" }] },
    notes_used,
  })

  it("carries the notes used onto its reply, and none when there were none", () => {
    expect(turnAnswerOf(body(3)).message.notes_used).toBe(3)
    for (const none of [0, -1, 1.5, "2", undefined]) {
      expect(turnAnswerOf(body(none)).message).not.toHaveProperty("notes_used")
    }
  })
})
