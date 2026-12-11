import { z } from "zod"
import { normalPanelPath } from "@/features/push/panel-path"

/**
 * The sign-in page's search (`/login?redirect=…`): where to go after
 * signing in, a page of this panel only, as the URL parser resolves it
 * (`normalPanelPath`: a single leading `/`, never `//` once dot segments
 * fold away, a backslash, an encoded slash, a space or control character,
 * a scheme, or past 2048 characters). Anything else is dropped and the
 * sign-in opens the home.
 */
export const loginSearchSchema = z.object({
  redirect: z
    .string()
    .transform((value, ctx) => {
      const path = normalPanelPath(value)
      if (path === null) {
        ctx.addIssue({ code: "custom", message: "not a panel path" })
        return z.NEVER
      }
      return path
    })
    .optional()
    .catch(undefined),
})
