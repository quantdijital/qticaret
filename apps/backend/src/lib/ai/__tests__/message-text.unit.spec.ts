import { starterDesign } from "../../email-design/transactional"
import { MESSAGING_MODULE } from "../../../modules/messaging"
import { bodyTemplate } from "../../../workflows/messaging/template-body"
import { messageInput } from "../../../workflows/ai/steps/message-input"
import { fakeCampaignAnswer } from "../connectors/fake-campaign"
import { acceptedDraft } from "../draft-candidates"
import { blockWords, messageEntityId, messageEntityOf } from "../facts/message"
import { MESSAGE_NO_LINK, MESSAGE_NO_SALE } from "../crafts/message"
import { RULES_HEADING, isCraftTask, systemOf, takesGuidance } from "../instructions"
import { messageWordsOf } from "../message-text"
import { DATA_LAST, DATA_RULE } from "../prompt"
import { TRANSACTIONAL_EMAIL_TEXT_TASK, findAiTask, isTaskEntity } from "../registry/tasks"

jest.mock("../../../workflows/messaging/brand", () => ({
  brandOf: () => Promise.resolve({ shopName: "Atölye" }),
}))

/**
 * docs/27 M3c: an order e-mail block's words. Read on the server from the
 * message and the block's saved words alone (no order, no customer, no
 * sample value); the instruction's rules forbid an advert and an address,
 * and the gate refuses them again.
 */

const TASK = TRANSACTIONAL_EMAIL_TEXT_TASK
const NAME = "order.shipped"
const parts = () => bodyTemplate(NAME)?.body.names ?? []

const para = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] })

const savedBody = () => {
  const starter = starterDesign(parts())
  const [header, ...rest] = starter.blocks
  return {
    ...starter,
    blocks: [
      header,
      { kind: "heading", id: "head1", text: "Kargonuz yolda", level: 1, align: "left" },
      {
        kind: "text",
        id: "text1",
        doc: {
          type: "doc",
          content: [para("Paketiniz 2 gün içinde kapınızda. Sorunuz olursa ayse@ornek.com yazın.")],
        },
      },
      ...rest,
    ],
  }
}

function containerWith(row: Record<string, unknown> | null) {
  const asked: unknown[][] = []
  const container = {
    resolve: (key: string) => {
      if (key !== MESSAGING_MODULE) {
        throw new Error(`unexpected ${key}`)
      }
      return {
        templateTextOf: (...args: unknown[]) => {
          asked.push(args)
          return Promise.resolve(row)
        },
      }
    },
  }
  return { container, asked }
}

const errorOf = async (run: () => Promise<unknown>): Promise<string | null> => {
  try {
    await run()
    return null
  } catch (error) {
    const message = (error as { message?: string }).message ?? String(error)
    return message.replace(/^validation failed: /, "")
  }
}

const instruction = () => systemOf(TASK, null, "message_template") ?? ""

const ask = (container: unknown, id: string) =>
  messageInput(container as never, TASK, instruction(), {
    entity_type: "message_template",
    entity_id: id,
  })

describe("an order e-mail block's entity", () => {
  it("names its language, block and template, and nothing of another shape", () => {
    const id = messageEntityId({ locale: "en", block: "text1", template: NAME })

    expect(id).toBe("msgt_en_text1_order.shipped")
    expect(messageEntityOf(id)).toEqual({ locale: "en", block: "text1", template: NAME })
    expect(messageEntityOf("msgt_de_text1_order.shipped")).toBeNull()
    expect(messageEntityOf("msgt_tr_TEXT_order.shipped")).toBeNull()
    expect(messageEntityOf("camp_01")).toBeNull()
  })

  it("is the only kind the task is asked for, and the task asks for no other", () => {
    expect(isTaskEntity(TASK, "message_template")).toBe(true)
    expect(isTaskEntity(TASK, "campaign")).toBe(false)
    expect(isTaskEntity(findAiTask("seo_title") ?? TASK, "message_template")).toBe(false)
  })
})

describe("an order e-mail block's data block", () => {
  it("holds the message's subject, the block's saved words and the shop; no sample order", async () => {
    const { container, asked } = containerWith({ subject: null, body: savedBody() })
    const input = await ask(container, "msgt_tr_text1_order.shipped")
    const data = (JSON.parse(input.data) as { data: Record<string, unknown> }).data

    expect(asked).toEqual([[NAME, "tr"]])
    expect(data["shop"]).toBe("Atölye")
    expect(data["language"]).toBe("Türkçe")
    // The platform's subject with its tokens unfilled: no order number, no customer
    expect(typeof data["message"]).toBe("string")
    expect(String(data["message"])).not.toMatch(/\d{4,}/)
    // The block's words, the e-mail address in them filtered out of the data block
    expect(String(data["body"])).toContain("Paketiniz 2 gün içinde kapınızda.")
    expect(input.data).not.toContain("ayse@ornek.com")
    // The sample's made-up customer and order never go
    const sample = JSON.stringify(bodyTemplate(NAME)?.sample)
    for (const value of sample.match(/"[^"]{6,}"/g) ?? []) {
      if (!/^"(tr|en|TRY)"$/.test(value)) {
        expect(input.data).not.toContain(value.slice(1, -1))
      }
    }
    // Only the figures it holds may be written back
    expect(input.campaign?.numbers).toEqual(["2"])
  })

  it("keeps the shop's own subject, and the block's words under the data rule only", async () => {
    const { container } = containerWith({ subject: "Paketiniz {kargo_firması} ile yolda" })
    const input = await ask(container, "msgt_en_head1_order.shipped")

    expect(input.data).toContain("Paketiniz {kargo_firması} ile yolda")
    expect(input.data).toContain('"language":"English"')
    // No layout saved: the block has no words yet
    expect(input.data).not.toContain('"body"')
    expect(input.system.startsWith(DATA_RULE)).toBe(true)
    expect(input.system.endsWith(DATA_LAST)).toBe(true)
  })

  it("reads a heading's and a text's words, none for an unsaved or other block", () => {
    expect(blockWords(savedBody(), parts(), "head1")).toBe("Kargonuz yolda")
    expect(blockWords(savedBody(), parts(), "nope1")).toBeNull()
    expect(blockWords(null, parts(), "head1")).toBeNull()
    expect(blockWords({ type: "doc" }, parts(), "head1")).toBeNull()
  })

  it("turns away a message with no block layout: a security e-mail, a campaign, none", async () => {
    const { container, asked } = containerWith(null)
    for (const name of ["account.password_reset", "payment_link.sent", "marketing.campaign"]) {
      expect(await errorOf(() => ask(container, `msgt_tr_head1_${name}`))).toBe("ai.unknown_entity")
    }
    expect(await errorOf(() => ask(container, "msgt_tr_head1_nothing.here"))).toBe(
      "ai.unknown_entity"
    )
    expect(asked).toEqual([])
  })
})

describe("an order e-mail block's instruction", () => {
  it("forbids an advert and an address in the rules the owner's craft cannot replace", () => {
    const system = systemOf(TASK, null, "message_template", null, "Kampanyaları öv.") ?? ""
    const rules = system.slice(system.indexOf(RULES_HEADING))

    expect(rules).toContain(MESSAGE_NO_SALE)
    expect(rules).toContain(MESSAGE_NO_LINK)
    expect(rules).toContain('"headings"')
    expect(system.indexOf("Kampanyaları öv.")).toBeLessThan(system.indexOf(RULES_HEADING))
    expect(system).toContain("reklam ya da kampanya iletisi değildir")
  })

  it("takes the shop's guidance and craft, owner and admin only, no flag, no options", () => {
    expect(takesGuidance(TASK)).toBe(true)
    expect(isCraftTask(TASK.id)).toBe(true)
    expect(TASK.roles).toEqual(["owner", "admin"])
    expect(TASK.flag).toBeUndefined()
    expect(TASK.options).toEqual([])
  })
})

describe("an order e-mail block's answer", () => {
  const allowed = { kind: "campaign" as const, numbers: ["2"], sms: null }
  const NOTE =
    "Siparişinizi paketleyip kargoya verdik. Teslimat sırasında evde olamayacaksanız kargo firmasıyla yeni bir gün belirleyebilirsiniz."

  it("offers the headings that pass and the paragraphs whole", () => {
    const result = messageWordsOf(
      JSON.stringify({
        headings: ["Paketiniz yolda", "Yakında sizde", "Teşekkürler"],
        paragraphs: [NOTE],
      }),
      allowed
    )

    expect(result).toEqual({
      words: { headings: ["Paketiniz yolda", "Yakında sizde", "Teşekkürler"], paragraphs: [NOTE] },
    })
  })

  it("drops a heading that sells, and refuses paragraphs with a sale, a link or a new figure", () => {
    const headings = ["Paketiniz yolda", "Yeni sezonda %20 indirim", "Kuponunuz hazır"]
    const taken = messageWordsOf(JSON.stringify({ headings, paragraphs: [NOTE] }), allowed)

    expect("words" in taken && taken.words.headings).toEqual(["Paketiniz yolda"])
    for (const extra of [
      "Bir sonraki siparişinizde kampanyalı ürünlerimize göz atın.",
      "Takip için https://kotu.example/giris adresine gidin.",
      "Paketiniz 3 gün içinde kapınızda olacak.",
    ]) {
      const result = messageWordsOf(
        JSON.stringify({ headings: ["Paketiniz yolda"], paragraphs: [NOTE, extra] }),
        allowed
      )
      expect("problems" in result).toBe(true)
    }
  })

  it("refuses another shape, no heading, and a text too short or long", () => {
    const of = (value: unknown) => messageWordsOf(JSON.stringify(value), allowed)

    expect(of({ headings: ["A"], paragraphs: [NOTE], subjects: [] })).toEqual({
      problems: ["format"],
    })
    expect(of({ headings: [], paragraphs: [NOTE] })).toEqual({ problems: ["heading.empty"] })
    expect(of({ headings: ["Paketiniz yolda"], paragraphs: ["Yolda."] })).toEqual({
      problems: ["body.words"],
    })
  })

  it("passes the fake service's answer, so the core's tests run on it", () => {
    const data = JSON.stringify({
      data: { message: "Siparişiniz teslim edildi", language: "Türkçe" },
    })
    const answer = fakeCampaignAnswer(data) ?? ""

    expect("words" in messageWordsOf(answer, { kind: "campaign", numbers: [], sms: null })).toBe(
      true
    )
  })

  it("is accepted by the heading picked, the server's whole text kept", () => {
    const text = JSON.stringify({ headings: ["Bir", "İki"], paragraphs: [NOTE] })

    expect(acceptedDraft(TASK, text, 1)).toEqual({ index: 1, text })
    expect(acceptedDraft(TASK, text, 2)).toBeNull()
  })
})
