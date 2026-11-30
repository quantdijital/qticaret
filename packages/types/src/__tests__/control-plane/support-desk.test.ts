import { describe, expect, it } from "vitest"
import {
  SUPPORT_BODY_MAX,
  SUPPORT_DESK_PATHS,
  SUPPORT_SUBJECT_MAX,
  supportCreateRequestSchema,
  supportListResponseReadSchema,
  supportListResponseSchema,
  supportPostMessageSchema,
  supportStateOf,
  supportStatusSchema,
  supportThreadResponseSchema,
} from "../../control-plane/index.js"

const author = { id: "user_01OWNER", name: "Deniz Yılmaz" }
const request = { subject: "Kargo etiketi", category: "shipping", body: "Merhaba", author }

const summary = {
  id: "supreq_01",
  number: 12,
  subject: "Kargo etiketi",
  category: "shipping",
  state: "waiting_shop",
  created_at: "2026-11-30T10:00:00.000Z",
  last_message_at: "2026-11-30T11:00:00.000Z",
  unread: 1,
}

describe("the support desk contract (adr/0061 Ek Destek talepleri)", () => {
  it("keeps its paths under the shops' signed API", () => {
    for (const path of Object.values(SUPPORT_DESK_PATHS)) {
      expect(path.startsWith("/tenant-api/v1/support/")).toBe(true)
    }
  })

  it("takes a plain request and nothing that names a shop", () => {
    expect(supportCreateRequestSchema.safeParse(request).success).toBe(true)
    expect(supportCreateRequestSchema.safeParse({ ...request, tenant_id: "ten_1" }).success).toBe(
      false
    )
    expect(
      supportCreateRequestSchema.safeParse({ ...request, body: "Satır bir\nSatır iki\tsekme" })
        .success
    ).toBe(true)
    // An emoji with its joiner is kept
    expect(
      supportCreateRequestSchema.safeParse({ ...request, body: "Teşekkürler 👩‍💻" }).success
    ).toBe(true)
  })

  it("refuses control and invisible characters, blank text and lengths past the bounds", () => {
    for (const change of [
      { subject: "İki\nsatır" },
      { subject: "Bell\u0007" },
      { subject: "Ters‮yön" },
      { body: "Zero​width" },
      { body: "Ayırıcı satır" },
      { body: "  \n " },
      { subject: "x".repeat(SUPPORT_SUBJECT_MAX + 1) },
      { body: "x".repeat(SUPPORT_BODY_MAX + 1) },
      { category: "billing" },
      { author: { id: "cus_01", name: "Biri" } },
      { author: { ...author, name: "" } },
    ]) {
      expect(supportCreateRequestSchema.safeParse({ ...request, ...change }).success).toBe(false)
    }
  })

  it("takes a message, a read and a status change by request id only", () => {
    expect(
      supportPostMessageSchema.safeParse({ request_id: "supreq_01", body: "Tamam", author }).success
    ).toBe(true)
    expect(
      supportPostMessageSchema.safeParse({ request_id: "../x", body: "Tamam", author }).success
    ).toBe(false)
    expect(
      supportStatusSchema.safeParse({ request_id: "supreq_01", action: "delete", author }).success
    ).toBe(false)
  })

  it("answers strictly from the control plane and is read open by the shop", () => {
    const list = { requests: [summary], unread_total: 1 }
    expect(supportListResponseSchema.safeParse(list).success).toBe(true)
    const newer = { ...list, requests: [{ ...summary, priority: "high" }] }
    expect(supportListResponseSchema.safeParse(newer).success).toBe(false)
    expect(supportListResponseReadSchema.parse(newer).requests[0]).not.toHaveProperty("priority")
    expect(
      supportThreadResponseSchema.safeParse({
        request: summary,
        messages: [
          {
            id: "supmsg_01",
            from: "staff",
            author_name: "Ayşe",
            body: "<b>kalın</b> değil, düz metin",
            created_at: "2026-11-30T11:00:00.000Z",
          },
        ],
      }).success
    ).toBe(true)
  })

  it("derives who owes the next word", () => {
    expect(supportStateOf({ status: "open", last_public_from: "shop" })).toBe("waiting_staff")
    expect(supportStateOf({ status: "open", last_public_from: "staff" })).toBe("waiting_shop")
    expect(supportStateOf({ status: "closed", last_public_from: "shop" })).toBe("closed")
  })
})
