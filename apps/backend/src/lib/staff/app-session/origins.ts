import { z } from "@medusajs/framework/zod"

/**
 * The staff app's own origins (adr/0094 Ek 2026-12-11 §3): Capacitor's
 * WebView on iOS (`capacitor://localhost`) and Android (`https://localhost`).
 * Only these: the variable that names them cannot open the shop's admin and
 * auth CORS to anyone else.
 */
export const STAFF_APP_ORIGIN_VALUES = ["capacitor://localhost", "https://localhost"] as const

const KNOWN = new Set<string>(STAFF_APP_ORIGIN_VALUES)

/** `STAFF_APP_ORIGINS`: a comma-separated list of the origins above; unset, no app. */
export const staffAppOrigins = z
  .string()
  .refine(
    (value) =>
      value
        .split(",")
        .map((origin) => origin.trim())
        .every((origin) => KNOWN.has(origin)),
    `must list only ${STAFF_APP_ORIGIN_VALUES.join(", ")}`
  )
  .optional()

/** The app origins a valid `STAFF_APP_ORIGINS` names, without repeats. */
export function appOriginsOf(value: string | undefined): string[] {
  return [
    ...new Set(
      (value ?? "")
        .split(",")
        .map((origin) => origin.trim())
        .filter((origin) => KNOWN.has(origin))
    ),
  ]
}

/** A CORS list (`ADMIN_CORS`, `AUTH_CORS`) with the app's origins after it, for medusa-config. */
export function withAppOrigins(list: string, appOrigins: string | undefined): string {
  const extra = appOriginsOf(appOrigins).filter(
    (origin) => !list.split(",").some((entry) => entry.trim() === origin)
  )
  return [list, ...extra].join(",")
}

/** Whether an Origin header is one of the app's (cookie requests from it are refused). */
export function isAppOrigin(origin: string | undefined): boolean {
  return origin !== undefined && KNOWN.has(origin.trim())
}
