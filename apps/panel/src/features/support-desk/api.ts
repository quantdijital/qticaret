import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query"
import { SUPPORT_CATEGORIES, SUPPORT_STATES } from "@qticaret/types/control-plane"
import type {
  SupportAttachment,
  SupportCategory,
  SupportMessage,
  SupportState,
  SupportSummary,
} from "@qticaret/types/control-plane"
import type { StatusTone } from "@qticaret/admin-ui/patterns/status-badge"
import { ALERTS_KEY } from "@/features/notifications/api"
import { sdk } from "@/lib/sdk"
import { apiFetch } from "@/lib/connection"

export { SUPPORT_CATEGORIES, SUPPORT_STATES }
export type { SupportAttachment, SupportCategory, SupportMessage, SupportState, SupportSummary }

/**
 * Settings › Destek (adr/0061 Ek "Destek talepleri"): the shop's requests to
 * the platform. The shop backend asks the control plane, signed; the panel
 * only ever talks to its own backend. A shop the platform does not run
 * (`unmanaged`) has no desk; a platform out of reach now (`unavailable`) is
 * tried again.
 */
export type SupportConnection = "ok" | "unmanaged" | "unavailable"

export interface SupportList {
  connection: SupportConnection
  requests: SupportSummary[]
  unread_total: number
}

export interface SupportThread {
  request: SupportSummary
  messages: SupportMessage[]
}

export interface NewSupportRequest {
  subject: string
  category: SupportCategory
  body: string
  /** Images uploaded for it (`uploadSupportImage`). */
  attachment_ids?: string[]
}

export const SUPPORT_KEY = ["support-requests"] as const
const BASE = "/admin/support-requests"

const CONNECTIONS: readonly string[] = ["ok", "unmanaged", "unavailable"]

// An answer of another shape (an older backend) reads as out of reach, never as a crash
function listOf(answer: unknown): SupportList {
  const value = answer as Partial<SupportList> | null
  const connection =
    typeof value?.connection === "string" && CONNECTIONS.includes(value.connection)
      ? value.connection
      : "unavailable"
  return {
    connection,
    requests: Array.isArray(value?.requests) ? value.requests : [],
    unread_total: typeof value?.unread_total === "number" ? value.unread_total : 0,
  }
}

export const supportListQuery = () =>
  queryOptions({
    queryKey: SUPPORT_KEY,
    queryFn: async () => listOf(await sdk.client.fetch<unknown>(BASE)),
    staleTime: 30_000,
  })

export const supportThreadQuery = (id: string) =>
  queryOptions({
    queryKey: [...SUPPORT_KEY, id],
    queryFn: () => sdk.client.fetch<SupportThread>(`${BASE}/${encodeURIComponent(id)}`),
    staleTime: 10_000,
  })

const post = (path: string, body: object = {}) =>
  sdk.client.fetch<{ request: SupportSummary }>(path, { method: "POST", body })

/** The request's own path. */
const one = (id: string) => `${BASE}/${encodeURIComponent(id)}`

/** Opens a request; the list reads again. */
export function useCreateSupportRequest() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (input: NewSupportRequest) => post(BASE, input),
    onSuccess: () => client.invalidateQueries({ queryKey: SUPPORT_KEY }),
  })
}

export type ThreadAction =
  | { kind: "reply"; body: string; attachment_ids?: string[] }
  | { kind: "close" }
  | { kind: "reopen" }

/** An answer, closing or reopening one request; the thread and the list read again. */
export function useThreadAction(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (action: ThreadAction) =>
      action.kind === "reply"
        ? post(`${one(id)}/messages`, {
            body: action.body,
            ...(action.attachment_ids?.length ? { attachment_ids: action.attachment_ids } : {}),
          })
        : post(`${one(id)}/${action.kind}`),
    onSuccess: () => client.invalidateQueries({ queryKey: SUPPORT_KEY }),
  })
}

/** The staff answers read: the list's count and the bell catch up. */
export function useMarkSupportRead(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => post(`${one(id)}/read`),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: SUPPORT_KEY, exact: true })
      await client.invalidateQueries({ queryKey: ALERTS_KEY })
    },
  })
}

export const STATE_TONE: Record<SupportState, StatusTone> = {
  waiting_staff: "warning",
  waiting_shop: "info",
  closed: "neutral",
}

/** "Talep #12". */
export const numberOf = (request: Pick<SupportSummary, "number">) => `#${String(request.number)}`

/**
 * One image for the next message, its bytes as the body (the server tells
 * its type by them): the pending attachment's id. Not through the SDK: it
 * would send the body as JSON.
 */
export async function uploadSupportImage(file: File): Promise<SupportAttachment> {
  const response = await apiFetch(`${BASE}/attachments`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": file.type || "application/octet-stream" },
    body: file,
  })
  const data = (await response.json().catch(() => ({}))) as {
    attachment?: SupportAttachment
    message?: string
  }
  if (!response.ok || !data.attachment) {
    // The shape `errorText` reads from the SDK's errors
    throw Object.assign(new Error(data.message ?? "upload failed"), {
      status: response.status,
      message: data.message,
    })
  }
  return data.attachment
}

/** Where an image of a request is read, behind the owner's session. */
export const supportImageUrl = (requestId: string, id: string) =>
  `${one(requestId)}/attachments/${encodeURIComponent(id)}`
