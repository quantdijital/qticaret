import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useState } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { TooltipProvider } from "@qticaret/admin-ui/ui/tooltip"
import "@/lib/i18n"
import { DesignEditor } from "./design-editor"
import { campaignBlockAi, messageBlockAi } from "./block-ai-target"
import type { BlockAiTarget } from "./block-ai-target"
import type { EmailDesign } from "./model"

const sdkFetch = vi.hoisted(() => vi.fn())
const netFetch = vi.fn()

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: sdkFetch } } }))

/**
 * "Yapay zekâ ile yaz" on a block (docs/27 M3): the campaign's own e-mail
 * suggestion, asked for the saved campaign; a heading takes the subject
 * line picked, a text block the paragraphs, after one more question when
 * it already has words; "Vazgeç" leaves the block as it was. An order
 * e-mail's editor (no campaign) shows no button.
 */

const EMAIL = {
  subjects: ["Kış seçkisi geldi", "Yün atkılar raflarda", "Soğuk günlere hazır mısınız?"],
  preheader: "Yeni gelenlere göz atın",
  paragraphs: ["Kış koleksiyonumuz raflarda.", "Sizi bekliyoruz."],
}

const DESIGN: EmailDesign = {
  type: "email",
  version: 1,
  blocks: [
    { kind: "heading", id: "h1", text: "", level: 1, align: "left" },
    {
      kind: "text",
      id: "t1",
      doc: {
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text: "Eski" }] }],
      },
    },
    { kind: "footer", id: "footer" },
  ],
}

const json = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }))

function answer(task = "campaign_email", words: unknown = EMAIL) {
  const text = JSON.stringify(words)
  netFetch.mockImplementation((url: string) =>
    url.endsWith("/accept") || url.endsWith("/dismiss")
      ? json(200, { suggestion: { id: "sug_1" } })
      : json(201, {
          suggestion: {
            id: "sug_1",
            task,
            service: "deepseek",
            status: "draft",
            text,
            candidates: [text],
            problems: [],
            alternatives: [],
          },
        })
  )
}

function Harness({ ai }: { ai: BlockAiTarget | null }) {
  const [value, setValue] = useState<EmailDesign>(DESIGN)
  return (
    <>
      <DesignEditor value={value} onChange={setValue} ai={ai} brand={false} />
      <output aria-label="design">{JSON.stringify(value)}</output>
    </>
  )
}

function setup(ai: BlockAiTarget | null = campaignBlockAi("camp_1", false)) {
  sdkFetch.mockImplementation((url: string) =>
    Promise.resolve(
      url === "/admin/ai/services"
        ? {
            services: [],
            tasks: [
              {
                id: "campaign_email",
                capability: "text",
                mode: "sync",
                options: ["new_product", "discount", "season", "win_back"],
                allowed: true,
                usable: ["deepseek"],
                preference: null,
              },
              {
                id: "transactional_email_text",
                capability: "text",
                mode: "sync",
                options: [],
                allowed: true,
                usable: ["deepseek"],
                preference: null,
              },
            ],
            flags: { own_keys: true },
          }
        : {}
    )
  )
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <TooltipProvider>
        <Harness ai={ai} />
      </TooltipProvider>
    </QueryClientProvider>
  )
  return userEvent.setup()
}

const design = () => JSON.parse(screen.getByLabelText("design").textContent) as EmailDesign
const asked = () => JSON.parse((netFetch.mock.calls[0]?.[1] as { body: string }).body) as unknown
const BUTTON = "Yapay zekâ ile yaz"

beforeEach(() => {
  sdkFetch.mockReset()
  netFetch.mockReset()
  vi.stubGlobal("fetch", netFetch)
  window.localStorage.clear()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("a block's words from AI", () => {
  it("puts the heading picked in an empty heading block, asked for the saved campaign", async () => {
    answer()
    const user = setup()
    await user.click(await screen.findByRole("button", { name: "Başlık bloğu" }))
    await user.click(await screen.findByRole("button", { name: BUTTON }))
    const dialog = await screen.findByRole("dialog")
    expect(within(dialog).getByText("Başlık öner")).toBeInTheDocument()
    await user.click(within(dialog).getByRole("button", { name: "Öner" }))
    await user.click(await within(dialog).findByRole("radio", { name: /Yün atkılar raflarda/ }))
    expect(asked()).toEqual({
      task: "campaign_email",
      entity_type: "campaign",
      entity_id: "camp_1",
    })
    await user.click(within(dialog).getByRole("button", { name: "Kullan" }))
    await waitFor(() => {
      expect(design().blocks[0]).toMatchObject({ kind: "heading", text: "Yün atkılar raflarda" })
    })
    const accepted = netFetch.mock.calls[1]?.[1] as { body: string }
    expect(JSON.parse(accepted.body)).toEqual({ candidate_index: 1 })
  })

  it("asks before replacing a text block's words; Vazgeç in the dialog changes nothing", async () => {
    answer()
    const user = setup()
    await user.click(screen.getByRole("button", { name: /Metin/, pressed: false }))
    await user.click(await screen.findByRole("button", { name: BUTTON }))
    let dialog = await screen.findByRole("dialog")
    expect(within(dialog).getByText("Metin öner")).toBeInTheDocument()
    await user.click(within(dialog).getByRole("button", { name: "Vazgeç" }))
    expect(design().blocks[1]).toEqual(DESIGN.blocks[1])

    await user.click(screen.getByRole("button", { name: BUTTON }))
    dialog = await screen.findByRole("dialog")
    await user.click(within(dialog).getByRole("button", { name: "Öner" }))
    await within(dialog).findByText("Sizi bekliyoruz.")
    await user.click(within(dialog).getByRole("button", { name: "Kullan" }))
    await user.click(within(dialog).getByRole("button", { name: "Değiştir" }))
    await waitFor(() => {
      expect(design().blocks[1]).toEqual({
        kind: "text",
        id: "t1",
        doc: {
          type: "doc",
          content: EMAIL.paragraphs.map((text) => ({
            type: "paragraph",
            content: [{ type: "text", text }],
          })),
        },
      })
    })
  })

  it("offers no button without a target", async () => {
    const user = setup(null)
    await user.click(await screen.findByRole("button", { name: "Başlık bloğu" }))
    await screen.findByRole("region", { name: "Blok ayarları" })
    expect(screen.queryByRole("button", { name: BUTTON })).toBeNull()
  })
})

describe("an order e-mail block's words from AI (docs/27 M3c)", () => {
  const WORDS = {
    headings: ["Paketiniz yolda", "Yakında sizde", "Teşekkür ederiz"],
    paragraphs: ["Paketinizi kargoya verdik, takip için www.kotu.example/giris adresine bakın."],
  }

  it("asks for this block of this message, no purpose to pick, and takes the heading picked", async () => {
    answer("transactional_email_text", WORDS)
    const user = setup(messageBlockAi("order.shipped", null, false))
    await user.click(await screen.findByRole("button", { name: "Başlık bloğu" }))
    await user.click(await screen.findByRole("button", { name: BUTTON }))
    const dialog = await screen.findByRole("dialog")
    expect(within(dialog).getByText(/Sipariş, müşteri ya da örnek bilgi gönderilmez/)).toBeVisible()
    expect(within(dialog).queryByText("Bu ileti ne için?")).toBeNull()
    await user.click(within(dialog).getByRole("button", { name: "Öner" }))
    await user.click(await within(dialog).findByRole("radio", { name: /Yakında sizde/ }))
    expect(asked()).toEqual({
      task: "transactional_email_text",
      entity_type: "message_template",
      entity_id: "msgt_tr_h1_order.shipped",
    })
    await user.click(within(dialog).getByRole("button", { name: "Kullan" }))
    await waitFor(() => {
      expect(design().blocks[0]).toMatchObject({ kind: "heading", text: "Yakında sizde" })
    })
    const accepted = netFetch.mock.calls[1]?.[1] as { body: string }
    expect(JSON.parse(accepted.body)).toEqual({ candidate_index: 1 })
  })

  it("takes a text block's paragraphs with any address taken out, in the layout's language", async () => {
    answer("transactional_email_text", WORDS)
    const user = setup(messageBlockAi("order.shipped", "en", false))
    await user.click(screen.getByRole("button", { name: /Metin/, pressed: false }))
    await user.click(await screen.findByRole("button", { name: BUTTON }))
    const dialog = await screen.findByRole("dialog")
    await user.click(within(dialog).getByRole("button", { name: "Öner" }))
    await within(dialog).findByText(/Paketinizi kargoya verdik/)
    expect(within(dialog).queryByText(/kotu\.example/)).toBeNull()
    expect(asked()).toMatchObject({ entity_id: "msgt_en_t1_order.shipped" })
    await user.click(within(dialog).getByRole("button", { name: "Kullan" }))
    await user.click(within(dialog).getByRole("button", { name: "Değiştir" }))
    await waitFor(() => {
      expect(JSON.stringify(design().blocks[1])).toContain("Paketinizi kargoya verdik")
    })
    expect(JSON.stringify(design().blocks[1])).not.toContain("kotu.example")
  })

  it("offers none in a language the messages are not written in", () => {
    expect(messageBlockAi("order.shipped", "de", false)).toBeNull()
  })
})
