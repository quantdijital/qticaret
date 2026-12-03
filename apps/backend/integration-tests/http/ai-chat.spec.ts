import { randomUUID } from "node:crypto"
import type { ICustomerModuleService } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { fakeSecret } from "@qticaret/testing"
import { resetAiBreakers } from "../../src/lib/ai/breaker"
import { fakeToolConnector } from "../../src/lib/ai/connectors/fake-tools"
import type { ConverseRequest, ConverseResult } from "../../src/lib/ai/connectors/types"
import { AI_CHAT_MODULE } from "../../src/modules/ai-chat"
import type AiChatModuleService from "../../src/modules/ai-chat/service"
import { AUDIT_LOG_MODULE } from "../../src/modules/audit-log"
import type AuditLogModuleService from "../../src/modules/audit-log/service"
import { PLATFORM_SETTINGS_MODULE } from "../../src/modules/platform-settings"
import { AI_ASSISTANT } from "../../src/modules/platform-settings/features"
import type PlatformSettingsModuleService from "../../src/modules/platform-settings/service"
import { placeOrder } from "../../src/scripts/seed/orders/place"
import { createAdminUser } from "../helpers/admin"
import { aiRecords, connectFake, pushPlan } from "../helpers/ai"
import { managedForThisFile } from "../helpers/control-plane"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { stockShop, stockedProduct } from "../helpers/stock"

jest.setTimeout(240 * 1000)

interface Conversation {
  id: string
  title: string
  created_at: string
  updated_at: string
}

interface Block {
  type: "text" | "table" | "chart" | "screens"
  text?: string
  title?: string
  chart?: string
  x?: { key: string }
  series?: { key: string; format: string }[]
  columns?: { key: string }[]
  rows?: Record<string, string | number | null>[]
  currency?: string
}

interface Message {
  id: string
  role: "user" | "assistant"
  created_at: string
  blocks: Block[]
  suggestions?: string[]
}

interface Turn {
  conversation: Conversation
  user_message: Message
  message: Message
}

interface View {
  data_ref: string
  name: string
  rows: (string | number | null)[][]
}

type Step = (request: ConverseRequest) => ConverseResult

const USAGE = { inputTokens: 10, outputTokens: 5 }
const ADDRESS = { first_name: "Ayşe", last_name: "Yılmaz", address_1: "Demo Sokak 1" }

/** The datasets the turn's last tool result names, as the model is shown them. */
function viewsOf(request: ConverseRequest): View[] {
  const tool = [...request.messages].reverse().find((each) => each.role === "tool")
  if (tool === undefined || typeof tool.content !== "string") {
    return []
  }
  const wrapped = JSON.parse(tool.content) as { data?: { datasets?: View[] } }
  return wrapped.data?.datasets ?? []
}

const call = (id: string, name: string, args: Record<string, unknown>): ConverseResult => ({
  toolCalls: [{ id, name, arguments: JSON.stringify(args) }],
  usage: USAGE,
})

interface StreamEvent {
  name: string
  data: Record<string, unknown>
}

/** A streamed turn's events in order; the keep-alive comments are none. */
const eventsOf = (body: string): StreamEvent[] =>
  body.split("\n\n").flatMap((chunk) => {
    const name = /^event: (.+)$/m.exec(chunk)?.[1]
    const data = /^data: (.+)$/m.exec(chunk)?.[1]
    return name === undefined || data === undefined
      ? []
      : [{ name, data: JSON.parse(data) as Record<string, unknown> }]
  })

/**
 * adr/0093: the chat page's routes end to end on the fake service, whose
 * answers each test scripts (`converse` replaced). A turn reads a report
 * with a tool, has the server build a chart or a table from it and
 * answers in words; the conversation is kept for its asker alone, who
 * lists, reads, renames and deletes it. Customers' names reach the
 * person's table and never the service.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    // Plainly fake, fresh per run (docs/04)
    const key = `test-key-${fakeSecret()}`
    let owner: { headers: Record<string, string>; userId: string }
    const settings = () =>
      getContainer().resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
    const turn = (headers: Record<string, string>, body: Record<string, unknown>) =>
      settle(http.post<Turn>("/admin/ai/chat/turns", body, { headers }))
    const streamed = (headers: Record<string, string>, body: Record<string, unknown>) =>
      settle(
        http.post<string>("/admin/ai/chat/turns/stream", body, { headers, responseType: "text" })
      )
    const get = <T>(url: string, headers = owner.headers) => settle(http.get<T>(url, { headers }))
    const rename = (id: string, title: string, headers = owner.headers) =>
      settle(
        http.request<{ conversation: Conversation }>({
          url: `/admin/ai/chat/conversations/${id}`,
          method: "PATCH",
          data: { title },
          headers,
        })
      )
    const remove = (id: string, headers = owner.headers) =>
      settle(
        http.delete<{ id: string; deleted: boolean }>(`/admin/ai/chat/conversations/${id}`, {
          headers,
        })
      )

    /** The fake service answering with these steps in turn; what it was sent is kept. */
    function script(steps: Step[]): ConverseRequest[] {
      const requests: ConverseRequest[] = []
      let index = 0
      jest.spyOn(fakeToolConnector, "converse").mockImplementation((request) => {
        requests.push(request)
        const step = steps[index]
        index += 1
        return Promise.resolve(
          step === undefined ? { text: "Başka bir şey yok.", usage: USAGE } : step(request)
        )
      })
      return requests
    }

    // Ayşe ordered twice and Mehmet once; Ayşe's customer record carries her name
    async function orders() {
      const shop = await stockShop(getContainer())
      const { variantId } = await stockedProduct(getContainer(), shop, "sohbet-kupa", 50)
      const order = (email: string) =>
        placeOrder(getContainer(), {
          ...shop,
          items: [{ variant_id: variantId, quantity: 1 }],
          email,
          address: ADDRESS,
        })
      await order("ayse@example.com")
      await order("ayse@example.com")
      await order("mehmet@example.com")
      const customers = getContainer().resolve<ICustomerModuleService>(Modules.CUSTOMER)
      const [ayse] = await customers.listCustomers({ email: "ayse@example.com" })
      if (ayse === undefined) {
        throw new Error("the order left no customer")
      }
      await customers.updateCustomers(ayse.id, { first_name: "Ayşe", last_name: "Yılmaz" })
    }

    const salesChart: Step[] = [
      () => call("c1", "sales_report", { period: "7d", sections: ["sales_over_time"] }),
      (request) =>
        call("c2", "show_chart", {
          data_ref: viewsOf(request).find((each) => each.name === "sales_over_time")?.data_ref,
          chart: "line",
          title: "Günlük satış",
          x: "bucket",
          series: ["sales", "orders"],
        }),
      () => ({ text: "Son 7 günün satışları aşağıdaki grafikte.", usage: USAGE }),
    ]

    managedForThisFile()

    beforeEach(async () => {
      resetAiBreakers()
      await pushPlan(http, true)
      owner = await createAdminUser(http, getContainer())
    })

    afterEach(() => {
      jest.restoreAllMocks()
    })

    it("does not exist while the shop's flag is off", async () => {
      const converse = jest.spyOn(fakeToolConnector, "converse")
      const answer = await turn(owner.headers, { message: "bu hafta satışlar nasıl" })
      const list = await get("/admin/ai/chat/conversations")
      expect(answer.status).toBe(404)
      expect(list.status).toBe(404)
      expect(converse).not.toHaveBeenCalled()
    })

    it("answers with a chart the server built, keeps both messages and goes on in the same conversation", async () => {
      await settings().setFeature(AI_ASSISTANT, true, null)
      await connectFake(http, owner.headers, key)
      await orders()
      const requests = script([
        ...salesChart,
        () => ({ text: "Evet, önceki döneme göre daha iyi.", usage: USAGE }),
      ])

      const first = await turn(owner.headers, { message: "bu hafta satışlar nasıl gidiyor" })

      expect(first.status).toBe(200)
      const { conversation, user_message: mine, message: reply } = first.data
      expect(conversation.id).toMatch(/^aichat_/)
      expect(conversation.title).toBe("bu hafta satışlar nasıl gidiyor")
      expect(mine).toMatchObject({
        role: "user",
        blocks: [{ type: "text", text: "bu hafta satışlar nasıl gidiyor" }],
      })
      expect(reply.role).toBe("assistant")
      expect(reply.blocks.map((block) => block.type)).toEqual(["text", "chart"])
      expect(reply.blocks[0]?.text).toContain("grafikte")
      const chart = reply.blocks[1]
      expect(chart).toMatchObject({ type: "chart", chart: "line", title: "Günlük satış" })
      expect(chart?.x?.key).toBe("bucket")
      expect(chart?.series?.map((each) => [each.key, each.format])).toEqual([
        ["sales", "money"],
        ["orders", "number"],
      ])
      expect(typeof chart?.currency).toBe("string")
      // The numbers are the report's own: three orders in the week
      const rows = chart?.rows ?? []
      expect(rows.length).toBeGreaterThan(0)
      expect(rows.reduce((sum, row) => sum + Number(row["orders"] ?? 0), 0)).toBeGreaterThan(0)
      expect(rows.reduce((sum, row) => sum + Number(row["sales"] ?? 0), 0)).toBeGreaterThan(0)

      // Three model calls, recorded under the assistant's task with no text
      const usages = await aiRecords(getContainer()).usages()
      expect(usages).toHaveLength(3)
      expect(usages.every((each) => each.task === "assistant")).toBe(true)
      expect(usages.every((each) => each.requested_by === owner.userId)).toBe(true)
      expect(JSON.stringify(usages)).not.toMatch(/satışlar nasıl|grafikte/)

      // The same conversation goes on: the model is given what was said, as plain text
      const second = await turn(owner.headers, {
        conversation_id: conversation.id,
        message: "geçen haftadan iyi mi",
      })
      expect(second.status).toBe(200)
      expect(second.data.conversation.id).toBe(conversation.id)
      const followUp = requests[3]
      expect(followUp?.messages.map((each) => each.role)).toEqual([
        "system",
        "user",
        "assistant",
        "user",
      ])
      expect(followUp?.messages[1]?.content).toBe("bu hafta satışlar nasıl gidiyor")
      expect(followUp?.messages[2]?.content).toContain("grafikte")
      expect(followUp?.messages[3]?.content).toBe("geçen haftadan iyi mi")

      const read = await get<{ conversation: Conversation; messages: Message[] }>(
        `/admin/ai/chat/conversations/${conversation.id}`
      )
      expect(read.status).toBe(200)
      expect(read.data.conversation.title).toBe("bu hafta satışlar nasıl gidiyor")
      expect(read.data.messages.map((each) => each.role)).toEqual([
        "user",
        "assistant",
        "user",
        "assistant",
      ])
      expect(read.data.messages[1]?.id).toBe(reply.id)
      expect(read.data.messages[1]?.blocks.map((block) => block.type)).toEqual(["text", "chart"])
      expect(read.data.messages[3]?.blocks).toEqual([
        { type: "text", text: "Evet, önceki döneme göre daha iyi." },
      ])
    })

    it("lists, renames and deletes one's own conversations; another's is none of theirs", async () => {
      await settings().setFeature(AI_ASSISTANT, true, null)
      await connectFake(http, owner.headers, key)
      script([() => ({ text: "Bugün sipariş yok.", usage: USAGE })])
      const opened = await turn(owner.headers, { message: "bugün kaç sipariş var" })
      expect(opened.status).toBe(200)
      const id = opened.data.conversation.id

      const list = await get<{ conversations: Conversation[]; count: number }>(
        "/admin/ai/chat/conversations?limit=10&offset=0"
      )
      expect(list.status).toBe(200)
      expect(list.data.count).toBe(1)
      expect(list.data.conversations.map((each) => each.id)).toEqual([id])

      const renamed = await rename(id, "Günlük siparişler")
      expect(renamed.status).toBe(200)
      expect(renamed.data.conversation).toMatchObject({ id, title: "Günlük siparişler" })
      expect((await rename(id, "")).status).toBe(400)

      // Another staff member, whatever their role: not listed, not read, not changed
      const other = await createAdminUser(http, getContainer(), "admin")
      const theirs = await get<{ conversations: Conversation[]; count: number }>(
        "/admin/ai/chat/conversations",
        other.headers
      )
      expect(theirs.data).toMatchObject({ conversations: [], count: 0 })
      expect((await get(`/admin/ai/chat/conversations/${id}`, other.headers)).status).toBe(404)
      expect((await rename(id, "Benim", other.headers)).status).toBe(404)
      expect((await remove(id, other.headers)).status).toBe(404)
      const converse = script([() => ({ text: "Olmaz.", usage: USAGE })])
      const continued = await turn(other.headers, { conversation_id: id, message: "devam et" })
      expect(continued.status).toBe(404)
      expect(converse).toHaveLength(0)

      // Untouched by all that
      const still = await get<{ conversation: Conversation; messages: Message[] }>(
        `/admin/ai/chat/conversations/${id}`
      )
      expect(still.data.conversation.title).toBe("Günlük siparişler")
      expect(still.data.messages).toHaveLength(2)

      const removed = await remove(id)
      expect(removed.status).toBe(200)
      expect(removed.data).toEqual({ id, deleted: true })
      expect((await get(`/admin/ai/chat/conversations/${id}`)).status).toBe(404)
      expect((await remove(id)).status).toBe(404)
      const after = await get<{ count: number }>("/admin/ai/chat/conversations")
      expect(after.data.count).toBe(0)
    })

    it("shows the person their customers' names and the service an alias, and records the read", async () => {
      await settings().setFeature(AI_ASSISTANT, true, null)
      await connectFake(http, owner.headers, key)
      await orders()
      const top = (request: ConverseRequest) =>
        viewsOf(request).find((each) => each.name === "top_customers")
      const requests = script([
        () => call("c1", "customers_report", { period: "7d" }),
        (request) =>
          call("c2", "show_table", {
            data_ref: top(request)?.data_ref,
            title: "En çok harcayan müşteriler",
          }),
        (request) => {
          // The alias the model was shown for the first row, written as it is
          const shown = request.messages.find(
            (each) => each.role === "tool" && each.content.includes("top_customers")
          )
          const alias = /(?:Müşteri|Customer) [0-9A-F]{4}/.exec(shown?.content ?? "")?.[0] ?? ""
          return { text: `En çok harcayan ${alias} oldu.`, usage: USAGE }
        },
      ])

      const answer = await turn(owner.headers, { message: "en çok harcayan müşteriler kim" })

      expect(answer.status).toBe(200)
      const blocks = answer.data.message.blocks
      expect(blocks.map((block) => block.type)).toEqual(["text", "table"])
      const table = blocks[1]
      expect(table?.title).toBe("En çok harcayan müşteriler")
      expect(table?.columns?.map((column) => column.key)).toEqual(["customer", "orders", "spent"])
      expect(table?.rows?.[0]).toMatchObject({ customer: "Ayşe Yılmaz", orders: 2 })
      // A guest with no name is listed by e-mail, as the customer list does
      expect(table?.rows?.[1]).toMatchObject({ customer: "mehmet@example.com", orders: 1 })
      expect(blocks[0]?.text).toBe("En çok harcayan Ayşe Yılmaz oldu.")

      // Nothing the service was sent names a customer
      expect(requests).toHaveLength(3)
      const sent = JSON.stringify(requests.map((request) => request.messages))
      expect(sent).toMatch(/Müşteri [0-9A-F]{4}/)
      expect(sent).not.toContain("Ayşe")
      expect(sent).not.toContain("Yılmaz")
      expect(sent).not.toContain("example.com")

      // What the model is given of this reply on a later turn keeps the alias too
      const later = script([() => ({ text: "İki sipariş verdi.", usage: USAGE })])
      await turn(owner.headers, {
        conversation_id: answer.data.conversation.id,
        message: "kaç sipariş verdi",
      })
      const history = JSON.stringify(later.map((request) => request.messages))
      expect(history).toMatch(/Müşteri [0-9A-F]{4}/)
      expect(history).not.toContain("Ayşe")
      expect(history).not.toContain("example.com")

      // What is kept names no customer: the alias, and whom it stands for by id
      const kept = await getContainer()
        .resolve<AiChatModuleService>(AI_CHAT_MODULE)
        .messagesOf(answer.data.conversation.id, 10)
      expect(JSON.stringify(kept)).toMatch(/Müşteri [0-9A-F]{4}/)
      expect(JSON.stringify(kept)).not.toContain("Ayşe")
      expect(JSON.stringify(kept)).not.toContain("example.com")

      // Read back, the names are the customers' as they are now: one deleted since says so
      const customers = getContainer().resolve<ICustomerModuleService>(Modules.CUSTOMER)
      const [ayse] = await customers.listCustomers({ email: "ayse@example.com" })
      await customers.softDeleteCustomers([ayse?.id ?? ""])
      const read = await get<{ messages: Message[] }>(
        `/admin/ai/chat/conversations/${answer.data.conversation.id}`
      )
      const reread = read.data.messages[1]?.blocks ?? []
      expect(reread[0]?.text).toBe("En çok harcayan Silinmiş müşteri oldu.")
      expect(reread[1]?.rows?.map((row) => row["customer"])).toEqual([
        "Silinmiş müşteri",
        "mehmet@example.com",
      ])

      const audit = await getContainer()
        .resolve<AuditLogModuleService>(AUDIT_LOG_MODULE)
        .listAuditEntries({ action: "POST /admin/ai/chat/turns", kind: "sensitive_read" })
      expect(audit).toEqual([
        expect.objectContaining({
          kind: "sensitive_read",
          resource_type: "customer",
          actor_id: owner.userId,
        }),
      ])
    })

    it("streams the turn's steps in the server's words, then the answer the plain route gives, with its follow-up questions kept", async () => {
      await settings().setFeature(AI_ASSISTANT, true, null)
      await connectFake(http, owner.headers, key)
      await orders()
      const requests = script([
        ...salesChart.slice(0, 2),
        // The words and the questions in one answer: no call more is made for them
        () => ({
          text: "Son 7 günün satışları aşağıdaki grafikte.",
          toolCalls: [
            {
              id: "c3",
              name: "suggest_followups",
              arguments: JSON.stringify({
                questions: ["Geçen haftayla karşılaştırır mısın?", "Bakın: https://example.com"],
              }),
            },
          ],
          usage: USAGE,
        }),
      ])

      const answer = await streamed(owner.headers, { message: "bu hafta satışlar nasıl gidiyor" })

      expect(answer.status).toBe(200)
      expect(answer.headers["content-type"]).toMatch(/^text\/event-stream/)
      expect(answer.headers["cache-control"]).toBe("no-store")
      const events = eventsOf(answer.data)
      const steps = events.filter((each) => each.name === "step").map((each) => each.data)
      expect(steps).toEqual([
        { kind: "thinking", label: "Düşünüyor…" },
        {
          kind: "tool",
          tool: "sales_report",
          label: "Satış raporu okunuyor…",
          done: "Satış raporu okundu",
        },
        { kind: "thinking", label: "Düşünüyor…" },
        {
          kind: "tool",
          tool: "show_chart",
          label: "Grafik hazırlanıyor…",
          done: "Grafik hazırlandı",
        },
        { kind: "thinking", label: "Düşünüyor…" },
        { kind: "tool", tool: "suggest_followups", label: "Sonraki sorular hazırlanıyor…" },
      ])
      // Neither the person's words nor the model's are in a step
      expect(JSON.stringify(steps)).not.toMatch(/satışlar nasıl|grafikte|karşılaştır/)
      expect(events.map((each) => each.name).slice(-1)).toEqual(["done"])
      const done = events[events.length - 1]?.data as unknown as Turn
      expect(done.message.blocks.map((block) => block.type)).toEqual(["text", "chart"])
      expect(done.message.blocks[0]?.text).toContain("grafikte")
      // The question with an address was dropped without a word
      expect(done.message.suggestions).toEqual(["Geçen haftayla karşılaştırır mısın?"])
      expect(requests).toHaveLength(3)
      expect(await aiRecords(getContainer()).usages()).toHaveLength(3)

      // Kept with the reply: read back, the questions are there
      const read = await get<{ messages: Message[] }>(
        `/admin/ai/chat/conversations/${done.conversation.id}`
      )
      expect(read.data.messages[1]?.suggestions).toEqual(["Geçen haftayla karşılaştırır mısın?"])
      expect(read.data.messages[0]).not.toHaveProperty("suggestions")
    })

    it("streams a refusal as an error event; the guards answer as they do for the plain route", async () => {
      // The flag off: no such route, no stream
      await settings().setFeature(AI_ASSISTANT, false, null)
      const off = await streamed(owner.headers, { message: "satışlar" })
      expect(off.status).toBe(404)

      await settings().setFeature(AI_ASSISTANT, true, null)
      await connectFake(http, owner.headers, key)
      // A body the route does not take, refused before any stream
      expect((await streamed(owner.headers, { message: "" })).status).toBe(400)
      expect((await streamed(owner.headers, { message: "x", history: [] })).status).toBe(400)

      // Another's conversation: the turn's own refusal, sent as the stream's error event
      script([() => ({ text: "Bugün sipariş yok.", usage: USAGE })])
      const opened = await turn(owner.headers, { message: "bugün kaç sipariş var" })
      const other = await createAdminUser(http, getContainer(), "admin")
      const converse = script([() => ({ text: "Olmaz.", usage: USAGE })])
      const refused = await streamed(other.headers, {
        conversation_id: opened.data.conversation.id,
        message: "devam et",
      })
      expect(refused.status).toBe(200)
      const events = eventsOf(refused.data)
      expect(events.map((each) => each.name)).toEqual(["error"])
      expect(events[0]?.data).toMatchObject({
        http_status: 404,
        message: "ai.assistant_conversation_gone",
      })
      expect(converse).toHaveLength(0)
    })

    it("runs a turn sent twice once: a repeat is a 409, pointed at its conversation once answered", async () => {
      await settings().setFeature(AI_ASSISTANT, true, null)
      await connectFake(http, owner.headers, key)
      // The service holds its answer until the repeat has been heard
      let answer: () => void = () => undefined
      const held = new Promise<void>((resolve) => {
        answer = resolve
      })
      const converse = jest.spyOn(fakeToolConnector, "converse").mockImplementation(async () => {
        await held
        return { text: "Bugün iki sipariş var.", usage: USAGE }
      })
      const body = { message: "bugün kaç sipariş var", turn_id: randomUUID() }

      const first = turn(owner.headers, body)
      for (let wait = 0; converse.mock.calls.length === 0 && wait < 100; wait++) {
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
      expect(converse).toHaveBeenCalledTimes(1)
      // While it runs: refused, nothing asked of the service, no conversation named
      const during = await turn(owner.headers, body)
      expect(during.status).toBe(409)
      expect(during.data).toMatchObject({ message: "ai.chat_turn_in_progress" })
      expect(during.data).not.toHaveProperty("conversation_id")
      answer()
      const answered = await first
      expect(answered.status).toBe(200)

      // Once answered: the plain route and the stream point at the conversation, run nothing
      const after = await turn(owner.headers, body)
      expect(after.status).toBe(409)
      expect(after.data).toMatchObject({
        message: "ai.chat_turn_in_progress",
        conversation_id: answered.data.conversation.id,
      })
      const streamedAfter = await streamed(owner.headers, body)
      expect(streamedAfter.status).toBe(409)
      expect(JSON.parse(streamedAfter.data) as unknown).toMatchObject({
        conversation_id: answered.data.conversation.id,
      })
      expect(converse).toHaveBeenCalledTimes(1)
      expect(await aiRecords(getContainer()).usages()).toHaveLength(1)
      const read = await get<{ messages: Message[] }>(
        `/admin/ai/chat/conversations/${answered.data.conversation.id}`
      )
      expect(read.data.messages).toHaveLength(2)

      // Another person's turn with the same id is theirs; an id that is no UUID is refused
      const other = await createAdminUser(http, getContainer(), "admin")
      expect((await turn(other.headers, body)).status).toBe(200)
      expect((await turn(owner.headers, { message: "x", turn_id: "abc" })).status).toBe(400)
    })
  },
})
