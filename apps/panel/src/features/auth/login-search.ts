import { z } from "zod"
import { isAppPanelPath } from "@/features/push/panel-path"

/**
 * The sign-in page's search (`/login?redirect=…`): where to go after
 * signing in, a page of this panel only (`isAppPanelPath`: a single
 * leading `/`, never `//`, a backslash, a space or control character, a
 * scheme, or past 2048 characters). Anything else is dropped and the
 * sign-in opens the home.
 */
export const loginSearchSchema = z.object({
  redirect: z.string().refine(isAppPanelPath).optional().catch(undefined),
})
