import { keepPreviousData, queryOptions, useMutation, useQueryClient } from "@tanstack/react-query"
import { withReauth } from "@/lib/reauth"
import { sdk } from "@/lib/sdk"
import type {
  CampaignTranslation,
  CampaignTranslationDraft,
  AudiencePreview,
  AudienceSource,
  BulkChannel,
  BulkMessage,
  BulkMessageInput,
  BulkMessageList,
  BulkReport,
  DraftRender,
  BulkStatus,
  RenderedPreview,
  TestSendResult,
} from "./types"
import { saveDraft } from "./save-draft"

export const BULK_PAGE_SIZE = 50

const KEY = "bulk-messages"
const BASE = "/admin/bulk-messages"
const path = (id: string, action?: string) =>
  `${BASE}/${encodeURIComponent(id)}${action ? `/${action}` : ""}`

/** The list, newest first; the status and the channel filtered by the server. */
export const bulkMessagesQuery = ({
  status,
  channel,
  page,
}: {
  status: BulkStatus | null
  channel: BulkChannel | null
  page: number
}) =>
  queryOptions({
    queryKey: [KEY, "list", { status, channel, page }],
    queryFn: () =>
      sdk.client.fetch<BulkMessageList>(BASE, {
        query: {
          ...(status ? { status } : {}),
          ...(channel ? { channel } : {}),
          limit: BULK_PAGE_SIZE,
          offset: page * BULK_PAGE_SIZE,
        },
      }),
    placeholderData: keepPreviousData,
  })

export const bulkMessageQuery = (id: string) =>
  queryOptions({
    queryKey: [KEY, "detail", id],
    queryFn: async () => (await sdk.client.fetch<{ campaign: BulkMessage }>(path(id))).campaign,
  })

/** The report; read again every half minute while it sends. */
export const bulkReportQuery = (id: string, live: boolean) =>
  queryOptions({
    queryKey: [KEY, "report", id],
    queryFn: async () =>
      (await sdk.client.fetch<{ report: BulkReport }>(path(id, "report"))).report,
    refetchInterval: live ? 30_000 : false,
  })

/**
 * The live count for the audience being edited. A small budget per staff
 * member on the server (it reads every consent): each choice is asked once
 * a minute at most, the last answer kept on screen while the next comes.
 */
export const audiencePreviewQuery = (
  id: string,
  input: { channel: BulkChannel; audience: AudienceSource[] }
) =>
  queryOptions({
    queryKey: [KEY, "preview", id, input],
    queryFn: () =>
      sdk.client.fetch<AudiencePreview>(path(id, "audience-preview"), {
        method: "POST",
        body: input,
      }),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
    enabled: input.audience.length > 0,
  })

/**
 * The stored campaign as a send would make it (adr/0050 §10), for the
 * staff member asking. `content` names what is stored, so a save that
 * changes it asks again; sixty a ten minutes per person on the server, so
 * one ask per stored content. The last one stays on screen while the next
 * comes, for the same channel only (an e-mail is no text's stand-in).
 */
export const renderedPreviewQuery = (
  id: string,
  channel: BulkChannel,
  content: string,
  locale: "tr" | "en" = "tr"
) =>
  queryOptions({
    queryKey: [KEY, "rendered", id, channel, content, locale],
    // docs/27 M3: the e-mail in English, as an English recipient gets it
    queryFn: () =>
      sdk.client.fetch<RenderedPreview>(path(id, "preview"), {
        query: locale === "en" ? { channel, locale } : { channel },
      }),
    staleTime: 60_000,
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[3] === channel ? previous : undefined,
  })

/**
 * The block editor's live preview (docs/27 M3): what is typed, rendered by
 * the server as it would go. `content` is the typed draft as one text, so
 * the same draft is asked once; the last answer stays on screen meanwhile.
 */
export const draftRenderQuery = (id: string, content: string) =>
  queryOptions({
    queryKey: [KEY, "draft-render", id, content],
    queryFn: ({ signal }) =>
      sdk.client.fetch<DraftRender>(path(id, "render"), {
        method: "POST",
        body: JSON.parse(content) as Record<string, unknown>,
        signal,
      }),
    staleTime: 60_000,
    retry: false,
    placeholderData: keepPreviousData,
  })

/** Lists, the campaign and its report read again; never the audience counts (rate-limited). */
function useChanged() {
  const client = useQueryClient()
  return (campaign?: BulkMessage) => {
    if (campaign) {
      client.setQueryData(bulkMessageQuery(campaign.id).queryKey, campaign)
    }
    void client.invalidateQueries({ queryKey: [KEY, "list"] })
    void client.invalidateQueries({ queryKey: [KEY, "report"] })
  }
}

type Created = Pick<BulkMessageInput, "name" | "channel" | "audience">

export function useCreateBulkMessage() {
  const changed = useChanged()
  return useMutation({
    mutationFn: async (input: Created) =>
      (await sdk.client.fetch<{ campaign: BulkMessage }>(BASE, { method: "POST", body: input }))
        .campaign,
    onSuccess: changed,
  })
}

/**
 * A draft saved whole (`AdminUpdateCampaign`); the server refuses one past
 * its draft. A refusal keeps the backend's key (`refusalKey`) so the editor
 * can put it under its field.
 */
export function useUpdateBulkMessage(id: string) {
  const changed = useChanged()
  return useMutation({
    mutationFn: (input: BulkMessageInput) => saveDraft(path(id), input),
    onSuccess: changed,
  })
}

export function useDeleteBulkMessage(id: string) {
  const changed = useChanged()
  return useMutation({
    mutationFn: () => sdk.client.fetch(path(id), { method: "DELETE" }),
    onSuccess: () => {
      changed()
    },
  })
}

/** "Kopyala": a new draft with its audience and content. */
export function useCopyBulkMessage(id: string) {
  const changed = useChanged()
  return useMutation({
    mutationFn: async (name?: string) =>
      (
        await sdk.client.fetch<{ campaign: BulkMessage }>(path(id, "copy"), {
          method: "POST",
          body: name ? { name } : {},
        })
      ).campaign,
    onSuccess: changed,
  })
}

/**
 * "Yapay zekâyla çevir" (docs/27 M3): the Turkish as typed, written in the
 * language by the platform's translation task; nothing is saved.
 */
export function useTranslateBulkMessage(id: string) {
  return useMutation({
    mutationFn: (input: CampaignTranslation & { locale: "en" }) =>
      sdk.client.fetch<CampaignTranslationDraft>(path(id, "translate"), {
        method: "POST",
        body: input,
      }),
  })
}

/** "Bana gönder": to the signed-in person's own address; nothing else can be asked. */
export function useTestSend(id: string) {
  return useMutation({
    // In the language the editor shows (docs/27 M3); Turkish asks as before
    mutationFn: (locale: "tr" | "en") =>
      sdk.client.fetch<TestSendResult>(path(id, "test-send"), {
        method: "POST",
        body: locale === "tr" ? {} : { locale },
      }),
  })
}

/** "Şimdi gönder": the person proves themselves again (428 → the dialog). */
export function useSendBulkMessage(id: string) {
  const changed = useChanged()
  return useMutation({
    mutationFn: () =>
      withReauth(
        async (extra) =>
          (
            await sdk.client.fetch<{ campaign: BulkMessage }>(path(id, "send"), {
              method: "POST",
              body: {},
              ...extra,
            })
          ).campaign
      ),
    onSuccess: changed,
  })
}

/** "Zamanla": a moment with its offset; proven again like a send. */
export function useScheduleBulkMessage(id: string) {
  const changed = useChanged()
  return useMutation({
    mutationFn: (scheduledAt: string) =>
      withReauth(
        async (extra) =>
          (
            await sdk.client.fetch<{ campaign: BulkMessage }>(path(id, "schedule"), {
              method: "POST",
              body: { scheduled_at: scheduledAt },
              ...extra,
            })
          ).campaign
      ),
    onSuccess: changed,
  })
}

export type BulkAction = "pause" | "resume" | "cancel"

/** Duraklat, sürdür, iptal: the backend asks no proof for these. */
export function useBulkAction(id: string) {
  const changed = useChanged()
  return useMutation({
    mutationFn: async (action: BulkAction) =>
      (
        await sdk.client.fetch<{ campaign: BulkMessage }>(path(id, action), {
          method: "POST",
          body: {},
        })
      ).campaign,
    onSuccess: changed,
  })
}
