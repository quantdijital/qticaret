import { createFileRoute, redirect } from "@tanstack/react-router"
import { ExtensionsPage } from "@/features/extensions/pages/extensions-page"
import { extensionsSearchSchema } from "@/features/extensions/search"

export const Route = createFileRoute("/_auth/extensions/")({
  validateSearch: extensionsSearchSchema,
  // The detail was a side panel once (`?item=`): an old link opens the entry's page
  beforeLoad: ({ search }) => {
    if (search.item) {
      throw redirect({ to: "/extensions/$id", params: { id: search.item } })
    }
  },
  component: ExtensionsPage,
})
