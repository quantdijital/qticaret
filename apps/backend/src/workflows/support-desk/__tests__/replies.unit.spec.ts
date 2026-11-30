import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { privateKeyFromSeed, signerFromPrivateKey } from "@qticaret/server-kit"
import { FIXED_NOW, TENANT_ID, TEST_ONLY_TENANT_SEED } from "@qticaret/types/control-plane/testing"
import { noticeSupportReplies } from "../replies"

/** adr/0061 Ek "Destek talepleri": a new answer rings the bell once, whatever runs again. */

const ENDPOINT = {
  url: "http://control-plane.internal:9100",
  tenantId: TENANT_ID,
  signer: signerFromPrivateKey(privateKeyFromSeed(TEST_ONLY_TENANT_SEED)),
}

const request = (change: Record<string, unknown>) => ({
  id: "supreq_01",
  number: 7,
  subject: "Kargo etiketi",
  category: "shipping",
  state: "waiting_shop",
  created_at: "2026-11-30T10:00:00.000Z",
  last_message_at: "2026-11-30T11:00:00.000Z",
  unread: 1,
  ...change,
})

function shopWith(requests: unknown[]) {
  const made: Record<string, unknown>[] = []
  const notifications = {
    listNotifications: (filter: { idempotency_key: string }) =>
      Promise.resolve(made.filter((one) => one["idempotency_key"] === filter.idempotency_key)),
    createNotifications: (input: Record<string, unknown>) => {
      made.push(input)
      return Promise.resolve(input)
    },
  }
  const container = {
    resolve: (key: string) => {
      if (key === Modules.NOTIFICATION) {
        return notifications
      }
      // The owners' mail: no team in this test, so none goes
      return { listStaffRoles: () => Promise.resolve([]) }
    },
  } as unknown as MedusaContainer
  const fetch = () =>
    Promise.resolve(new Response(JSON.stringify({ requests, unread_total: 1 }), { status: 200 }))
  return { container, made, options: { endpoint: ENDPOINT, fetch, now: () => FIXED_NOW } }
}

describe("the support replies check", () => {
  it("rings once per new answer, owner-only kind, never for read or closed requests", async () => {
    const shop = shopWith([
      request({}),
      request({ id: "supreq_02", unread: 0 }),
      request({ id: "supreq_03", state: "closed" }),
    ])
    expect(await noticeSupportReplies(shop.container, shop.options)).toEqual({ noticed: 1 })
    expect(await noticeSupportReplies(shop.container, shop.options)).toEqual({ noticed: 0 })
    expect(shop.made).toHaveLength(1)
    expect(shop.made[0]).toMatchObject({
      channel: "feed",
      trigger_type: "support.reply",
      resource_id: "supreq_01",
      data: { kind: "support_reply", request_id: "supreq_01", number: 7 },
    })
  })

  it("does nothing on an unmanaged shop", async () => {
    const shop = shopWith([request({})])
    expect(await noticeSupportReplies(shop.container, { endpoint: null })).toEqual({ noticed: 0 })
    expect(shop.made).toHaveLength(0)
  })
})
