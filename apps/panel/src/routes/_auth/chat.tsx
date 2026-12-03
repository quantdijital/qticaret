import { createFileRoute } from "@tanstack/react-router"
import { ChatRoute } from "@/features/chat/pages/chat-route"
import { chatSearchSchema } from "@/features/chat/questions"

/** The full-page chat: the list and the thread stay mounted while the open conversation changes. */
export const Route = createFileRoute("/_auth/chat")({
  validateSearch: chatSearchSchema,
  component: ChatRoute,
})
