import { getRouteApi, useNavigate, useParams } from "@tanstack/react-router"
import { useTranslation } from "react-i18next"
import { AssistantEnableCard } from "@/features/assistant/assistant-enable-card"
import { AI_ASSISTANT_FLAG } from "@/features/assistant/assistant-state"
import { useStaff } from "@/features/auth/api/staff"
import { useFeatureState } from "@/features/settings/api/features"
import { ChatPage } from "./chat-page"

const route = getRouteApi("/_auth/chat")

/**
 * The chat route: with the shop's AI chat on, the page; off, the owner
 * gets the card that turns it on (2026-12-03), anyone else one line.
 */
export function ChatRoute() {
  const { t } = useTranslation()
  const enabled = useFeatureState(AI_ASSISTANT_FLAG)
  const owner = useStaff()?.role === "owner"
  if (enabled === undefined) {
    return null
  }
  if (!enabled) {
    return (
      <div className="mx-auto flex w-full max-w-xl flex-col gap-4 py-10">
        {owner ? (
          <AssistantEnableCard />
        ) : (
          <p className="text-sm text-muted-foreground">{t("ai.assistant.offer.notOn")}</p>
        )}
      </div>
    )
  }
  return <ChatOn />
}

/** The chat page: a link's question (`?q=`) goes to it once and leaves the address. */
function ChatOn() {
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
