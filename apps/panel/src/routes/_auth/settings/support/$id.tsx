import { createFileRoute, redirect } from "@tanstack/react-router"
import { SupportRequestPage } from "@/features/support-desk/request-page"
import { SUPPORT_ID } from "@/features/support-desk/search"

/** One support request as a conversation of its own (an id only; anything else opens the list). */
export const Route = createFileRoute("/_auth/settings/support/$id")({
  beforeLoad: ({ params }) => {
    if (!SUPPORT_ID.test(params.id)) {
      throw redirect({ to: "/settings/support" })
    }
  },
  component: SupportRequestPage,
})
