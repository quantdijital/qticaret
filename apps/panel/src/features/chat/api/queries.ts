import {
  infiniteQueryOptions,
  queryOptions,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query"
import type { InfiniteData, QueryClient } from "@tanstack/react-query"
import { deleteConversation, getConversation, listConversations, renameConversation } from "./chat"
import type {
  ActionBlock,
  ChatMessage,
  ChatTurnAnswer,
  Conversation,
  ConversationDetail,
  ConversationPage,
} from "./types"

const LIST_KEY = ["ai-chat", "conversations"] as const
const detailKey = (id: string) => ["ai-chat", "conversation", id] as const

type ListData = InfiniteData<ConversationPage, number>

/** The asker's conversations, a page at a time, the latest first. */
export const conversationsQuery = () =>
  infiniteQueryOptions({
    queryKey: LIST_KEY,
    queryFn: ({ pageParam }) => listConversations(pageParam),
    initialPageParam: 0,
    getNextPageParam: (last: ConversationPage, pages: ConversationPage[]) => {
      const loaded = pages.reduce((sum, page) => sum + page.conversations.length, 0)
      return last.conversations.length > 0 && loaded < last.count ? loaded : undefined
    },
  })

/** How often an open conversation with a planned card is read again (browser walk 2026-12-04). */
export const PLANNED_REFRESH_MS = 60_000

/**
 * A card whose state the server moves on its own: a plan waiting for its
 * time, a return still ahead, a run under way. The job may run it, a
 * manager may cancel it, "Planlananlar" may run it now.
 */
export const hasLiveCard = (detail: ConversationDetail | undefined): boolean =>
  (detail?.messages ?? []).some((message) =>
    message.blocks.some(
      (block) =>
        block.type === "action" &&
        (block.status === "scheduled" ||
          block.status === "confirmed" ||
          block.status === "undoing" ||
          block.can_cancel_revert === true)
    )
  )

/**
 * A conversation with its messages. Read again every minute while it holds
 * a live card, so the card follows what happened without a reload; never
 * while the window is in the background (the query's default).
 */
export const conversationQuery = (id: string) =>
  queryOptions({
    queryKey: detailKey(id),
    queryFn: () => getConversation(id),
    // A turn writes the answer here itself: no refetch on every visit
    staleTime: 30_000,
    retry: false,
    refetchInterval: (query) => (hasLiveCard(query.state.data) ? PLANNED_REFRESH_MS : false),
    refetchIntervalInBackground: false,
  })

/** Every loaded conversation once, the latest first. */
export function loadedConversations(
  data: { pages: ConversationPage[] } | undefined
): Conversation[] {
  const seen = new Set<string>()
  return (data?.pages ?? [])
    .flatMap((page) => page.conversations)
    .filter((each) => (seen.has(each.id) ? false : Boolean(seen.add(each.id))))
}

function changeList(
  client: QueryClient,
  change: (pages: ConversationPage[]) => ConversationPage[]
): void {
  client.setQueryData<ListData>(LIST_KEY, (data) =>
    data ? { ...data, pages: change(data.pages) } : data
  )
}

const without = (pages: ConversationPage[], id: string, countBy: number): ConversationPage[] =>
  pages.map((page) => ({
    conversations: page.conversations.filter((each) => each.id !== id),
    count: Math.max(0, page.count + countBy),
  }))

/** A turn answered: its messages into the conversation, the conversation to the list's top. */
export function applyTurn(client: QueryClient, answer: ChatTurnAnswer): void {
  const { conversation } = answer
  client.setQueryData<ConversationDetail>(detailKey(conversation.id), (data) => ({
    conversation,
    messages: [...(data?.messages ?? []), answer.user_message, answer.message],
  }))
  if (client.getQueryData<ListData>(LIST_KEY) === undefined) {
    void client.invalidateQueries({ queryKey: LIST_KEY })
    return
  }
  changeList(client, (pages) => {
    const known = pages.some((page) => page.conversations.some((c) => c.id === conversation.id))
    const rest = without(pages, conversation.id, known ? 0 : 1)
    const [first, ...others] = rest
    return first
      ? [{ ...first, conversations: [conversation, ...first.conversations] }, ...others]
      : [{ conversations: [conversation], count: 1 }]
  })
}

/** A conversation read back after a turn the page did not see answered: shown as it is now. */
export function landDetail(client: QueryClient, detail: ConversationDetail): void {
  client.setQueryData<ConversationDetail>(detailKey(detail.conversation.id), detail)
  void client.invalidateQueries({ queryKey: LIST_KEY })
}

/**
 * An action card moved (a click, a poll): its block in the conversation
 * takes the new state, the outcome's reply joins the end, and the
 * conversation is read again so what the server added is all there.
 */
export function applyAction(
  client: QueryClient,
  conversationId: string,
  action: ActionBlock,
  message: ChatMessage | null
): void {
  client.setQueryData<ConversationDetail>(detailKey(conversationId), (data) => {
    if (!data) {
      return data
    }
    const messages = data.messages.map((each) =>
      each.blocks.some((block) => block.type === "action" && block.action_id === action.action_id)
        ? {
            ...each,
            blocks: each.blocks.map((block) =>
              block.type === "action" && block.action_id === action.action_id ? action : block
            ),
          }
        : each
    )
    const added = message !== null && !messages.some((each) => each.id === message.id)
    return { ...data, messages: added ? [...messages, message] : messages }
  })
  if (message !== null) {
    void client.invalidateQueries({ queryKey: detailKey(conversationId) })
  }
}

export function useRenameConversation() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) => renameConversation(id, title),
    onSuccess: (conversation) => {
      changeList(client, (pages) =>
        pages.map((page) => ({
          ...page,
          conversations: page.conversations.map((each) =>
            each.id === conversation.id ? { ...each, title: conversation.title } : each
          ),
        }))
      )
      client.setQueryData<ConversationDetail>(detailKey(conversation.id), (data) =>
        data ? { ...data, conversation: { ...data.conversation, title: conversation.title } } : data
      )
    },
  })
}

export function useDeleteConversation() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => deleteConversation(id),
    // Nothing asks for its messages while it is deleted, nor after (a 404 in the console)
    onMutate: async (id) => {
      await client.cancelQueries({ queryKey: detailKey(id) })
    },
    onSuccess: (_, id) => {
      changeList(client, (pages) => without(pages, id, -1))
      client.removeQueries({ queryKey: detailKey(id) })
    },
  })
}
