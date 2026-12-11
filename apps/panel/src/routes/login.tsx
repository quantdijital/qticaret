import { createFileRoute, redirect } from "@tanstack/react-router"
import { currentUserQuery } from "@/features/auth/api/me"
import { loginSearchSchema } from "@/features/auth/login-search"
import { AppLoginPage } from "@/features/auth/pages/app-login-page"
import { LoginPage } from "@/features/auth/pages/login-page"
import { isAppBuild } from "@/lib/connection"

export const Route = createFileRoute("/login")({
  // Where to go after signing in: only a path on this panel; anything else is dropped
  validateSearch: loginSearchSchema,
  beforeLoad: async ({ context, search }) => {
    const user = await context.queryClient.query(currentUserQuery()).catch(() => null)
    if (user) {
      throw redirect({ to: search.redirect ?? "/" })
    }
  },
  // The app picks its shop first (adr/0094 Ek 2026-12-11 §5)
  component: isAppBuild() ? AppLoginPage : LoginPage,
})
