import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { privateKeyFromSeed, signerFromPrivateKey } from "@qticaret/server-kit"
import { FIXED_NOW, TENANT_ID, TEST_ONLY_TENANT_SEED } from "@qticaret/types/control-plane/testing"
import { REPLY_MAIL_RETRY_MS, noticeSupportReplies } from "../replies"

const mails: { resource_id: string; key: string }[] = []
let failNext = false
jest.mock("../../messaging/send-message", () => ({
  sendMessageWorkflow: () => ({
    run: ({ input }: { input: { resource_id: string; key: string } }) => {
      if (failNext) {
        failNext = false
        return Promise.reject(new Error("smtp down"))
      }
      mails.push(input)
      return Promise.resolve({ result: {} })
    },
  }),
}))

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

function shopWith(requests: unknown[], owners: string[] = []) {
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
      return {
        listStaffRoles: () => Promise.resolve(owners.map((user_id) => ({ user_id }))),
      }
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

  it("asks the owners' mail on every check for a day, each owner apart (review L4)", async () => {
    mails.length = 0
    const shop = shopWith([request({})], ["user_01A", "user_01B"])
    const at = new Date("2026-11-30T12:00:00.000Z").getTime()
    failNext = true
    await noticeSupportReplies(shop.container, { ...shop.options, at })
    // The first owner's failed send did not keep the second's
    expect(mails.map((mail) => mail.resource_id)).toEqual(["user_01B"])
    await noticeSupportReplies(shop.container, { ...shop.options, at })
    // Asked again (the messaging layer sends a key once, again only after a failure)
    expect(mails.map((mail) => mail.resource_id)).toEqual(["user_01B", "user_01A", "user_01B"])
    expect(new Set(mails.map((mail) => mail.key))).toEqual(
      new Set(["supreq_01:2026-11-30T11:00:00.000Z"])
    )
    mails.length = 0
    await noticeSupportReplies(shop.container, {
      ...shop.options,
      at: at + REPLY_MAIL_RETRY_MS,
    })
    expect(mails).toEqual([])
    expect(shop.made).toHaveLength(1)
  })
})
