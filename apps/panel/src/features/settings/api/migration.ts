import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query"
import { z } from "zod"
import type { AsyncJob } from "@/features/settings/api/activity"
import { wooRunBody } from "@/features/settings/api/migration-woocommerce"
import { wordpressUploadPath, wxrContentType } from "@/features/settings/api/migration-wordpress"
import type { RefreshKind, RunKindName } from "@/features/settings/api/migration-overview"
import { withReauth } from "@/lib/reauth"
import { sdk } from "@/lib/sdk"
import { apiFetch } from "@/lib/connection"

/** Moving the shop in from its old platform (F14, adr/0042): what the panel reads and starts. */

export type MigrationSourceKind =
  "shopify" | "wordpress" | "woocommerce" | "feed" | "customers" | "bundle"
export type MigrationMode = "check" | "apply"
/** A migration job; its input as the server shows it (the source, no file key). */
export type MigrationJob = AsyncJob & {
  error_message: string | null
  input?: Record<string, unknown> | null
}

/** The owner's parcel for a product without measurements: grams and cm. */
export interface Parcel {
  weight: number
  length: number
  width: number
  height: number
}

export type KindCounts = Record<
  "read" | "created" | "found" | "updated" | "skipped" | "failed",
  number
> & {
  /** Products: those whose description moved (would move) as a formatted document (ADR-0055). */
  documents?: number
  /** Attributes: values the descriptions stated, written to fields; rows left for the panel (adr/0013 Ek 2026-11-05). */
  facts?: number
  facts_left?: number
}

const documentCount = z.number().int().min(0)

/** Products whose description moved (would move) as a formatted document, when the run counted them. */
export const documentsOf = (counts: Partial<Record<string, KindCounts>>): number | null =>
  documentCount.safeParse(counts["product"]?.documents).data ?? null

/** The facts the new products' descriptions stated, when the run counted them. */
export function factsOf(
  counts: Partial<Record<string, KindCounts>>
): { written: number; left: number } | null {
  const written = documentCount.safeParse(counts["attribute"]?.facts).data
  return written === undefined
    ? null
    : { written, left: documentCount.safeParse(counts["attribute"]?.facts_left).data ?? 0 }
}

export interface MigrationRun {
  id: string
  source: string
  mode: MigrationMode
  status: "running" | "done" | "failed"
  /**
   * Why a failed run stopped: `interrupted` (its worker stopped half-way:
   * it can start again), `restarted` (started again already), or the job's code.
   */
  error_code: string | null
  job_id: string | null
  counts: Partial<Record<string, KindCounts>>
  created_at: string
  finished_at: string | null
}

export const MIGRATION_KEY = ["migration"] as const

export const migrationRunsQuery = () =>
  queryOptions({
    queryKey: [...MIGRATION_KEY, "runs"],
    queryFn: async () =>
      (await sdk.client.fetch<{ runs: MigrationRun[] }>("/admin/migrations")).runs,
    staleTime: 5_000,
  })

const isRunning = (job: MigrationJob | undefined) =>
  job?.status === "queued" || job?.status === "running"

/** A migration's job, looked at again every second while it runs. */
export const migrationJobQuery = (id: string | null) =>
  queryOptions({
    queryKey: [...MIGRATION_KEY, "job", id],
    queryFn: async () =>
      (await sdk.client.fetch<{ async_job: MigrationJob }>(`/admin/async-jobs/${id ?? ""}`))
        .async_job,
    enabled: id !== null,
    refetchInterval: (query) => (isRunning(query.state.data) ? 1000 : false),
  })

/**
 * A file sent as it is (not through the SDK, which would send JSON), typed
 * as the browser names it unless the source says; an error carries the status.
 */
async function sendFile(
  path: string,
  file: File,
  headers: Record<string, string> = {},
  type = file.type || "application/octet-stream"
): Promise<MigrationJob> {
  const response = await apiFetch(path, {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": type, ...headers },
    body: file,
  })
  const data = (await response.json().catch(() => ({}))) as {
    async_job?: MigrationJob
    message?: string
  }
  if (!response.ok || !data.async_job) {
    throw Object.assign(new Error(data.message ?? "upload failed"), {
      status: response.status,
      message: data.message,
    })
  }
  return data.async_job
}

const parcelQuery = (parcel: Parcel | null) =>
  parcel
    ? `&${new URLSearchParams(
        Object.entries(parcel).map(([key, value]) => [key, String(value)])
      ).toString()}`
    : ""

const kindsQuery = (kinds: readonly RunKindName[] | undefined) =>
  kinds?.length ? `&kinds=${encodeURIComponent(kinds.join(","))}` : ""

export interface StartMigration {
  kind: MigrationSourceKind
  mode: MigrationMode
  parcel: Parcel | null
  file?: File | null
  url?: string
  /** A WordPress export's product category address base; empty, the server reads it. */
  categoryBase?: string
  /** Only this completion of what runs moved before (refresh.ts on the server). */
  refresh?: RefreshKind | null
  /** What to move (none: everything); the server adds what each kind needs. */
  kinds?: readonly RunKindName[]
  /** WooCommerce: orders placed before this day (YYYY-MM-DD) are not read. */
  since?: string
}

/** Starts a check or a run from the chosen source; applying asks the owner to prove it again. */
export function useStartMigration() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (input: StartMigration) =>
      withReauth(async (extra) => {
        if (input.kind === "wordpress") {
          const file = input.file ?? new File([], "bos.xml")
          return sendFile(
            wordpressUploadPath(
              input.mode,
              input.parcel,
              input.categoryBase ?? "",
              input.refresh ?? null,
              input.kinds ?? []
            ),
            file,
            extra.headers,
            wxrContentType(file)
          )
        }
        if (input.kind === "bundle" || input.kind === "customers") {
          const path = input.kind === "bundle" ? "/admin/migrations" : "/admin/migrations/customers"
          return sendFile(
            `${path}?mode=${input.mode}${input.kind === "bundle" ? parcelQuery(input.parcel) + kindsQuery(input.kinds) : ""}`,
            input.file ?? new File([], "bos"),
            extra.headers
          )
        }
        if (input.kind === "woocommerce") {
          return (
            await sdk.client.fetch<{ async_job: MigrationJob }>("/admin/migrations/woocommerce", {
              method: "POST",
              body: wooRunBody(input.mode, input.kinds, input.since),
              ...extra,
            })
          ).async_job
        }
        const body = {
          mode: input.mode,
          defaults: input.parcel,
          ...(input.kind === "feed" ? { url: input.url ?? "" } : {}),
          ...(input.kinds?.length ? { kinds: input.kinds } : {}),
          ...(input.refresh ? { refresh: input.refresh } : {}),
        }
        return (
          await sdk.client.fetch<{ async_job: MigrationJob }>(`/admin/migrations/${input.kind}`, {
            method: "POST",
            body,
            ...extra,
          })
        ).async_job
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: MIGRATION_KEY }),
  })
}

/**
 * Starts a run that stopped half-way again, from the file it stored (the
 * server answers `migration.source_file_gone` when it is no longer kept);
 * an apply asks the owner to prove it again.
 */
export function useRestartMigration() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (runId: string) =>
      withReauth(
        async (extra) =>
          (
            await sdk.client.fetch<{ async_job: MigrationJob }>(
              `/admin/migrations/${encodeURIComponent(runId)}/restart`,
              { method: "POST", body: {}, ...extra }
            )
          ).async_job
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: MIGRATION_KEY }),
  })
}

export interface ShopifySettings {
  shop_domain: string
  client_id: string
}

export interface Cutover {
  id: string
  cutover_at: string
  watch_until: string
}

export const cutoverQuery = () =>
  queryOptions({
    queryKey: [...MIGRATION_KEY, "cutover"],
    queryFn: async () =>
      (await sdk.client.fetch<{ cutover: Cutover | null }>("/admin/migrations/cutover")).cutover,
  })

export function useMarkCutover() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () =>
      sdk.client.fetch<{ cutover: Cutover }>("/admin/migrations/cutover", {
        method: "POST",
        body: {},
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: MIGRATION_KEY }),
  })
}

export interface InviteStatus {
  queued: number
  invited: number
  waiting: number
  today: number
  /** Moved customers with no account here: the sign-up invitation. */
  no_account?: number
  /** Moved customers whose address has an account here: the sign-in invitation. */
  has_account?: number
}

export const inviteStatusQuery = () =>
  queryOptions({
    queryKey: [...MIGRATION_KEY, "invites"],
    queryFn: async () =>
      (await sdk.client.fetch<{ invites: InviteStatus }>("/admin/migrations/invites")).invites,
  })

/** Every moved customer asked, a share a day; the owner proves it again (it mails customers). */
export function useStartInvites() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () =>
      withReauth(
        async (extra) =>
          (
            await sdk.client.fetch<{ async_job: MigrationJob }>("/admin/migrations/invites", {
              method: "POST",
              body: {},
              ...extra,
            })
          ).async_job
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: MIGRATION_KEY }),
  })
}
