import { createFileRoute } from "@tanstack/react-router"
import { PrivacyPage } from "@/features/privacy/privacy-page"

/** The privacy notice the app stores link to (panel.<platform>/gizlilik): public, no session asked. */
export const Route = createFileRoute("/gizlilik")({
  component: () => <PrivacyPage />,
})
