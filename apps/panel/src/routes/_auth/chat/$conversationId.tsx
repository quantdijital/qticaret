import { createFileRoute } from "@tanstack/react-router"

/** A saved chat by its id: the page itself is drawn by the route above. */
export const Route = createFileRoute("/_auth/chat/$conversationId")({})
