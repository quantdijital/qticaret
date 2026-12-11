import { createFileRoute } from "@tanstack/react-router"
import { ExtensionsPage } from "@/features/extensions/pages/extensions-page"
import { extensionsSearchSchema } from "@/features/extensions/search"

export const Route = createFileRoute("/_auth/extensions")({
  validateSearch: extensionsSearchSchema,
  component: ExtensionsPage,
})
