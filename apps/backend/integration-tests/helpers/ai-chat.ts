import { fakeToolConnector } from "../../src/lib/ai/connectors/fake-tools"
import type { ConverseRequest, ConverseResult } from "../../src/lib/ai/connectors/types"
import type { HttpClient } from "./http"
import { settle } from "./http"

/** The chat's action card as the panel reads it (adr/0093 Ek 2026-12-04). */
export interface ActionCard {
  type: "action"
  action_id: string
  kind: string
  status: string
  summary: string
  fields: { label: string; value: string }[]
  table: { rows: Record<string, string | number | null>[]; total_rows: number } | null
  warnings: { code: string; text: string; count?: number }[]
  result: {
    changed: number
    failed: number
    text?: string
    lines?: { record: string; field: string; text: string }[]
    lines_total?: number
  } | null
  body?: string | null
  second_confirm?: { text: string } | null
  external_link?: { host: string } | null
  error: { code: string; message: string } | null
  target: { type: string; id: string } | null
  undo_until: string | null
}

export interface ChatMessage {
  id: string
  role: "user" | "assistant"
  blocks: ({ type: string; text?: string } | ActionCard)[]
}

export interface ChatTurn {
  conversation: { id: string }
  message: ChatMessage
}

export interface ChatClick {
  action: ActionCard
  message: ChatMessage | null
}

type Step = (request: ConverseRequest) => ConverseResult

export const CHAT_USAGE = { inputTokens: 10, outputTokens: 5 }

/** The model's call of one tool. */
export const toolCall = (
  id: string,
  name: string,
  args: Record<string, unknown>
): ConverseResult => ({
  toolCalls: [{ id, name, arguments: JSON.stringify(args) }],
  usage: CHAT_USAGE,
})

export const cardIn = (message: ChatMessage): ActionCard | undefined =>
  message.blocks.find((block): block is ActionCard => block.type === "action")

/**
 * The fake model's answers, in turn order; "Tamam." once they run out.
 * Returns the requests it was sent (what the model saw).
 */
export function scriptModel(steps: Step[]): ConverseRequest[] {
  const requests: ConverseRequest[] = []
  let index = 0
  jest.spyOn(fakeToolConnector, "converse").mockImplementation((request) => {
    requests.push(request)
    const step = steps[index]
    index += 1
    return Promise.resolve(
      step === undefined ? { text: "Tamam.", usage: CHAT_USAGE } : step(request)
    )
  })
  return requests
}

/** The chat's routes for one person. */
export function chatClient(http: HttpClient) {
  const turn = (headers: Record<string, string>, message: string) =>
    settle(http.post<ChatTurn>("/admin/ai/chat/turns", { message }, { headers }))
  // `body`: `{ confirm_twice: true }` for a card that asks a second time
  const click = (
    id: string,
    op: "confirm" | "cancel" | "undo" | "run-now",
    headers: Record<string, string>,
    body: Record<string, unknown> = {}
  ) => settle(http.post<ChatClick>(`/admin/ai/chat/actions/${id}/${op}`, body, { headers }))
  const read = (id: string, headers: Record<string, string>) =>
    settle(http.get<{ action: ActionCard }>(`/admin/ai/chat/actions/${id}`, { headers }))

  /** One turn whose model proposes `params` of `kind`; the card it got, or the model's requests. */
  async function propose(
    headers: Record<string, string>,
    kind: string,
    params: Record<string, unknown>,
    extra: Record<string, unknown> = {}
  ): Promise<{ card: ActionCard | undefined; requests: ConverseRequest[] }> {
    const requests = scriptModel([
      () => toolCall("c1", "propose_action", { kind, params, ...extra }),
      () => ({ text: "Onaylarsanız uygulanacak.", usage: CHAT_USAGE }),
    ])
    const answer = await turn(headers, `${kind} hazırla`)
    expect(answer.status).toBe(200)
    return { card: cardIn(answer.data.message), requests }
  }

  /** As `propose`, failing when no card was made. */
  async function proposed(
    headers: Record<string, string>,
    kind: string,
    params: Record<string, unknown>,
    extra: Record<string, unknown> = {}
  ): Promise<ActionCard> {
    const { card, requests } = await propose(headers, kind, params, extra)
    if (card === undefined) {
      throw new Error(`no ${kind} card: ${JSON.stringify(requests[1]?.messages).slice(-400)}`)
    }
    expect(card.status).toBe("proposed")
    return card
  }

  return { turn, click, read, propose, proposed }
}
