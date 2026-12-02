import { keepPreviousData, queryOptions, useMutation, useQueryClient } from "@tanstack/react-query"
import { sdk } from "@/lib/sdk"
import type { MarketplaceChannel } from "./channels"
import { listingsKeyOf } from "./listings-api"

/**
 * A channel's customer questions and settlement statement (T-P9,
 * entegrator-ozellikleri.md §7.1). Money in kuruş, as the server keeps it.
 */

const rootOf = (channel: MarketplaceChannel) => `/admin/marketplaces/${channel}`
const questionsKeyOf = (channel: MarketplaceChannel) =>
  ["marketplaces", channel, "questions"] as const
const settlementsKeyOf = (channel: MarketplaceChannel) =>
  ["marketplaces", channel, "settlements"] as const

export type QuestionStatus =
  "waiting" | "pending_approval" | "answered" | "rejected" | "reported" | "unknown"

export interface MarketplaceQuestion {
  id: string
  remote_id: string
  product_main_id: string | null
  product_name: string | null
  web_url: string | null
  text: string
  user_name: string | null
  public: boolean
  status: QuestionStatus
  asked_at: string
  answer_text: string | null
  answered_at: string | null
  answer_source: "ours" | "remote" | null
  answer_state: "sending" | "sent" | "failed" | "rejected" | null
  answer_error: string | null
  reject_reason: string | null
  erased_at: string | null
}

export type QuestionsFilterKey = "open" | "answered" | "all"

export interface QuestionsFilter {
  filter: QuestionsFilterKey
  q: string
  page: number
}

export const QUESTIONS_PAGE_SIZE = 20

export interface QuestionsPage {
  questions: MarketplaceQuestion[]
  count: number
  open_count: number
  answer_min: number
  answer_max: number
}

export const questionsQuery = (channel: MarketplaceChannel, filter: QuestionsFilter) =>
  queryOptions({
    queryKey: [...questionsKeyOf(channel), filter],
    queryFn: () =>
      sdk.client.fetch<QuestionsPage>(`${rootOf(channel)}/questions`, {
        query: {
          filter: filter.filter,
          ...(filter.q.trim() ? { q: filter.q.trim() } : {}),
          limit: QUESTIONS_PAGE_SIZE,
          offset: filter.page * QUESTIONS_PAGE_SIZE,
        },
      }),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  })

export function useAnswerQuestion(channel: MarketplaceChannel) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (input: { id: string; text: string }) =>
      sdk.client.fetch<{ id: string; outcome: "sent" | "pending" }>(
        `${rootOf(channel)}/questions/${encodeURIComponent(input.id)}/answer`,
        { method: "POST", body: { text: input.text } }
      ),
    onSettled: () => client.invalidateQueries({ queryKey: questionsKeyOf(channel) }),
  })
}

export function useEraseQuestion(channel: MarketplaceChannel) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (id: string) =>
      sdk.client.fetch(`${rootOf(channel)}/questions/${encodeURIComponent(id)}`, {
        method: "DELETE",
      }),
    onSettled: () => client.invalidateQueries({ queryKey: questionsKeyOf(channel) }),
  })
}

export interface SettlementTotals {
  sales: number
  returns: number
  discounts: number
  commission: number
  net: number
}

export interface SettlementOrder extends SettlementTotals {
  order_number: string
  package_id: string | null
  payment_at: string | null
  rows: number
}

export interface SettlementPeriod {
  totals: SettlementTotals
  orders: SettlementOrder[]
  order_count: number
  truncated: boolean
  currency: string
  synced_at: string | null
  last_error: string | null
  from: string
  to: string
}

/** `from` and `to` as `YYYY-MM-DD`, both counted. */
export const settlementsQuery = (
  channel: MarketplaceChannel,
  period: { from: string; to: string }
) =>
  queryOptions({
    queryKey: [...settlementsKeyOf(channel), period],
    queryFn: () =>
      sdk.client.fetch<SettlementPeriod>(`${rootOf(channel)}/settlements`, { query: period }),
    placeholderData: keepPreviousData,
  })

export function useRefreshSettlements(channel: MarketplaceChannel) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () =>
      sdk.client.fetch<{ read: number }>(`${rootOf(channel)}/settlements/refresh`, {
        method: "POST",
        body: {},
      }),
    onSettled: async () => {
      await client.invalidateQueries({ queryKey: settlementsKeyOf(channel) })
      await client.invalidateQueries({ queryKey: listingsKeyOf(channel) })
    },
  })
}

/** Hours a question has waited (or waited until answered). */
export function waitedHours(question: MarketplaceQuestion, now: number = Date.now()): number {
  const end = question.answered_at ? Date.parse(question.answered_at) : now
  return Math.max(0, Math.floor((end - Date.parse(question.asked_at)) / 3_600_000))
}

const EMAIL = /[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[A-Za-z]{2,}/u
const URL_LIKE = /(https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(com|net|org|tr|shop|store|io)\b/iu
const PHONE = /\+?\d(?:[\s().-]?\d){9,}/u

/** The server's warning before sending, as it reads it (lib/marketplaces/questions.ts). */
export function contactWarnings(text: string): ("phone" | "email" | "url")[] {
  const found: ("phone" | "email" | "url")[] = []
  if (PHONE.test(text)) {
    found.push("phone")
  }
  if (EMAIL.test(text)) {
    found.push("email")
  }
  if (URL_LIKE.test(text.replace(EMAIL, ""))) {
    found.push("url")
  }
  return found
}
