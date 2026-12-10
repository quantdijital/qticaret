import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query"
import { withReauth } from "@/lib/reauth"
import { sdk } from "@/lib/sdk"

/** What a key may reach (F11.6, adr/0039 §6); every other admin route is closed to it. */
export const API_SCOPES = [
  "orders:read",
  "catalog:read",
  "stock:write",
  "webhooks:manage",
  "invoices:read",
  "invoices:write",
] as const
export type ApiScope = (typeof API_SCOPES)[number]

/** A scope's text key: i18next reads `:` as a namespace, so `orders:read` is `orders_read`. */
export const scopeKey = (scope: ApiScope) => scope.replace(":", "_")

export interface ApiKeyRow {
  id: string
  title: string
  /** `sk_abc***xyz`: the key itself is shown once, when it is made. */
  redacted: string
  created_at: string
  revoked_at: string | null
  scopes: ApiScope[]
}

const KEY = ["api-access"] as const

/** `GET /admin/api-access`: the shop's API keys, masked, with their scopes. */
export const apiAccessQuery = () =>
  queryOptions({
    queryKey: KEY,
    queryFn: () => sdk.client.fetch<{ keys: ApiKeyRow[] }>("/admin/api-access"),
  })

/**
 * A new key; its token comes back once. The mutation holding it leaves the
 * mutation cache as soon as nothing observes it (`gcTime: 0`).
 */
export function useCreateApiKey() {
  const client = useQueryClient()
  return useMutation({
    gcTime: 0,
    mutationFn: (body: { title: string; scopes: ApiScope[] }) =>
      // A new key is a strict change: the app's code where 2FA is on (adr/0040 Ek 2026-12-07)
      withReauth(
        (extra) =>
          sdk.client.fetch<{ key: ApiKeyRow; token: string }>("/admin/api-access", {
            method: "POST",
            body,
            ...extra,
          }),
        { strict: true }
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: KEY }),
  })
}

export function useRevokeApiKey() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (id: string) =>
      sdk.client.fetch<{ key: ApiKeyRow }>(`/admin/api-access/${encodeURIComponent(id)}/revoke`, {
        method: "POST",
        body: {},
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: KEY }),
  })
}

/** `DELETE /admin/api-access/:id`: a revoked key gone for good (an active one is refused). */
export function useDeleteApiKey() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (id: string) =>
      sdk.client.fetch<{ id: string; deleted: boolean }>(
        `/admin/api-access/${encodeURIComponent(id)}`,
        { method: "DELETE" }
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: KEY }),
  })
}

/** The OpenAPI document of what keys can reach, saved as a file. */
export async function downloadOpenApi(): Promise<void> {
  const document = await sdk.client.fetch<unknown>("/admin/openapi.json")
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(document, null, 2)], { type: "application/json" })
  )
  const link = Object.assign(window.document.createElement("a"), {
    href: url,
    download: "openapi.json",
  })
  link.click()
  URL.revokeObjectURL(url)
}
