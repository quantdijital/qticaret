import { createFileRoute } from "@tanstack/react-router"
import { AttributesPage } from "@/features/attributes/pages/attributes-page"

export const Route = createFileRoute("/_auth/attributes/")({
  component: AttributesPage,
})
