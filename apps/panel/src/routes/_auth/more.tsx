import { createFileRoute } from "@tanstack/react-router"
import { MorePage } from "@/features/more/more-page"

/** "Daha fazla", the phone's fifth tab (spec §3); on a wide screen the sidebar holds the same. */
export const Route = createFileRoute("/_auth/more")({
  component: MorePage,
})
