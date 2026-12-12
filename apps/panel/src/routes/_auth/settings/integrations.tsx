import { createFileRoute, redirect } from "@tanstack/react-router"

// Every connected service is on Eklentiler now (2026-12-12)
export const Route = createFileRoute("/_auth/settings/integrations")({
  beforeLoad: () => {
    throw redirect({ to: "/extensions" })
  },
})
