import { FORGOTTEN_READ, forgetReadResults } from "../forget-reads"
import type { StoredMessage } from "../conversation"
import { OPEN_IN_CHAT_MAX_CHARS, offerChatTool, openInChatOf } from "../open-in-chat"
import { assistantSystem } from "../system"

describe("openInChatOf", () => {
  const base = { offered: true, replyPassed: true, question: "Son 30 günün satışları?" }

  it("carries the person's own question when the model offered the chat", () => {
    expect(openInChatOf(base)).toEqual({ question: "Son 30 günün satışları?" })
  })

  it("offers nothing when not called, when the gate replaced the reply or with no question", () => {
    expect(openInChatOf({ ...base, offered: false })).toBeNull()
    expect(openInChatOf({ ...base, replyPassed: false })).toBeNull()
    expect(openInChatOf({ ...base, question: "   " })).toBeNull()
  })

  it("caps the question by characters, not code units", () => {
    const long = "ğ".repeat(OPEN_IN_CHAT_MAX_CHARS + 20)
    const answer = openInChatOf({ ...base, question: long })

    expect(Array.from(answer?.question ?? "")).toHaveLength(OPEN_IN_CHAT_MAX_CHARS)
  })

  it("is a closing tool whose only argument is a fixed reason", () => {
    expect(offerChatTool.final).toBe(true)
    expect(offerChatTool.input.safeParse({ reason: "chart" }).success).toBe(true)
    expect(offerChatTool.input.safeParse({ reason: "chart", question: "x" }).success).toBe(false)
    expect(offerChatTool.input.safeParse({ reason: "anything" }).success).toBe(false)
  })

  it("takes a request for a change as a reason, and the side rules send it there in a sentence", () => {
    expect(offerChatTool.input.safeParse({ reason: "action" }).success).toBe(true)
    const rules = assistantSystem("tr", "2026-12-03")

    expect(rules).toContain("call offer_chat with reason action")
    expect(rules).toContain("answer in one sentence")
    expect(rules).toContain("Never say it is done or will be done.")
  })
})

describe("forgetReadResults", () => {
  const reads = new Set(["sales_report"])
  const call = (id: string, name: string) => ({ id, name, arguments: "{}" })

  it("drops the model's words, keeps the calls answered and forgets a read tool's data", () => {
    const added: StoredMessage[] = [
      { role: "user", content: "Satışlar?" },
      { role: "assistant", content: null, toolCalls: [call("c1", "sales_report")] },
      { role: "tool", toolCallId: "c1", content: '{"untrusted":true,"data":{"total":5}}' },
      { role: "assistant", content: null, toolCalls: [call("c2", "find_screen")] },
      { role: "tool", toolCallId: "c2", content: '{"untrusted":true,"data":["reports.sales"]}' },
      { role: "assistant", content: "Toplam 5." },
    ]
    const kept = forgetReadResults(added, reads)

    expect(kept).toHaveLength(5)
    expect(kept[2]).toEqual({ role: "tool", toolCallId: "c1", content: FORGOTTEN_READ })
    expect(kept[4]).toEqual(added[4])
    expect(JSON.stringify(kept)).not.toContain('"total":5')
  })

  it("keeps an answer given beside a closing tool once: the words leave the call's message", () => {
    const added: StoredMessage[] = [
      { role: "user", content: "En çok satanlar?" },
      { role: "assistant", content: null, toolCalls: [call("c1", "sales_report")] },
      { role: "tool", toolCallId: "c1", content: '{"untrusted":true,"data":{"rows":[1]}}' },
      { role: "assistant", content: "İlk üç ürün…", toolCalls: [call("c2", "offer_chat")] },
      { role: "tool", toolCallId: "c2", content: '{"untrusted":true,"data":{"offered":true}}' },
    ]
    const kept = forgetReadResults(added, reads)

    expect(kept).toHaveLength(5)
    expect(kept[3]).toEqual({ ...added[3], content: null })
    expect(kept[2]?.content).toBe(FORGOTTEN_READ)
  })

  it("keeps no words of any message that carries a tool call, not only the last", () => {
    const added: StoredMessage[] = [
      { role: "user", content: "Satışlar?" },
      {
        role: "assistant",
        content: "Toplam 5 görünüyor.",
        toolCalls: [call("c1", "sales_report")],
      },
      { role: "tool", toolCallId: "c1", content: '{"untrusted":true,"data":{"total":5}}' },
      { role: "assistant", content: "Ekranı arıyorum.", toolCalls: [call("c2", "find_screen")] },
      { role: "tool", toolCallId: "c2", content: '{"untrusted":true,"data":["reports.sales"]}' },
      { role: "assistant", content: "Toplam 5." },
    ]
    const kept = forgetReadResults(added, reads)

    expect(kept[1]).toEqual({ ...added[1], content: null })
    expect(kept[3]).toEqual({ ...added[3], content: null })
    expect(JSON.stringify(kept)).not.toContain("Toplam 5 görünüyor")
  })
})
