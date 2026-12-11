import type { AppShop } from "@/lib/app/shops"
import { answerKey } from "./gated-post"

/**
 * The app's entry gate on the control plane (adr/0094 Ek 2026-12-11 §5):
 * a one-time code to the e-mail, then the shops that e-mail works for.
 * The first answer is the same whether or not the address is known.
 */

export class EntryFailure extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null
  ) {
    super(code ?? `http_${String(status)}`)
  }
}

/** The control plane's key for a wrong, used or expired code. */
export const ENTRY_CODE_INVALID = "cp.app_entry_code_invalid"

export function entryBase(configured = import.meta.env.VITE_APP_ENTRY_URL): string | null {
  const value = configured?.trim()
  if (!value) {
    return null
  }
  try {
    const url = new URL(value)
    return url.protocol === "https:" || (import.meta.env.DEV && url.protocol === "http:")
      ? url.origin
      : null
  } catch {
    return null
  }
}

async function post<T>(path: string, body: unknown, fetcher: typeof fetch): Promise<T> {
  const base = entryBase()
  if (!base) {
    throw new EntryFailure(0, "app.entry_unconfigured")
  }
  const response = await fetcher(`${base}${path}`, {
    method: "POST",
    credentials: "omit",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(body),
  })
  const answer = (await response.json().catch(() => ({}))) as T & {
    message?: unknown
    code?: unknown
  }
  if (!response.ok) {
    throw new EntryFailure(response.status, answerKey(answer))
  }
  return answer
}

/** `POST /public/app-entry/code`: a code goes to the address if it is a shop's staff. */
export async function requestEntryCode(
  email: string,
  fetcher: typeof fetch = fetch
): Promise<void> {
  await post<{ sent?: boolean }>("/public/app-entry/code", { email }, fetcher)
}

/** `POST /public/app-entry/shops`: the shops for the address, with the right code. */
export async function entryShops(
  email: string,
  code: string,
  fetcher: typeof fetch = fetch
): Promise<AppShop[]> {
  const answer = await post<{ shops?: unknown }>(
    "/public/app-entry/shops",
    { email, code },
    fetcher
  )
  return Array.isArray(answer.shops) ? (answer.shops as AppShop[]) : []
}
