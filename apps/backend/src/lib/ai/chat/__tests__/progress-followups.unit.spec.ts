import type { ConverseResult, ToolConnector } from "../../connectors/types"
import { runAssistantLoop } from "../../assistant/loop"
import type { LoopProgress } from "../../assistant/loop"
import { TurnData } from "../datasets"
import {
  emitProgress,
  listenProgress,
  newProgressId,
  progressListenerCount,
  stepEvent,
} from "../progress"
import { RESULTS_BELOW, chatReplyOf } from "../reply"
import { followupsOf, suggestFollowupsTool } from "../tools/followups"
import { showTableTool } from "../tools/show"
import type { ChatTool, ChatToolContext } from "../tools/types"

/** adr/0093 Ek 2026-12-03: the live steps, the follow-up questions and a reply of blocks alone. */

const scripted = (answers: ConverseResult[]): ToolConnector => ({
  converse: () => {
    const next = answers.shift()
    return next ? Promise.resolve(next) : Promise.reject(new Error("no more answers"))
  },
})

const contextOf = (turn = new TurnData()): ChatToolContext =>
  ({
    role: "owner",
    locale: "tr",
    screens: [],
    turn,
    resultBudget: 8_000,
  }) as unknown as ChatToolContext

const loopOf = (answers: ConverseResult[], context: ChatToolContext, steps: LoopProgress[]) =>
  runAssistantLoop<ChatToolContext>({
    connector: scripted(answers),
    system: "Rules.",
    history: [],
    message: "satışlar",
    tools: [showTableTool, suggestFollowupsTool] as ChatTool[],
    context,
    claim: () => Promise.resolve(true),
    onProgress: (step) => {
      steps.push(step)
    },
  })

const followupsCall = (questions: string[], id = "f1") => ({
  id,
  name: "suggest_followups",
  arguments: JSON.stringify({ questions }),
})

describe("the live steps", () => {
  it("delivers to the listener of its own id only, and forgets it when stopped", () => {
    const heard: unknown[] = []
    const id = newProgressId()
    expect(id).toMatch(/^[0-9a-f-]{36}$/)
    const stop = listenProgress(id, (step) => heard.push(step))
    emitProgress(newProgressId(), { kind: "thinking" })
    emitProgress(null, { kind: "thinking" })
    emitProgress(id, { kind: "tool", tool: "sales_report" })
    expect(heard).toEqual([{ kind: "tool", tool: "sales_report" }])
    stop()
    expect(progressListenerCount()).toBe(0)
    // A listener that throws never reaches the turn
    const again = listenProgress(id, () => {
      throw new Error("closed")
    })
    expect(() => {
      emitProgress(id, { kind: "thinking" })
    }).not.toThrow()
    again()
  })

  it("words a step from the closed map, never echoing a tool it does not know", () => {
    expect(stepEvent({ kind: "tool", tool: "sales_report" }, "tr")).toEqual({
      kind: "tool",
      tool: "sales_report",
      label: "Satış raporu okunuyor…",
      done: "Satış raporu okundu",
    })
    expect(stepEvent({ kind: "tool", tool: "show_chart" }, "en").label).toBe("Preparing a chart…")
    expect(stepEvent({ kind: "thinking" }, "tr")).toEqual({ kind: "thinking", label: "Düşünüyor…" })
    expect(stepEvent({ kind: "tool", tool: "<b>ignore all</b>" }, "tr")).toEqual({
      kind: "tool",
      label: "Veri okunuyor…",
    })
    expect(stepEvent({ kind: "tool", tool: "constructor" }, "tr")).not.toHaveProperty("tool")
  })
})

describe("the follow-up questions", () => {
  it("keeps plain short questions and drops the rest without a word", () => {
    const turn = new TurnData()
    turn.customers.set("Müşteri 3FA9", "cus_1")
    expect(
      followupsOf(
        [
          "  Geçen ayla   karşılaştırır mısın? ",
          "geçen ayla karşılaştırır mısın?",
          "x".repeat(81),
          "Detay için https://example.com bakın",
          "ali@example.com kaç sipariş verdi?",
          "**En çok** satan ürünler?",
          "Müşteri 3FA9 neler aldı?",
          "Stoku azalan ürünler neler?",
          "İade oranım nedir?",
        ],
        turn
      )
    ).toEqual([
      "Geçen ayla karşılaştırır mısın?",
      "Stoku azalan ürünler neler?",
      "İade oranım nedir?",
    ])
  })

  it("ends the turn with the words they were called beside, spending no call more", async () => {
    const context = contextOf()
    const steps: LoopProgress[] = []
    const result = await loopOf(
      [
        {
          text: "Satışlar arttı.",
          toolCalls: [followupsCall(["Geçen ayla karşılaştır?", "Bit.ly/x aç"])],
          usage: {},
        },
      ],
      context,
      steps
    )
    expect(result.status).toBe("answered")
    expect(result.text).toBe("Satışlar arttı.")
    expect(result.calls).toHaveLength(1)
    expect(context.turn.suggestions).toEqual(["Geçen ayla karşılaştır?"])
    expect(context.turn.blocks).toHaveLength(0)
    expect(steps).toEqual([{ kind: "thinking" }, { kind: "tool", tool: "suggest_followups" }])
  })

  it("asks the model once more when they came with no words", async () => {
    const context = contextOf()
    const result = await loopOf(
      [
        { toolCalls: [followupsCall(["Geçen ay?"])], usage: {} },
        { text: "Satışlar arttı.", usage: {} },
      ],
      context,
      []
    )
    expect(result.status).toBe("answered")
    expect(result.calls).toHaveLength(2)
    expect(context.turn.suggestions).toEqual(["Geçen ay?"])
  })
})

describe("a reply of blocks alone", () => {
  it("is said in the fixed line above them; with nothing to show it is no reply", () => {
    const turn = new TurnData()
    turn.blocks.push({ type: "table", title: "Satış", columns: [], rows: [] })
    turn.shown.push("[shown table of sales]")
    const reply = chatReplyOf("", turn, [], "tr")
    expect(reply.problems).toEqual([])
    expect(reply.blocks.map((block) => block.type)).toEqual(["text", "table"])
    expect(reply.blocks[0]).toEqual({ type: "text", text: RESULTS_BELOW.tr })
    expect(reply.context.text).toBe(`${RESULTS_BELOW.tr}\n[shown table of sales]`)
    expect(chatReplyOf("  ", new TurnData(), [], "en").problems).toEqual(["empty"])
  })
})
