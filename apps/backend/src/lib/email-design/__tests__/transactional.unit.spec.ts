import { MESSAGE_TEMPLATES } from "../../messaging/templates"
import type { BodyPart } from "../../messaging/templates/parts"
import {
  COMMERCIAL_KINDS,
  assertKnownTokens,
  parseTransactionalDesign,
  starterDesign,
  storedTransactionalDesign,
} from "../transactional"

/**
 * docs/27 M3 (transactional bodies): what a saved order e-mail layout may
 * hold. The template's parts are system blocks, each exactly once; they
 * move but never go; nothing commercial gets in.
 */

const PLACED = MESSAGE_TEMPLATES["order.placed"].body?.names ?? []
const SHIPPED = MESSAGE_TEMPLATES["order.shipped"].body?.names ?? []

const errorOf = (run: () => unknown): string | null => {
  try {
    run()
    return null
  } catch (error) {
    return (error as { safeMessage?: string }).safeMessage ?? String(error)
  }
}

const withBlocks = (blocks: unknown[]) => ({ type: "email", version: 1, blocks })

const system = (part: BodyPart, id = `s${part.replace(/_/g, "")}`) => ({
  kind: "system",
  id,
  part,
})

describe("the four first templates have parts", () => {
  it.each(["order.placed", "order.shipped", "order.delivered", "order.invoiced"] as const)(
    "%s offers the message first, then its own parts",
    (name) => {
      const names = MESSAGE_TEMPLATES[name].body?.names ?? []
      expect(names[0]).toBe("message")
      expect(names.length).toBeGreaterThan(1)
      expect(parseTransactionalDesign(starterDesign(names), names).blocks).toHaveLength(
        names.length + 2
      )
    }
  )
})

describe("parseTransactionalDesign", () => {
  it("lets the shop move a system block and add its own around it", () => {
    const doc = parseTransactionalDesign(
      withBlocks([
        system("order_summary"),
        { kind: "heading", id: "own1", text: "Teşekkürler {müşteri_adı}" },
        system("message"),
        system("payment"),
        system("order_link"),
        { kind: "footer", id: "footer" },
      ]),
      PLACED
    )
    expect(doc.blocks.map((each) => each.kind)).toEqual([
      "system",
      "heading",
      "system",
      "system",
      "system",
      "footer",
    ])
  })

  it.each([...COMMERCIAL_KINDS])(
    "refuses a %s block: it would make the e-mail commercial",
    (kind) => {
      const blocks = [...starterDesign(PLACED).blocks]
      blocks.splice(1, 0, {
        kind,
        id: "sell1",
        product_ids: [],
        promotion_id: null,
      } as never)
      expect(errorOf(() => parseTransactionalDesign(withBlocks(blocks), PLACED))).toBe(
        "email_design.commercial_block"
      )
    }
  )

  it("refuses a layout missing a system block: it cannot be deleted", () => {
    const blocks = starterDesign(PLACED).blocks.filter(
      (each) => !(each.kind === "system" && each.part === "order_summary")
    )
    expect(errorOf(() => parseTransactionalDesign(withBlocks(blocks), PLACED))).toBe(
      "email_design.system_block_missing"
    )
  })

  it("refuses a system block twice", () => {
    const blocks = [...starterDesign(PLACED).blocks, system("payment", "again1")]
    expect(errorOf(() => parseTransactionalDesign(withBlocks(blocks), PLACED))).toBe(
      "email_design.system_block_repeated"
    )
  })

  it("refuses another template's part, and a part no template has", () => {
    const tracking = [...starterDesign(PLACED).blocks, system("tracking")]
    expect(errorOf(() => parseTransactionalDesign(withBlocks(tracking), PLACED))).toBe(
      "email_design.system_block_unknown"
    )
    const made = [...starterDesign(SHIPPED).blocks, { kind: "system", id: "made1", part: "secret" }]
    expect(errorOf(() => parseTransactionalDesign(withBlocks(made), SHIPPED))).toBe(
      "email_design.system_block_unknown"
    )
  })

  it("puts the footer last, and adds it when it is missing", () => {
    const blocks = starterDesign(SHIPPED).blocks
    const moved = [blocks.at(-1), ...blocks.slice(0, -1)]
    expect(parseTransactionalDesign(withBlocks(moved), SHIPPED).blocks.at(-1)?.kind).toBe("footer")
    const none = blocks.slice(0, -1)
    expect(parseTransactionalDesign(withBlocks(none), SHIPPED).blocks.at(-1)?.kind).toBe("footer")
  })

  it("refuses repeated ids, a link that is not https or a shop path, and HTML-bearing junk", () => {
    const starter = starterDesign(SHIPPED).blocks
    expect(
      errorOf(() =>
        parseTransactionalDesign(
          withBlocks([...starter, { kind: "divider", id: "header" }]),
          SHIPPED
        )
      )
    ).toBe("email_design.block_id_repeated")
    expect(
      errorOf(() =>
        parseTransactionalDesign(
          withBlocks([
            ...starter,
            { kind: "button", id: "btn1", label: "Bak", href: "javascript:alert(1)" },
          ]),
          SHIPPED
        )
      )
    ).toBe("email_design.link_invalid")
    expect(errorOf(() => parseTransactionalDesign({ type: "doc", content: [] }, SHIPPED))).toBe(
      "email_design.invalid"
    )
  })
})

describe("storedTransactionalDesign", () => {
  it("reads a stored layout the template still takes; anything else is the classic layout (null)", () => {
    expect(storedTransactionalDesign(starterDesign(PLACED), PLACED)).not.toBeNull()
    expect(storedTransactionalDesign(null, PLACED)).toBeNull()
    expect(storedTransactionalDesign(starterDesign(SHIPPED), PLACED)).toBeNull()
    expect(storedTransactionalDesign({ nonsense: true }, PLACED)).toBeNull()
  })
})

describe("assertKnownTokens", () => {
  const tokens = Object.keys(MESSAGE_TEMPLATES["order.placed"].editable?.tokens ?? {})

  it("takes the template's own tokens in headings and texts", () => {
    const doc = parseTransactionalDesign(
      withBlocks([
        ...starterDesign(PLACED).blocks,
        { kind: "heading", id: "own1", text: "{sipariş_no} numaralı sipariş" },
        {
          kind: "text",
          id: "own2",
          doc: {
            type: "doc",
            content: [{ type: "paragraph", content: [{ type: "text", text: "{müşteri_adı}" }] }],
          },
        },
      ]),
      PLACED
    )
    expect(() => {
      assertKnownTokens(doc, tokens)
    }).not.toThrow()
  })

  it("refuses one the template does not offer, wherever it is written", () => {
    const doc = parseTransactionalDesign(
      withBlocks([
        ...starterDesign(PLACED).blocks,
        {
          kind: "text",
          id: "own2",
          doc: {
            type: "doc",
            content: [{ type: "paragraph", content: [{ type: "text", text: "{kupon}" }] }],
          },
        },
      ]),
      PLACED
    )
    expect(
      errorOf(() => {
        assertKnownTokens(doc, tokens)
      })
    ).toBe("messaging.template_token_unknown")
  })
})
