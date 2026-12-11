import { z } from "@medusajs/framework/zod"

/** `POST /auth/app-session`: what the app calls the device, nothing else. */
export const AuthPostAppSession = z.strictObject({
  device_label: z.string().max(200).optional(),
})
export type AuthPostAppSessionType = z.infer<typeof AuthPostAppSession>

/** `POST /auth/app-refresh`: the refresh token, in the body (never in the URL). */
export const AuthPostAppRefresh = z.strictObject({
  refresh_token: z.string().min(1).max(200),
})
export type AuthPostAppRefreshType = z.infer<typeof AuthPostAppRefresh>
