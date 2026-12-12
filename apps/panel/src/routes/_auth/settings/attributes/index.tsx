import { createFileRoute, redirect } from "@tanstack/react-router"

// Ürün özellikleri is a menu item under Katalog now (the owner, 2026-12-12)
export const Route = createFileRoute("/_auth/settings/attributes/")({
  beforeLoad: () => {
    throw redirect({ to: "/attributes" })
  },
})
