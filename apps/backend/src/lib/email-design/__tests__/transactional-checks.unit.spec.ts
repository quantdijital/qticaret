import { MESSAGE_TEMPLATES } from "../../messaging/templates"
import {
  COMMERCIAL_WORDS,
  EXTERNAL_LINK,
  INBOX_SAFE_BYTES,
  assertInboxFit,
  commercialWarnings,
  externalLinkWarnings,
} from "../transactional-checks"
import { starterDesign } from "../transactional"
import type { TransactionalDesign } from "../transactional"

/**
 * PR #583 security review (D1, D2): an order e-mail's layout is refused
 * when Gmail would cut it or the order's parts would fall past its first
 * ~90 KB, and its words are flagged (never refused) when they read like
 * an advertisement.
 */

const PARTS = MESSAGE_TEMPLATES["order.placed"].body?.names ?? []
const starter = starterDesign(PARTS)

const errorOf = async (run: () => Promise<unknown>): Promise<string | null> => {
  try {
    await run()
    return null
  } catch (error) {
    return (error as { safeMessage?: string }).safeMessage ?? String(error)
  }
}

/** A draw where every block weighs `each` bytes: the HTML's size follows the layout. */
const drawWeighing = (each: number) =>
  jest.fn((doc: TransactionalDesign) => {
    const bytes = doc.blocks.length * each
    return Promise.resolve({ bytes, clipped: bytes > 102 * 1024 })
  })

describe("assertInboxFit", () => {
  it("takes a small layout, drawn once", async () => {
    const draw = drawWeighing(1000)
    expect(await errorOf(() => assertInboxFit(starter, draw))).toBeNull()
    expect(draw).toHaveBeenCalledTimes(1)
  })

  it("refuses a layout Gmail would cut", async () => {
    const draw = jest.fn(() => Promise.resolve({ bytes: 200_000, clipped: true }))
    expect(await errorOf(() => assertInboxFit(starter, draw))).toBe("email_design.too_large")
  })

  it("refuses one whose order parts end past the first 90 KB", async () => {
    const heavy = { kind: "spacer", id: "big", size: "l" } as TransactionalDesign["blocks"][number]
    const doc: TransactionalDesign = { ...starter, blocks: [heavy, ...starter.blocks] }
    const draw = jest.fn((each: TransactionalDesign) => {
      const bytes = each.blocks.some((block) => block.id === "big") ? INBOX_SAFE_BYTES + 500 : 1000
      return Promise.resolve({ bytes, clipped: false })
    })
    expect(await errorOf(() => assertInboxFit(doc, draw))).toBe("email_design.too_large")
    // The head drawn: up to the last system block, the footer left out
    const head = draw.mock.calls[1]?.[0]
    expect(head?.blocks.at(-1)?.kind).toBe("system")
  })

  it("takes one past 90 KB whose order parts all come first", async () => {
    const draw = jest.fn((each: TransactionalDesign) =>
      Promise.resolve({
        bytes: each.blocks.at(-1)?.kind === "footer" ? INBOX_SAFE_BYTES + 500 : 4000,
        clipped: false,
      })
    )
    expect(await errorOf(() => assertInboxFit(starter, draw))).toBeNull()
    expect(draw).toHaveBeenCalledTimes(2)
  })
})

const withText = (text: string): TransactionalDesign => ({
  ...starter,
  blocks: [
    ...starter.blocks,
    {
      kind: "text",
      id: "t1",
      doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] },
    },
  ],
})

describe("commercialWarnings", () => {
  it("has nothing to say of the starter layout", () => {
    expect(commercialWarnings(starter)).toEqual([])
  })

  it.each([
    "Bir sonraki siparişinize özel indirim!",
    "İNDİRİM KODU: YAZ",
    "Kampanyamızı kaçırmayın",
    "Sepette %20 daha",
    "Up to 30 % off",
    "BIG DISCOUNT this week",
    "Summer sale",
  ])("flags %j", (text) => {
    expect(commercialWarnings(withText(text))).toEqual([COMMERCIAL_WORDS])
  })

  it.each(["Siparişiniz için teşekkürler.", "Wholesale orders ship on Monday."])(
    "lets %j by",
    (text) => {
      expect(commercialWarnings(withText(text))).toEqual([])
    }
  )

  it("reads a button's label too", () => {
    const doc: TransactionalDesign = {
      ...starter,
      blocks: [
        ...starter.blocks,
        {
          kind: "button",
          id: "b1",
          label: "Kuponu kullan",
          href: "/",
          align: "center",
        },
      ],
    }
    expect(commercialWarnings(doc)).toEqual([COMMERCIAL_WORDS])
  })
})

/** PR #584 security review (D1): a link away from the shop is shown, never refused. */
describe("externalLinkWarnings", () => {
  const SHOP = "https://magaza.example"
  const withBlock = (block: TransactionalDesign["blocks"][number]): TransactionalDesign => ({
    ...starter,
    blocks: [block, ...starter.blocks],
  })
  const button = (href: string) =>
    withBlock({ kind: "button", id: "b1", label: "Aç", href, align: "center" })
  const linkedText = (href: string): TransactionalDesign =>
    withBlock({
      kind: "text",
      id: "t1",
      doc: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              { type: "text", text: "buradan", marks: [{ type: "link", attrs: { href } }] },
            ],
          },
        ],
      },
    })

  it("has nothing to say of the starter layout, a path or the shop's own host", () => {
    expect(externalLinkWarnings(starter, SHOP)).toEqual([])
    expect(externalLinkWarnings(button("/hesap"), SHOP)).toEqual([])
    expect(externalLinkWarnings(button("https://magaza.example/kampanya"), SHOP)).toEqual([])
    expect(externalLinkWarnings(button("https://www.magaza.example/"), SHOP)).toEqual([])
  })

  it("flags a button, a linked picture and a text's link to another site", () => {
    expect(externalLinkWarnings(button("https://magaza.example.evil.test/giris"), SHOP)).toEqual([
      EXTERNAL_LINK,
    ])
    const picture = withBlock({
      kind: "image",
      id: "i1",
      src: "https://magaza.example/a.png",
      alt: "Görsel",
      href: "https://baska.example/",
    })
    expect(externalLinkWarnings(picture, SHOP)).toEqual([EXTERNAL_LINK])
    expect(externalLinkWarnings(linkedText("https://baska.example/"), SHOP)).toEqual([
      EXTERNAL_LINK,
    ])
  })

  it("leaves a picture without a link alone, and flags every absolute link with no shop address", () => {
    const picture = withBlock({
      kind: "image",
      id: "i1",
      src: "https://cdn.example/a.png",
      alt: "Görsel",
      href: null,
    })
    expect(externalLinkWarnings(picture, SHOP)).toEqual([])
    expect(externalLinkWarnings(button("https://magaza.example/"), null)).toEqual([EXTERNAL_LINK])
    expect(externalLinkWarnings(button("/hesap"), null)).toEqual([])
  })
})
