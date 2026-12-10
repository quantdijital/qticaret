import { createFileRoute } from "@tanstack/react-router"
import { AppearancePage } from "@/features/appearance/pages/appearance-page"

/** The panel's look: every member sees it, the owner changes it (adr/0061 Ek 2026-12-10). */
export const Route = createFileRoute("/_app/appearance")({
  component: AppearancePage,
})
