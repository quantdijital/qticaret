import { createFileRoute, redirect } from "@tanstack/react-router"

// An add-on group's page moved with Ürün özellikleri (the owner, 2026-12-12)
export const Route = createFileRoute("/_auth/settings/attributes/addon-templates/$id")({
  beforeLoad: ({ params }) => {
    throw redirect({ to: "/attributes/addon-templates/$id", params: { id: params.id } })
  },
})
