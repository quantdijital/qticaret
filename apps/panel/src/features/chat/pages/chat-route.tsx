import { getRouteApi, useNavigate, useParams } from "@tanstack/react-router"
import { ChatPage } from "./chat-page"

const route = getRouteApi("/_auth/chat")

/** The chat route's page: a link's question (`?q=`) goes to it once and leaves the address. */
export function ChatRoute() {
  const { q } = route.useSearch()
  const navigate = useNavigate()
  const params: { conversationId?: string } = useParams({ strict: false })
  const openId = params.conversationId ?? null
  return (
    <ChatPage
      ask={q}
      onAsked={() => {
        void (openId === null
          ? navigate({ to: "/chat", search: {}, replace: true })
          : navigate({
              to: "/chat/$conversationId",
              params: { conversationId: openId },
              search: {},
              replace: true,
            }))
      }}
    />
  )
}
