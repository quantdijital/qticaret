import { createFileRoute, redirect } from "@tanstack/react-router"
import { ExtensionPage } from "@/features/extensions/pages/extension-page"
import { EXTENSIONS } from "@/features/extensions/registry"
import { extensionPageSearch } from "@/features/extensions/search"

export const Route = createFileRoute("/_auth/extensions/$id")({
  validateSearch: extensionPageSearch,
  // A mistyped or retired entry opens the list
  beforeLoad: ({ params }) => {
    if (!EXTENSIONS.some((entry) => entry.id === params.id)) {
      throw redirect({ to: "/extensions" })
    }
  },
  component: ExtensionPage,
})
