import { createFileRoute } from "@tanstack/react-router"
import { NewRequestPage } from "@/features/support-desk/new-request-page"

/** "Yeni talep": a page of its own; sent, the request's own page opens. */
export const Route = createFileRoute("/_auth/settings/support/new")({
  component: NewRequestPage,
})
