import type { FakeTrendyolOrders } from "./orders"

/**
 * The fake Trendyol's claims and the seller's cancel (T-P8;
 * docs/entegrasyonlar/pazaryeri.md §11 "claims"):
 *
 * - `GET /order/sellers/{id}/claims` by claim date (`startDate`/`endDate`)
 *   or by `claimIds`, paged;
 * - `PUT …/claims/{claimId}/items/approve` (`claimLineItemIdList`), only
 *   items `WaitingInAction`;
 * - `POST …/claims/{claimId}/issue?claimIssueReasonId&claimItemIdList&description`;
 * - `GET /order/claim-issue-reasons`;
 * - `PUT …/shipment-packages/{packageId}/items/unsupplied` (`lines`,
 *   `reasonId`), a package `Created` or `Picking` only; every line gone,
 *   the package is `UnSupplied`.
 *
 * Every accepted write is kept in `writes`, for a test to read.
 */

export interface FakeClaimItem {
  id: string
  lineId: number
  status: string
  reasonId: string
  reasonName: string
  customerNote: string
  autoAccepted: boolean
}

export interface FakeClaim {
  id: string
  orderNumber: string
  claimDate: number
  lastModifiedDate: number
  items: FakeClaimItem[]
}

export interface FakeClaimWrite {
  kind: "approve" | "reject" | "unsupplied"
  claimId?: string
  packageId?: number
  itemIds?: string[]
  reasonId?: string
  description?: string
  lines?: { lineId: number; quantity: number }[]
}

export interface FakeTrendyolClaims {
  claims: FakeClaim[]
  writes: FakeClaimWrite[]
  /** A claim of `units` units of each line, `WaitingInAction` unless said. */
  add: (
    orderNumber: string,
    lines: { lineId: number; units?: number }[],
    options?: { status?: string; reasonId?: string; claimDate?: number; note?: string }
  ) => FakeClaim
  /** Every item of the claim to `status` (Trendyol's own acceptance: `autoAccepted`). */
  setStatus: (claimId: string, status: string, autoAccepted?: boolean) => void
}

let nextClaim = 7_000_000

export function fakeTrendyolClaims(): FakeTrendyolClaims {
  const claims: FakeClaim[] = []
  const writes: FakeClaimWrite[] = []
  return {
    claims,
    writes,
    add: (orderNumber, lines, options = {}) => {
      const id = String(nextClaim++)
      const at = options.claimDate ?? Date.now()
      const claim: FakeClaim = {
        id,
        orderNumber,
        claimDate: at,
        lastModifiedDate: at,
        items: lines.flatMap((line) =>
          Array.from({ length: line.units ?? 1 }, (_unit, index) => ({
            id: `${id}-${String(line.lineId)}-${String(index)}`,
            lineId: line.lineId,
            status: options.status ?? "WaitingInAction",
            reasonId: options.reasonId ?? "301",
            reasonName: "Hasarlı ürün",
            customerNote: options.note ?? "Kutu ezik geldi",
            autoAccepted: false,
          }))
        ),
      }
      claims.push(claim)
      return claim
    },
    setStatus: (claimId, status, autoAccepted = false) => {
      const claim = claims.find((each) => each.id === claimId)
      if (!claim) {
        throw new Error(`fake trendyol: no claim ${claimId}`)
      }
      for (const item of claim.items) {
        item.status = status
        item.autoAccepted = autoAccepted
      }
      claim.lastModifiedDate = Date.now()
    },
  }
}

const refusal = (key: string, message: string) => ({
  status: 400,
  body: { errors: [{ key, message }] },
})

const claimBody = (claim: FakeClaim) => ({
  id: claim.id,
  orderNumber: claim.orderNumber,
  claimDate: claim.claimDate,
  lastModifiedDate: claim.lastModifiedDate,
  items: [...new Set(claim.items.map((item) => item.lineId))].map((lineId) => ({
    orderLine: { id: lineId },
    claimItems: claim.items
      .filter((item) => item.lineId === lineId)
      .map((item) => ({
        id: item.id,
        customerClaimItemReason: { id: item.reasonId, name: item.reasonName },
        claimItemStatus: { name: item.status },
        customerNote: item.customerNote,
        autoAccepted: item.autoAccepted,
      })),
  })),
})

export const FAKE_CLAIM_ISSUE_REASONS = [
  { id: "1651", name: "Ürün kullanılmış" },
  { id: "451", name: "İade gelen ürün farklı" },
]

/** The claims' and the cancel's answer, or undefined when the request is not theirs. */
export function claimsAnswer(
  state: FakeTrendyolClaims,
  orders: FakeTrendyolOrders,
  method: string,
  url: URL,
  body: unknown,
  sellerId: string
): { status: number; body: unknown } | undefined {
  const path = url.pathname
  const base = `/integration/order/sellers/${sellerId}`
  if (method === "GET" && path === "/integration/order/claim-issue-reasons") {
    return { status: 200, body: FAKE_CLAIM_ISSUE_REASONS }
  }
  if (method === "GET" && path === `${base}/claims`) {
    const query = url.searchParams
    const ids = query.get("claimIds")?.split(",") ?? null
    const start = Number(query.get("startDate") ?? 0)
    const end = Number(query.get("endDate") ?? Number.MAX_SAFE_INTEGER)
    const size = Math.min(200, Number(query.get("size") ?? 50))
    const page = Number(query.get("page") ?? 0)
    const matching = state.claims.filter((claim) =>
      ids ? ids.includes(claim.id) : claim.claimDate >= start && claim.claimDate <= end
    )
    return {
      status: 200,
      body: {
        page,
        size,
        totalPages: Math.ceil(matching.length / size),
        content: matching.slice(page * size, (page + 1) * size).map(claimBody),
      },
    }
  }
  const decision = new RegExp(`^${base}/claims/([^/]+)/(items/approve|issue)$`).exec(path)
  if (decision) {
    const claim = state.claims.find((each) => each.id === decision[1])
    if (!claim) {
      return { status: 404, body: { errors: [{ key: "claim.not.found", message: "No claim" }] } }
    }
    const approve = decision[2] === "items/approve"
    if (approve && method !== "PUT") {
      return undefined
    }
    const itemIds = approve
      ? ((body as { claimLineItemIdList?: unknown[] } | null)?.claimLineItemIdList ?? []).map(
          String
        )
      : (url.searchParams.get("claimItemIdList") ?? "").split(",").filter(Boolean)
    const items = claim.items.filter((item) => itemIds.includes(item.id))
    if (items.length === 0 || items.some((item) => item.status !== "WaitingInAction")) {
      return refusal("claim.item.status.invalid", "Items are not waiting")
    }
    const reasonId = url.searchParams.get("claimIssueReasonId") ?? ""
    const description = url.searchParams.get("description") ?? ""
    if (!approve && (!reasonId || !description)) {
      return refusal("claim.issue.reason.required", "A reason and a description are required")
    }
    for (const item of items) {
      item.status = approve ? "Accepted" : "Rejected"
    }
    claim.lastModifiedDate = Date.now()
    state.writes.push(
      approve
        ? { kind: "approve", claimId: claim.id, itemIds }
        : { kind: "reject", claimId: claim.id, itemIds, reasonId, description }
    )
    return { status: 200, body: {} }
  }
  const unsupplied = new RegExp(`^${base}/shipment-packages/(\\d+)/items/unsupplied$`).exec(path)
  if (unsupplied && method === "PUT") {
    const pkg = orders.packages.find((each) => String(each.id) === unsupplied[1])
    if (!pkg) {
      return {
        status: 404,
        body: { errors: [{ key: "package.not.found", message: "No package" }] },
      }
    }
    if (pkg.shipmentPackageStatus !== "Created" && pkg.shipmentPackageStatus !== "Picking") {
      return refusal(
        "package.status.invalid",
        `Cannot cancel a ${pkg.shipmentPackageStatus} package`
      )
    }
    const input = (body ?? {}) as {
      lines?: { lineId?: unknown; quantity?: unknown }[]
      reasonId?: unknown
    }
    const lines = (input.lines ?? []).map((line) => ({
      lineId: Number(line.lineId),
      quantity: Number(line.quantity),
    }))
    const live = pkg.lines.filter(
      (line) => !/cancelled|unsupplied/i.test(line.orderLineItemStatusName)
    )
    if (
      lines.length === 0 ||
      typeof input.reasonId !== "number" ||
      lines.some((line) => !live.some((each) => each.id === line.lineId))
    ) {
      return refusal("package.lines.invalid", "Lines do not match the package")
    }
    orders.cancelLines(
      pkg.id,
      lines.map((line) => line.lineId)
    )
    if (pkg.lines.every((line) => /cancelled|unsupplied/i.test(line.orderLineItemStatusName))) {
      orders.setStatus(pkg.id, "UnSupplied")
    }
    state.writes.push({
      kind: "unsupplied",
      packageId: pkg.id,
      lines,
      reasonId: String(input.reasonId),
    })
    return { status: 200, body: {} }
  }
  return undefined
}
