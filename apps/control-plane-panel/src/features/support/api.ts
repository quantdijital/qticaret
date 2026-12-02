import { keepPreviousData, queryOptions, useMutation, useQueryClient } from "@tanstack/react-query"
import type {
  SupportAttachment,
  SupportCategory,
  SupportState,
} from "@qticaret/types/control-plane"
import type { StaffRole } from "@/features/auth/api"
import { ApiError, api } from "@/lib/api"

/**
 * The support desk as staff work it (adr/0061 Ek "Destek talepleri"): the
 * shops' requests, kept in the control plane, read by every role; replied
 * to, noted, assigned, closed and reopened by the owner, the operator and
 * finance (apps/control-plane `lib/staff/route-table-support.ts`). The API
 * decides again.
 */
export const canAnswerSupport = (role: StaffRole | null | undefined) =>
  role === "owner" || role === "operator" || role === "finance"

/** The list's state filter: `open` is every request not closed. */
export const SUPPORT_FILTER_STATES = ["open", "waiting_staff", "closed", "all"] as const
export type SupportFilterState = (typeof SUPPORT_FILTER_STATES)[number]

export interface SupportPerson {
  id: string
  name: string
}

export interface SupportRow {
  id: string
  number: number
  tenant: { id: string; name: string; slug: string }
  subject: string
  category: SupportCategory
  state: SupportState
  assignee: SupportPerson | null
  opened_by_name: string
  created_at: string
  last_message_at: string
  closed_at: string | null
  /** The shop wrote after staff last read it. */
  unread: boolean
  message_count: number
}

export interface SupportList {
  requests: SupportRow[]
  count: number
  offset: number
  limit: number
}

export interface SupportThreadMessage {
  id: string
  from: "shop" | "staff"
  /** A note the shop never sees. */
  internal: boolean
  author_name: string
  body: string
  created_at: string
  /** Its images (a note's too); an older control plane sends none. */
  attachments?: SupportAttachment[]
}

export interface SupportThread {
  request: SupportRow
  messages: SupportThreadMessage[]
}

export interface SupportFilters {
  state: SupportFilterState
  /** One shop's; undefined: every shop's. */
  tenant?: string | undefined
  category?: SupportCategory | undefined
  /** Zero-based. */
  page: number
}

export const SUPPORT_PAGE_SIZE = 50
// The control plane's offset bound: the last page it serves
export const SUPPORT_PAGE_MAX = 2000
/** How often the menu's count is asked again. */
export const SUPPORT_SUMMARY_POLL_MS = 60_000

export const SUPPORT_KEY = ["support"] as const
const PATH = "/admin/cp/support-requests"
const requestPath = (id: string, rest = "") => `${PATH}/${encodeURIComponent(id)}${rest}`

export const supportListQuery = ({ state, tenant, category, page }: SupportFilters) =>
  queryOptions({
    queryKey: [...SUPPORT_KEY, "list", state, tenant ?? "", category ?? "", page],
    queryFn: () =>
      api<SupportList>(PATH, {
        query: {
          state,
          tenant_id: tenant,
          category,
          limit: SUPPORT_PAGE_SIZE,
          offset: page * SUPPORT_PAGE_SIZE,
        },
      }),
    placeholderData: keepPreviousData,
  })

/** The desk in counts: unread, waiting for staff, open, and since when the oldest waits. */
export interface SupportSummary {
  unread: number
  waiting: number
  /** An older control plane sends neither of these two. */
  open?: number
  oldest_waiting_at?: string | null
}

/** The menu's count: requests the shop wrote on since staff last read them. */
export const supportSummaryQuery = () =>
  queryOptions({
    queryKey: [...SUPPORT_KEY, "summary"],
    queryFn: () => api<SupportSummary>(`${PATH}/summary`),
    refetchInterval: SUPPORT_SUMMARY_POLL_MS,
    staleTime: 30_000,
  })

export const supportAssigneesQuery = () =>
  queryOptions({
    queryKey: [...SUPPORT_KEY, "assignees"],
    queryFn: () => api<{ assignees: SupportPerson[] }>(`${PATH}/assignees`),
    staleTime: 5 * 60_000,
  })

export const supportThreadKey = (id: string) => [...SUPPORT_KEY, "thread", id] as const

export const supportThreadQuery = (id: string) =>
  queryOptions({
    queryKey: supportThreadKey(id),
    queryFn: () => api<SupportThread>(requestPath(id)),
  })

/** The shops for the filter: the first hundred by the control plane's order. */
export const supportShopsQuery = () =>
  queryOptions({
    queryKey: [...SUPPORT_KEY, "shops"],
    queryFn: () =>
      api<{ tenants: { id: string; name: string }[] }>("/admin/cp/tenants", {
        query: { limit: 100 },
      }),
    staleTime: 5 * 60_000,
  })

/** One change to a request: its thread, the lists and the count are read again. */
function useRequestChange<I>(id: string, call: (input: I) => Promise<{ request: SupportRow }>) {
  const client = useQueryClient()
  return useMutation({
    gcTime: 0,
    mutationFn: call,
    onSettled: async () => {
      await client.invalidateQueries({ queryKey: [...SUPPORT_KEY, "list"] })
      await client.invalidateQueries({ queryKey: [...SUPPORT_KEY, "summary"] })
      await client.invalidateQueries({ queryKey: supportThreadKey(id) })
    },
  })
}

const post = (path: string, body: unknown) =>
  api<{ request: SupportRow }>(path, { method: "POST", body })

export const useReply = (id: string) =>
  useRequestChange(
    id,
    (input: { body: string; internal: boolean; attachment_ids?: string[] | undefined }) =>
      post(requestPath(id, "/messages"), {
        body: input.body,
        internal: input.internal,
        ...(input.attachment_ids?.length ? { attachment_ids: input.attachment_ids } : {}),
      })
  )

/**
 * One image for the member's next reply or note on the request, its bytes
 * as the body (the control plane tells its type by them): the pending
 * attachment. Not through `api`: it would send the body as JSON.
 */
export async function uploadSupportImage(id: string, file: File): Promise<SupportAttachment> {
  const response = await fetch(requestPath(id, "/attachments"), {
    method: "POST",
    credentials: "same-origin",
    headers: {
      accept: "application/json",
      "content-type": file.type || "application/octet-stream",
    },
    body: file,
  })
  const body = (await response.json().catch(() => null)) as Record<string, unknown> | null
  if (!response.ok || !body?.["attachment"]) {
    const message = typeof body?.["message"] === "string" ? body["message"] : ""
    const type = typeof body?.["type"] === "string" ? body["type"] : null
    throw new ApiError(response.status, message, type)
  }
  return body["attachment"] as SupportAttachment
}

/** Where an image of a request is read, behind the member's session. */
export const supportImageUrl = (requestId: string, id: string) =>
  requestPath(requestId, `/attachments/${encodeURIComponent(id)}`)

export const useAssign = (id: string) =>
  useRequestChange(id, (assigneeId: string | null) =>
    post(requestPath(id, "/assign"), { assignee_id: assigneeId })
  )

export const useCloseRequest = (id: string) =>
  useRequestChange(id, (action: "close" | "reopen") => post(requestPath(id, `/${action}`), {}))

/** Marked read once opened: the lists and the menu's count only (the thread is as it was). */
export function useMarkRead(id: string) {
  const client = useQueryClient()
  return useMutation({
    gcTime: 0,
    mutationFn: () => post(requestPath(id, "/read"), {}),
    onSettled: async () => {
      await client.invalidateQueries({ queryKey: [...SUPPORT_KEY, "list"] })
      await client.invalidateQueries({ queryKey: [...SUPPORT_KEY, "summary"] })
    },
  })
}
