import type { QueryClient } from "@tanstack/react-query"
import { Outlet, createRootRouteWithContext } from "@tanstack/react-router"
import { Toaster } from "@qticaret/admin-ui/patterns/toaster"
import { RouteError } from "@/components/layout/route-error"
import { AppearanceSync } from "@/features/appearance/components/appearance-sync"

interface RouterContext {
  queryClient: QueryClient
}

export const Route = createRootRouteWithContext<RouterContext>()({
  component: () => (
    <>
      {/* The platform's look and the member's own light or dark, on every page (adr/0061 Ek 2026-12-10) */}
      <AppearanceSync />
      <Outlet />
      <Toaster />
    </>
  ),
  errorComponent: RouteError,
})
