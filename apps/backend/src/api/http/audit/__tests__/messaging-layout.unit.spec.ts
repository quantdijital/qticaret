import { MESSAGING_MODULE } from "../../../../modules/messaging"
import { MESSAGING_RESOURCES, layoutRecordOf } from "../resources/messaging"

/**
 * PR #583 security review (D3): the log of an order e-mail's layout says
 * where it sends customers (buttons, pictures, the texts' links) and holds
 * the body's digest, so a changed word or link never passes unseen.
 */

const body = {
  type: "email",
  version: 1,
  blocks: [
    { kind: "header", id: "header", align: "center" },
    { kind: "system", id: "smessage", part: "message" },
    {
      kind: "text",
      id: "t1",
      doc: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "buraya",
                marks: [{ type: "link", attrs: { href: "https://disari.example/x" } }],
              },
            ],
          },
        ],
      },
    },
    { kind: "button", id: "b1", label: "Bak", href: "/hesabim", align: "center" },
    { kind: "image", id: "i1", src: "https://cdn.example/a.png", alt: "a", href: null },
    { kind: "footer", id: "footer" },
  ],
}

describe("layoutRecordOf", () => {
  it("names the blocks, every link and picture, and the body's digest", () => {
    const record = layoutRecordOf(body)
    expect(record?.layout).toEqual([
      "header",
      "system:message",
      "text",
      "button",
      "image",
      "footer",
    ])
    expect(record?.links).toEqual([
      "https://disari.example/x",
      "/hesabim",
      "https://cdn.example/a.png",
    ])
    expect(record?.sha256).toMatch(/^[0-9a-f]{64}$/)
  })

  it("changes the digest when only a word changes", () => {
    const reworded = {
      ...body,
      blocks: body.blocks.map((each) => (each.id === "b1" ? { ...each, label: "Bakın" } : each)),
    }
    expect(layoutRecordOf(reworded)?.sha256).not.toBe(layoutRecordOf(body)?.sha256)
  })

  it("is null for the classic layout", () => {
    expect(layoutRecordOf(null)).toBeNull()
  })
})

describe("the layout route's snapshot", () => {
  it("logs the links and digest in the language asked", async () => {
    const resource = MESSAGING_RESOURCES.find((each) => each.route.endsWith("/body"))
    const templateTextOf = jest.fn(() => Promise.resolve({ body }))
    const scope = {
      resolve: (key: string) => {
        expect(key).toBe(MESSAGING_MODULE)
        return { templateTextOf }
      },
    }
    const snapshot = await resource?.snapshot({
      scope,
      params: { name: "order.placed" },
      body: { locale: "en" },
    })
    expect(templateTextOf).toHaveBeenCalledWith("order.placed", "en")
    expect(snapshot).toMatchObject({
      locale: "en",
      links: expect.arrayContaining(["https://disari.example/x"]) as unknown,
      sha256: expect.stringMatching(/^[0-9a-f]{64}$/) as unknown,
    })
  })
})
