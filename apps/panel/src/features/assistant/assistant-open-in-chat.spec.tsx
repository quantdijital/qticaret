import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { CURRENT_USER_KEY } from "@/features/auth/api/me"
import { peekHandedQuestion } from "@/features/chat/prefill"
import { featuresQuery } from "@/features/settings/api/features"
import { messageOf } from "./api"
import { AssistantButton } from "./assistant-button"
import { AssistantProvider } from "./assistant-context"
import { AssistantPanel } from "./assistant-panel"

const CONVERSATION = `aiconv_${"b".repeat(32)}`
const QUESTION = "Son 30 günde en çok satan 10 ürün hangisi?"

const navigate = vi.hoisted(() => vi.fn(() => Promise.resolve()))
const location = vi.hoisted(() => ({ pathname: "/orders", search: {} }))

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: vi.fn() } } }))
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => navigate,
  useRouterState: ({ select }: { select: (state: unknown) => unknown }) => select({ location }),
}))

const fetchMock = vi.fn()

const reply = (extra: Record<string, unknown>) =>
  Promise.resolve({
    ok: true,
    status: 200,
    statusText: "",
    json: () =>
      Promise.resolve({
        conversation_id: CONVERSATION,
        messages: [
          { role: "user", text: QUESTION },
          { role: "assistant", text: "En çok satan Seramik Kupa. Tam liste sohbette.", ...extra },
        ],
      }),
  })

function renderAssistant() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(CURRENT_USER_KEY, { id: "user_1" })
  client.setQueryData(featuresQuery().queryKey, [
    { key: "ai.assistant", default: false, owner: "tenant", enabled: true },
  ])
  render(
    <QueryClientProvider client={client}>
      <AssistantProvider>
        <AssistantButton />
        <AssistantPanel />
      </AssistantProvider>
    </QueryClientProvider>
  )
}

async function ask() {
  const user = userEvent.setup()
  await user.click(screen.getByRole("button", { name: "Yardımcı" }))
  await user.type(screen.getByRole("textbox"), `${QUESTION}{Enter}`)
  return user
}

/** adr/0079 Ek 2026-12-03: "Sohbette aç" hands the person's own question to the chat, unsent. */
describe("Sohbette aç under a side assistant's reply", () => {
  beforeEach(() => {
    window.sessionStorage.clear()
    vi.stubGlobal("fetch", fetchMock)
    fetchMock.mockReset()
    navigate.mockClear()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("opens the chat page with the question waiting, through storage, not the address", async () => {
    fetchMock.mockReturnValue(reply({ open_in_chat: { question: QUESTION } }))
    renderAssistant()
    const user = await ask()

    const panel = screen.getByRole("complementary")
    await user.click(await within(panel).findByRole("button", { name: "Sohbette aç" }))

    expect(navigate).toHaveBeenCalledWith({ to: "/chat" })
    // Kept for the person who asked; nobody else reads it
    expect(peekHandedQuestion("user_1")).toBe(QUESTION)
    expect(peekHandedQuestion("user_2")).toBeNull()
    // Only the assistant's own turn was posted: the chat sends nothing by itself
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole("complementary")).toBeNull()
  })

  it("draws no button on a reply without it", async () => {
    fetchMock.mockReturnValue(reply({}))
    renderAssistant()
    await ask()

    const panel = screen.getByRole("complementary")
    expect(await within(panel).findByText(/Seramik Kupa/)).toBeInTheDocument()
    expect(within(panel).queryByRole("button", { name: "Sohbette aç" })).toBeNull()
  })

  it("keeps the action only on a reply, with a question of the allowed length", () => {
    const of = (message: unknown) => messageOf(message)?.open_in_chat

    expect(of({ role: "assistant", text: "x", open_in_chat: { question: " Soru? " } })).toEqual({
      question: "Soru?",
    })
    expect(of({ role: "user", text: "x", open_in_chat: { question: "Soru?" } })).toBeUndefined()
    expect(
      of({ role: "assistant", text: "x", open_in_chat: { question: "y".repeat(501) } })
    ).toBeUndefined()
    expect(of({ role: "assistant", text: "x", open_in_chat: { question: 3 } })).toBeUndefined()
    // Counted in characters, as the server caps it: 500 emoji are 1,000 code units
    expect(
      of({ role: "assistant", text: "x", open_in_chat: { question: "😀".repeat(500) } })
    ).toEqual({ question: "😀".repeat(500) })
  })
})
