import { createFileRoute, redirect } from "@tanstack/react-router"
import { z } from "zod"
import { currentUserQuery } from "@/features/auth/api/me"
import { AppLoginPage } from "@/features/auth/pages/app-login-page"
import { LoginPage } from "@/features/auth/pages/login-page"
import { isAppBuild } from "@/lib/connection"

// Where to go after signing in: only a path on this panel; anything else is dropped.
// `//host` and `/\host` are other sites to a browser
const searchSchema = z.object({
  redirect: z
    .string()
    .regex(/^\/(?![/\\])/)
    .optional()
    .catch(undefined),
})

export const Route = createFileRoute("/login")({
  validateSearch: searchSchema,
  beforeLoad: async ({ context, search }) => {
    const user = await context.queryClient.query(currentUserQuery()).catch(() => null)
    if (user) {
      throw redirect({ to: search.redirect ?? "/" })
    }
  },
  // The app picks its shop first (adr/0094 Ek 2026-12-11 §5)
  component: isAppBuild() ? AppLoginPage : LoginPage,
})
