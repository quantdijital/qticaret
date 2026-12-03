import { createFileRoute } from "@tanstack/react-router"
import { ChatPage } from "@/features/chat/pages/chat-page"

/** The full-page chat: the list and the thread stay mounted while the open conversation changes. */
export const Route = createFileRoute("/_auth/chat")({
  component: ChatPage,
})
