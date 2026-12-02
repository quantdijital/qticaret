/**
 * The fake Trendyol's customer questions and settlement statement (T-P9,
 * entegrator-ozellikleri.md §7.1):
 * - `GET /qna/sellers/{id}/questions/filter` pages the questions changed in
 *   `startDate`–`endDate` (by `lastModifiedDate`);
 * - `POST /qna/sellers/{id}/questions/{qid}/answers` takes `text` (10–2000
 *   characters, else 400) and moves the question to WAITING_FOR_APPROVE;
 * - `GET /finance/che/sellers/{id}/settlements` pages the rows of one
 *   `transactionType` in the window.
 * Knobs: a question's answer refused, the statement failing.
 */

export interface FakeTrendyolQuestion {
  id: number
  text: string
  creationDate: number
  lastModifiedDate: number
  status: string
  productName?: string
  productMainId?: string
  webUrl?: string
  userName?: string
  showUserName?: boolean
  public?: boolean
  answer?: { text: string; creationDate: number } | null
  rejectedAnswer?: { text: string; reason: string; creationDate: number } | null
  /** Never read by the backend: the schema leaves it out. */
  customerId?: number
}

export interface FakeTrendyolSettlement {
  id: string
  transactionType: string
  transactionDate: number
  barcode?: string
  orderNumber?: string
  shipmentPackageId?: number
  debt?: number
  credit?: number
  commissionRate?: number
  commissionAmount?: number
  sellerRevenue?: number
  paymentOrderId?: number
  paymentDate?: number
  currency?: string
}

export interface FakeTrendyolFinance {
  questions: FakeTrendyolQuestion[]
  /** Answers taken, in order. */
  answers: { questionId: string; text: string }[]
  /** A question id's refusal: the answer call answers 400 with this text. */
  refuseAnswer: Map<string, string>
  settlements: FakeTrendyolSettlement[]
  /** The statement answers 503 while set. */
  failSettlements: boolean
  /** Statement calls made, by type. */
  settlementCalls: string[]
}

export function fakeTrendyolFinance(): FakeTrendyolFinance {
  return {
    questions: [],
    answers: [],
    refuseAnswer: new Map(),
    settlements: [],
    failSettlements: false,
    settlementCalls: [],
  }
}

const numberOf = (url: URL, key: string, fallback: number) => {
  const value = Number(url.searchParams.get(key))
  return Number.isFinite(value) && url.searchParams.has(key) ? value : fallback
}

const paged = <T>(rows: T[], url: URL) => {
  const page = numberOf(url, "page", 0)
  const size = numberOf(url, "size", 50)
  return {
    content: rows.slice(page * size, (page + 1) * size),
    page,
    size,
    totalElements: rows.length,
    totalPages: Math.max(1, Math.ceil(rows.length / size)),
  }
}

const refusal = (key: string, message: string) => ({ errors: [{ key, message }] })

/** The questions and statement answer for a path, or undefined when the path is not theirs. */
export function financeAnswer(
  finance: FakeTrendyolFinance,
  method: string,
  url: URL,
  body: unknown,
  sellerId: string
): { status: number; body: unknown } | undefined {
  const path = url.pathname
  const qna = `/integration/qna/sellers/${sellerId}/questions`
  if (method === "GET" && path === `${qna}/filter`) {
    const start = numberOf(url, "startDate", 0)
    const end = numberOf(url, "endDate", Number.MAX_SAFE_INTEGER)
    if (end - start > 14 * 24 * 60 * 60 * 1000 + 1000) {
      return { status: 400, body: refusal("date.range", "Date range at most two weeks") }
    }
    const rows = finance.questions
      .filter((each) => each.lastModifiedDate >= start && each.lastModifiedDate <= end)
      .sort((a, b) => a.lastModifiedDate - b.lastModifiedDate)
    return { status: 200, body: paged(rows, url) }
  }
  const one = new RegExp(`^${qna}/([^/]+)$`).exec(path)
  if (method === "GET" && one && one[1] !== "filter") {
    const found = finance.questions.find((each) => String(each.id) === one[1])
    return found
      ? { status: 200, body: found }
      : { status: 404, body: refusal("not.found", "Question not found") }
  }
  const answer = new RegExp(`^${qna}/([^/]+)/answers$`).exec(path)
  if (method === "POST" && answer) {
    const questionId = answer[1] ?? ""
    const question = finance.questions.find((each) => String(each.id) === questionId)
    if (!question) {
      return { status: 404, body: refusal("not.found", "Question not found") }
    }
    const text =
      typeof (body as { text?: unknown } | null)?.text === "string"
        ? (body as { text: string }).text
        : ""
    const refused = finance.refuseAnswer.get(questionId)
    if (refused) {
      return { status: 400, body: refusal("answer.refused", refused) }
    }
    if (text.length < 10 || text.length > 2000) {
      return { status: 400, body: refusal("answer.length", "Answer must be 10-2000 characters") }
    }
    if (question.status !== "WAITING_FOR_ANSWER" && question.status !== "REJECTED") {
      return { status: 400, body: refusal("question.answered", "Question already answered") }
    }
    finance.answers.push({ questionId, text })
    question.status = "WAITING_FOR_APPROVE"
    question.answer = { text, creationDate: Date.now() }
    question.lastModifiedDate = Date.now()
    return { status: 200, body: {} }
  }
  if (method === "GET" && path === `/integration/finance/che/sellers/${sellerId}/settlements`) {
    const type = url.searchParams.get("transactionType") ?? ""
    finance.settlementCalls.push(type)
    if (finance.failSettlements) {
      return { status: 503, body: refusal("unavailable", "Service unavailable") }
    }
    const start = numberOf(url, "startDate", 0)
    const end = numberOf(url, "endDate", Number.MAX_SAFE_INTEGER)
    if (!type || end - start > 15 * 24 * 60 * 60 * 1000 + 1000) {
      return { status: 400, body: refusal("bad.request", "transactionType and a 15-day range") }
    }
    const rows = finance.settlements.filter(
      (each) =>
        each.transactionType === type &&
        each.transactionDate >= start &&
        each.transactionDate <= end
    )
    return { status: 200, body: paged(rows, url) }
  }
  return undefined
}
