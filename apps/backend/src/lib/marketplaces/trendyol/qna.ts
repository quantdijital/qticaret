import { z } from "@medusajs/framework/zod"
import { maskName } from "../questions"
import type { QuestionStatus, RemoteQuestion } from "../questions"
import type { TrendyolApi } from "./client"
import type { TrendyolCredentials } from "./credentials"
import { trendyolFailureOf } from "./errors"
import { pageOf, rowsOf } from "./rows"

/**
 * Trendyol's customer questions (developers.trendyol.com "Müşteri soruları",
 * entegrator-ozellikleri.md §7.1):
 * - `GET /qna/sellers/{id}/questions/filter` with `startDate`/`endDate` in
 *   epoch ms (at most two weeks apart), `page` from 0, `size` at most 200,
 *   `orderByField=LastModifiedDate`: a question answered on Trendyol's
 *   panel shows again;
 * - `POST /qna/sellers/{id}/questions/{questionId}/answers` with `text`
 *   (10–2000 characters). Trendyol reviews the answer before it shows; it
 *   has no edit call.
 *
 * Assumed from the document and to be confirmed on a real account (F16):
 * the status words, `rejectedAnswer.reason`, the window's two-week limit
 * and whether `userName` is already masked (we mask it again either way).
 * The asker's customer id is never read: the schema leaves it out.
 */

export const TRENDYOL_QNA_PAGE = 200
export const TRENDYOL_QNA_WINDOW_MS = 14 * 24 * 60 * 60 * 1000

const text = (max: number) => z.string().max(max).nullish()
const epochMs = z.number().int().min(0).max(4_102_444_800_000)

const questionSchema = z.object({
  id: z.union([z.number().int(), z.string().min(1).max(64)]),
  text: z.string().max(10_000),
  creationDate: epochMs,
  lastModifiedDate: epochMs.nullish(),
  status: text(40),
  productName: text(500),
  productMainId: z.union([z.string().max(255), z.number()]).nullish(),
  webUrl: text(2000),
  userName: text(200),
  showUserName: z.boolean().nullish(),
  public: z.boolean().nullish(),
  answer: z.object({ text: text(10_000), creationDate: epochMs.nullish() }).nullish(),
  rejectedAnswer: z
    .object({ text: text(10_000), reason: text(2000), creationDate: epochMs.nullish() })
    .nullish(),
})

export const trendyolQuestionSchema = questionSchema
export const trendyolQuestionsSchema = pageOf(TRENDYOL_QNA_PAGE)

const STATUS_WORDS: Readonly<Record<string, QuestionStatus>> = {
  WAITING_FOR_ANSWER: "waiting",
  WAITING_FOR_APPROVE: "pending_approval",
  ANSWERED: "answered",
  REJECTED: "rejected",
  REPORTED: "reported",
}

const filled = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim()
  return trimmed === undefined || trimmed === "" ? null : trimmed
}

export function remoteQuestionOfTrendyol(row: z.infer<typeof questionSchema>): RemoteQuestion {
  const word = (row.status ?? "").toUpperCase()
  return {
    remoteId: String(row.id),
    text: row.text.trim(),
    askedAt: new Date(row.creationDate),
    status: STATUS_WORDS[word] ?? "unknown",
    remoteStatus: word || "UNKNOWN",
    productMainId:
      row.productMainId === null || row.productMainId === undefined
        ? null
        : String(row.productMainId),
    productName: filled(row.productName),
    webUrl: row.webUrl?.startsWith("https://") ? row.webUrl : null,
    userName: row.showUserName === false ? null : maskName(row.userName),
    public: row.public ?? true,
    answerText: filled(row.answer?.text),
    answeredAt: row.answer?.creationDate ? new Date(row.answer.creationDate) : null,
    rejectReason: word === "REJECTED" ? filled(row.rejectedAnswer?.reason) : null,
    changedAt: row.lastModifiedDate ? new Date(row.lastModifiedDate) : null,
  }
}

export function trendyolQuestions(api: TrendyolApi, credentials: TrendyolCredentials) {
  const root = ["qna", "sellers", credentials.sellerId, "questions"]
  return {
    /** One page of the questions changed in the window (at most two weeks). */
    fetch: async (window: {
      since: Date
      until: Date
      page: number
    }): Promise<{ items: RemoteQuestion[]; pages: number; skipped: number }> => {
      const body = await api.request(credentials, "qna", {
        method: "GET",
        path: [...root, "filter"],
        query: {
          startDate: window.since.getTime(),
          endDate: window.until.getTime(),
          page: window.page,
          size: TRENDYOL_QNA_PAGE,
          orderByField: "LastModifiedDate",
          orderByDirection: "ASC",
        },
        schema: trendyolQuestionsSchema,
      })
      const { rows, skipped } = rowsOf(questionSchema, body.content)
      return {
        items: rows.map(remoteQuestionOfTrendyol),
        pages: body.totalPages ?? (body.content.length === TRENDYOL_QNA_PAGE ? window.page + 2 : 1),
        skipped,
      }
    },
    /**
     * One question by its id (`GET /qna/sellers/{id}/questions/{questionId}`):
     * where an answer of unknown outcome stands. Null when Trendyol has no
     * such question (404); other failures are thrown.
     */
    one: async (questionId: string): Promise<RemoteQuestion | null> => {
      try {
        const row = await api.request(credentials, "qna", {
          method: "GET",
          path: [...root, questionId],
          schema: questionSchema,
        })
        return remoteQuestionOfTrendyol(row)
      } catch (error) {
        if (trendyolFailureOf(error) === "not_found") {
          return null
        }
        throw error
      }
    },
    answer: async (questionId: string, answer: string): Promise<void> => {
      // A 2xx is the answer taken, whatever its body (empty, text or JSON; security review)
      await api.request(credentials, "qna", {
        method: "POST",
        path: [...root, questionId, "answers"],
        json: { text: answer },
        schema: z.unknown(),
        textAnswer: true,
      })
    },
  }
}
