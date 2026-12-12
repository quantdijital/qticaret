import { createFileRoute, redirect } from "@tanstack/react-router"

// Every switch Özellikler held is an extension's now (2026-12-12)
export const Route = createFileRoute("/_auth/settings/features")({
  beforeLoad: () => {
    throw redirect({ to: "/extensions" })
  },
})
