import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { createAdminUser } from "../helpers/admin"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { caller } from "../helpers/staff-account"
import { FCM_ENV } from "../../src/lib/staff-push/__tests__/fcm-fixtures"
import { AUDIT_LOG_MODULE } from "../../src/modules/audit-log"
import type AuditLogModuleService from "../../src/modules/audit-log/service"

jest.setTimeout(120 * 1000)

// Shapes only (lib/staff-push/vapid.ts): no push is sent in this file, so no real pair is needed
const VAPID_ENV = {
  STAFF_PUSH_VAPID_PUBLIC_KEY: "B" + "A".repeat(86),
  STAFF_PUSH_VAPID_PRIVATE_KEY: "C".repeat(43),
  STAFF_PUSH_VAPID_SUBJECT: "mailto:ops@example.com",
}

interface Device {
  id: string
  kind: string
  label: string
  groups: string[]
  last_seen_at: string
}

interface Mine {
  enabled: boolean
  public_key: string | null
  fcm_enabled: boolean
  groups: string[]
  devices: Device[]
}

let serial = 0
const subscription = (endpoint?: string) => ({
  endpoint: endpoint ?? `https://fcm.googleapis.com/fcm/send/device-${String(++serial)}`,
  expirationTime: null,
  keys: { p256dh: "B" + "p".repeat(86), auth: "a".repeat(22) },
})

const appDevice = () => ({
  kind: "fcm",
  token: `app-${String(++serial)}:APA91b${"t".repeat(140)}`,
  platform: "ios",
  label: "iPhone",
})

/**
 * A member's own push devices (adr/0094 §4): any role registers, lists,
 * changes and removes its own; another's reads as not found; only a push
 * service's https address is taken; the subscription never comes back.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    const PATH = "/admin/staff/me/push-devices"
    const patch = (headers: Record<string, string>, id: string, body: unknown) =>
      settle(
        http.request<{ device: Device }>({
          url: `${PATH}/${id}`,
          method: "PATCH",
          data: body,
          headers,
        })
      )
    const remove = (headers: Record<string, string>, id: string) =>
      settle(http.delete<{ id: string; deleted: boolean }>(`${PATH}/${id}`, { headers }))

    describe("with push on", () => {
      beforeAll(() => {
        Object.assign(process.env, VAPID_ENV)
      })
      afterAll(() => {
        for (const name of Object.keys(VAPID_ENV)) {
          Reflect.deleteProperty(process.env, name)
        }
      })

      it("lets a member register, list, change and remove their own device", async () => {
        const owner = await createAdminUser(http, getContainer(), "owner")
        const me = caller(http, owner.plain)
        const sub = subscription()

        const created = await me.post<{ device: Device }>(PATH, {
          subscription: sub,
          label: "iPhone",
        })
        const again = await me.post<{ device: Device }>(PATH, {
          subscription: sub,
          label: "iPhone (Ana ekran)",
        })
        const listed = await me.get<Mine>(PATH)

        expect(created.status).toBe(200)
        expect(created.data.device).toMatchObject({ kind: "web", label: "iPhone" })
        expect(created.data.device.groups).toEqual(listed.data.groups)
        // Registered again: the same row renewed, not a second one
        expect(again.data.device.id).toBe(created.data.device.id)
        expect(listed.data.enabled).toBe(true)
        expect(listed.data.public_key).toBe(VAPID_ENV.STAFF_PUSH_VAPID_PUBLIC_KEY)
        expect(listed.data.devices.map((device) => device.id)).toEqual([created.data.device.id])
        // The subscription is the device's token: it never comes back
        const text = JSON.stringify([created.data, again.data, listed.data])
        expect(text).not.toContain(sub.endpoint)
        expect(text).not.toContain(sub.keys.auth)

        const changed = await patch(owner.plain, created.data.device.id, { groups: ["orders"] })
        expect(changed.status).toBe(200)
        expect(changed.data.device.groups).toEqual(["orders"])

        const removed = await remove(owner.plain, created.data.device.id)
        const after = await me.get<Mine>(PATH)
        expect(removed.status).toBe(200)
        expect(removed.data).toMatchObject({ id: created.data.device.id, deleted: true })
        expect(after.data.devices).toEqual([])
      })

      it("lets read-only staff keep their own devices", async () => {
        const readonly = await createAdminUser(http, getContainer(), "readonly")
        const me = caller(http, readonly.plain)

        const created = await me.post<{ device: Device }>(PATH, {
          subscription: subscription(),
          label: "Android",
        })
        const listed = await me.get<Mine>(PATH)

        expect(created.status).toBe(200)
        expect(listed.data.devices).toHaveLength(1)
        const changed = await patch(readonly.plain, created.data.device.id, { groups: [] })
        expect(changed.status).toBe(200)
        expect((await remove(readonly.plain, created.data.device.id)).status).toBe(200)
      })

      it("reads another member's device as not found", async () => {
        const owner = await createAdminUser(http, getContainer(), "owner")
        const other = await createAdminUser(http, getContainer(), "operations")
        const created = await caller(http, owner.plain).post<{ device: Device }>(PATH, {
          subscription: subscription(),
          label: "Sahibin telefonu",
        })
        const id = created.data.device.id

        const changed = await patch(other.plain, id, { groups: [] })
        const removed = await remove(other.plain, id)
        const tested = await caller(http, other.plain).post(`${PATH}/${id}/test`, {})
        const theirs = await caller(http, other.plain).get<Mine>(PATH)
        const mine = await caller(http, owner.plain).get<Mine>(PATH)

        expect([changed.status, removed.status, tested.status]).toEqual([404, 404, 404])
        expect(theirs.data.devices).toEqual([])
        expect(mine.data.devices.map((device) => device.id)).toEqual([id])
        expect(mine.data.devices[0]?.groups).toEqual(created.data.device.groups)
      })

      // Security review L2 (PR #738): another sign-in on the same browser takes the device over
      it("writes a device taken over from another member to the audit log", async () => {
        const owner = await createAdminUser(http, getContainer(), "owner")
        const other = await createAdminUser(http, getContainer(), "operations")
        const shared = subscription()
        const first = await caller(http, owner.plain).post<{ device: Device }>(PATH, {
          subscription: shared,
          label: "Chrome",
        })
        const taken = await caller(http, other.plain).post<{ device: Device }>(PATH, {
          subscription: shared,
          label: "Chrome",
        })
        const audit = getContainer().resolve<AuditLogModuleService>(AUDIT_LOG_MODULE)
        const entries = await audit.listAuditEntries({
          action: "staff_push.device_taken_over",
          resource_id: first.data.device.id,
        })

        expect(taken.data.device.id).toBe(first.data.device.id)
        expect(entries).toHaveLength(1)
        expect(entries[0]).toMatchObject({
          actor_id: other.userId,
          resource_type: "staff_push_device",
          changes: { device_kind: "web", from_user_id: owner.userId, to_user_id: other.userId },
        })
        expect(JSON.stringify(entries)).not.toContain(shared.endpoint)
        // The member's own device registered again is no takeover
        await caller(http, other.plain).post(PATH, { subscription: shared, label: "Chrome 2" })
        const after = await audit.listAuditEntries({
          action: "staff_push.device_taken_over",
          resource_id: first.data.device.id,
        })
        expect(after).toHaveLength(1)
      })

      // Security review (PR #734): the service worker's renewal posts with whatever session is here
      it("renews a subscription only in the place of the caller's own device", async () => {
        const owner = await createAdminUser(http, getContainer(), "owner")
        const other = await createAdminUser(http, getContainer(), "operations")
        const mine = caller(http, owner.plain)
        const theirs = caller(http, other.plain)
        const old = subscription()
        const created = await mine.post<{ device: Device }>(PATH, {
          subscription: old,
          label: "iPhone",
        })
        await patch(owner.plain, created.data.device.id, { groups: ["orders"] })

        // Another member's session: refused as not found, the owner's device untouched
        const stolen = await theirs.post(PATH, {
          subscription: subscription(),
          old_endpoint: old.endpoint,
          label: "iPhone",
        })
        expect(stolen.status).toBe(404)
        expect((await theirs.get<Mine>(PATH)).data.devices).toEqual([])

        // An old address no one has: taken only when the new one is the caller's already
        const unknown = await mine.post(PATH, {
          subscription: subscription(),
          old_endpoint: subscription().endpoint,
          label: "iPhone",
        })
        expect(unknown.status).toBe(404)

        // The owner's own: the same device takes the new subscription, its groups kept
        const fresh = subscription()
        const renewed = await mine.post<{ device: Device }>(PATH, {
          subscription: fresh,
          old_endpoint: old.endpoint,
          label: "iPhone",
        })
        expect(renewed.status).toBe(200)
        expect(renewed.data.device.id).toBe(created.data.device.id)
        expect(renewed.data.device.groups).toEqual(["orders"])
        expect(JSON.stringify(renewed.data)).not.toContain(fresh.endpoint)
        const listed = await mine.get<Mine>(PATH)
        expect(listed.data.devices.map((device) => device.id)).toEqual([created.data.device.id])

        // The old address is gone now: naming it again with a new one is refused
        const replay = await theirs.post(PATH, {
          subscription: subscription(),
          old_endpoint: old.endpoint,
          label: "iPhone",
        })
        expect(replay.status).toBe(404)

        const bad = await mine.post(PATH, {
          subscription: subscription(),
          old_endpoint: "https://example.com/push",
          label: "iPhone",
        })
        expect(bad.status).toBe(400)
      })

      it("takes only a push service's https address, and well-formed keys and groups", async () => {
        const owner = await createAdminUser(http, getContainer(), "owner")
        const me = caller(http, owner.plain)
        const post = (body: unknown) => me.post(PATH, body)

        const answers = await Promise.all([
          post({ subscription: subscription("http://fcm.googleapis.com/fcm/send/x"), label: "a" }),
          post({ subscription: subscription("https://example.com/push"), label: "a" }),
          post({ subscription: subscription("https://127.0.0.1/push"), label: "a" }),
          post({ subscription: subscription("https://fcm.googleapis.com:8443/x"), label: "a" }),
          post({
            subscription: subscription(`https://fcm.googleapis.com/${"a".repeat(1100)}`),
            label: "a",
          }),
          post({
            subscription: { ...subscription(), keys: { p256dh: "short", auth: "a".repeat(22) } },
            label: "a",
          }),
          post({ subscription: subscription(), label: "" }),
          post({ subscription: subscription(), label: "a", groups: ["nope"] }),
          post({ subscription: subscription(), label: "a", groups: ["orders", "orders"] }),
          post({ subscription: subscription(), label: "a", user_id: "user_other" }),
        ])
        const listed = await me.get<Mine>(PATH)

        expect(answers.map((answer) => answer.status)).toEqual(Array(answers.length).fill(400))
        expect(listed.data.devices).toEqual([])
      })

      // Security review B2 (PR #731): a device a stolen session registered must not outlive it
      it("forgets a member's devices when their sign-in's security changes", async () => {
        const owner = await createAdminUser(http, getContainer(), "owner")
        const member = await createAdminUser(http, getContainer(), "operations")
        const me = caller(http, member.headers)
        const register = async () =>
          (
            await me.post<{ device: Device }>(PATH, {
              subscription: subscription(),
              label: "Telefon",
            })
          ).status
        const devices = async () => (await me.get<Mine>(PATH)).data.devices.length
        const ownerCalls = caller(http, owner.headers)

        expect(await register()).toBe(200)
        const roled = await ownerCalls.post(`/admin/staff/members/${member.userId}`, {
          role: "readonly",
        })
        expect(roled.status).toBe(200)
        expect(await devices()).toBe(0)

        expect(await register()).toBe(200)
        const reset = await ownerCalls.post(`/admin/staff/members/${member.userId}/reset-mfa`, {})
        expect(reset.status).toBe(200)
        expect(await devices()).toBe(0)

        expect(await register()).toBe(200)
        const ended = await me.post("/admin/staff/me/sessions/end-others", {})
        expect(ended.status).toBe(200)
        expect(await devices()).toBe(0)
      })

      it("answers a signed-out caller with 401", async () => {
        const answer = await caller(http, {}).get(PATH)
        expect(answer.status).toBe(401)
      })
    })

    describe("with push off", () => {
      it("says so, and registers nothing", async () => {
        const owner = await createAdminUser(http, getContainer(), "owner")
        const me = caller(http, owner.plain)

        const listed = await me.get<Mine>(PATH)
        const refused = await me.post(PATH, { subscription: subscription(), label: "iPhone" })

        expect(listed.status).toBe(200)
        expect(listed.data).toMatchObject({
          enabled: false,
          public_key: null,
          fcm_enabled: false,
          devices: [],
        })
        expect(refused.status).toBe(400)
        expect((await me.post(PATH, appDevice())).status).toBe(400)
      })
    })

    // adr/0094 §9: the store app's FCM token, beside the browsers' (no push is sent here)
    describe("with app push on", () => {
      beforeAll(() => {
        Object.assign(process.env, FCM_ENV)
      })
      afterAll(() => {
        Reflect.deleteProperty(process.env, "STAFF_PUSH_FCM_SERVICE_ACCOUNT")
      })

      it("lets a member register an app's token, once, and never gives it back", async () => {
        const owner = await createAdminUser(http, getContainer(), "owner")
        const me = caller(http, owner.plain)
        const body = appDevice()

        const created = await me.post<{ device: Device }>(PATH, body)
        const again = await me.post<{ device: Device }>(PATH, { ...body, label: "iPhone 16" })
        const listed = await me.get<Mine>(PATH)

        expect(created.status).toBe(200)
        expect(created.data.device).toMatchObject({ kind: "fcm", label: "iPhone" })
        expect(again.data.device.id).toBe(created.data.device.id)
        expect(listed.data).toMatchObject({ fcm_enabled: true, enabled: false })
        expect(listed.data.devices.map((device) => device.id)).toEqual([created.data.device.id])
        expect(JSON.stringify([created.data, again.data, listed.data])).not.toContain(body.token)
        // Browser push stays off without its keys
        const web = await me.post(PATH, { subscription: subscription(), label: "Chrome" })
        expect(web.status).toBe(400)
      })

      it("takes only a token's shape and a known phone", async () => {
        const owner = await createAdminUser(http, getContainer(), "owner")
        const me = caller(http, owner.plain)
        const answers = await Promise.all([
          me.post(PATH, { ...appDevice(), token: "short" }),
          me.post(PATH, { ...appDevice(), token: `https://evil.example/${"a".repeat(80)}` }),
          me.post(PATH, { ...appDevice(), token: "a".repeat(1025) }),
          me.post(PATH, { ...appDevice(), platform: "windows" }),
          me.post(PATH, { ...appDevice(), user_id: "user_other" }),
        ])
        expect(answers.map((answer) => answer.status)).toEqual(Array(answers.length).fill(400))
        expect((await me.get<Mine>(PATH)).data.devices).toEqual([])
      })
    })
  },
})
