import { createFileRoute, redirect } from "@tanstack/react-router"
import { movedPart } from "@/features/extensions/moved"

/**
 * Pazarlama's parts are extensions now (2026-12-12): an old tab opens its
 * entry or the category. Google's consent screen returns to its Kurulum
 * itself now; one begun before the move still comes back here with
 * `?google=`, and goes on there, where the outcome is read.
 */
export const Route = createFileRoute("/_auth/settings/marketing/")({
  validateSearch: (search: Record<string, unknown>): { part?: string; google?: string } => ({
    ...(typeof search["part"] === "string" ? { part: search["part"] } : {}),
    ...(typeof search["google"] === "string" ? { google: search["google"] } : {}),
  }),
  beforeLoad: ({ search }) => {
    if (search.google) {
      throw redirect({
        to: "/extensions/$id",
        params: { id: "google" },
        search: { part: "setup", google: search.google },
      })
    }
    throw movedPart("marketing", search.part, "marketing")
  },
})
