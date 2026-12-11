import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { anyStatus, makeMember, stepUp } from "../helpers/staff"
import type { HttpClient, Member } from "../helpers/staff"

jest.setTimeout(180 * 1000)

// Shapes only (lib/cp-push/vapid.ts): no push is sent in this file, so no real pair is needed
const VAPID_ENV = {
  CP_PUSH_VAPID_PUBLIC_KEY: "B" + "A".repeat(86),
  CP_PUSH_VAPID_PRIVATE_KEY: "C".repeat(43),
  CP_PUSH_VAPID_SUBJECT: "mailto:ops@example.com",
}

interface Device {
  id: string
  label: string
  groups: string[]
  last_seen_at: string
}

interface Mine {
  enabled: boolean
  public_key: string | null
  groups: string[]
  devices: Device[]
}

let serial = 0
const subscription = (endpoint?: string) => ({
  endpoint: endpoint ?? `https://fcm.googleapis.com/fcm/send/cp-device-${String(++serial)}`,
  expirationTime: null,
  keys: { p256dh: "B" + "p".repeat(86), auth: "a".repeat(22) },
})

const PATH = "/admin/cp/me/push-devices"

/**
 * A member's own push devices (adr/0094 Ek 2026-12-11): every role
 * registers, lists, changes and removes its own; another's reads as not
 * found; groups only among those the role sees; only a push service's
 * https address is taken; the subscription never comes back; a service
 * worker's renewal is taken for the caller's own device only.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    const get = (member: Member) => http.get<Mine>(PATH, { ...anyStatus, headers: member.headers })
    const post = <T = { device: Device }>(member: Member, path: string, body: unknown) =>
      http.post<T>(path, body, { ...anyStatus, headers: member.headers })
    const remove = (member: Member, id: string) =>
      http.delete<{ id: string; deleted: boolean }>(`${PATH}/${id}`, {
        ...anyStatus,
        headers: member.headers,
      })
    const register = (member: Member, body: Record<string, unknown> = {}) =>
      post(member, PATH, { subscription: subscription(), label: "Telefon", ...body })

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
        const owner = await makeMember(http, getContainer(), "owner")
        const sub = subscription()

        const created = await post(owner, PATH, { subscription: sub, label: "iPhone" })
        const again = await post(owner, PATH, { subscription: sub, label: "iPhone (Ana ekran)" })
        const listed = await get(owner)

        expect(created.status).toBe(200)
        expect(created.data.device).toMatchObject({ label: "iPhone" })
        // A new device gets every group the role sees
        expect(created.data.device.groups).toEqual(listed.data.groups)
        expect(listed.data.groups).toEqual(["operations", "health", "billing", "support"])
        // Registered again: the same row renewed, not a second one
        expect(again.data.device.id).toBe(created.data.device.id)
        expect(listed.data.enabled).toBe(true)
        expect(listed.data.public_key).toBe(VAPID_ENV.CP_PUSH_VAPID_PUBLIC_KEY)
        expect(listed.data.devices.map((device) => device.id)).toEqual([created.data.device.id])
        // The subscription is the device's token: it never comes back
        const text = JSON.stringify([created.data, again.data, listed.data])
        expect(text).not.toContain(sub.endpoint)
        expect(text).not.toContain(sub.keys.auth)

        const changed = await post(owner, `${PATH}/${created.data.device.id}`, {
          groups: ["health"],
        })
        expect(changed.status).toBe(200)
        expect(changed.data.device.groups).toEqual(["health"])

        const removed = await remove(owner, created.data.device.id)
        expect(removed.status).toBe(200)
        expect(removed.data).toMatchObject({ id: created.data.device.id, deleted: true })
        expect((await get(owner)).data.devices).toEqual([])
      })

      it.each(["operator", "finance", "readonly"] as const)(
        "lets %s keep their own devices",
        async (role) => {
          const member = await makeMember(http, getContainer(), role)
          const created = await register(member)
          const listed = await get(member)

          expect(created.status).toBe(200)
          expect(listed.data.devices).toHaveLength(1)
          const changed = await post(member, `${PATH}/${created.data.device.id}`, { groups: [] })
          expect(changed.status).toBe(200)
          expect((await remove(member, created.data.device.id)).status).toBe(200)
        }
      )

      it("gives each role only the groups its pages show", async () => {
        const finance = await makeMember(http, getContainer(), "finance")
        const listed = await get(finance)
        // Provisioning runs are the owner's and the operator's (route table)
        expect(listed.data.groups).not.toContain("operations")

        const created = await register(finance)
        expect(created.data.device.groups).toEqual(listed.data.groups)
        const widened = await post(finance, `${PATH}/${created.data.device.id}`, {
          groups: ["operations"],
        })
        const registered = await register(finance, { groups: ["operations"] })

        expect(widened.status).toBe(400)
        expect(widened.data).toMatchObject({ message: "cp.push_groups_invalid" })
        expect(registered.status).toBe(400)
        expect(registered.data).toMatchObject({ message: "cp.push_groups_invalid" })
        expect((await get(finance)).data.devices[0]?.groups).toEqual(listed.data.groups)
      })

      it("reads another member's device as not found", async () => {
        const owner = await makeMember(http, getContainer(), "owner")
        const other = await makeMember(http, getContainer(), "operator")
        const created = await register(owner, { label: "Sahibin telefonu" })
        const id = created.data.device.id

        const changed = await post(other, `${PATH}/${id}`, { groups: [] })
        const removed = await remove(other, id)
        const tested = await post(other, `${PATH}/${id}/test`, {})
        const theirs = await get(other)
        const mine = await get(owner)

        expect([changed.status, removed.status, tested.status]).toEqual([404, 404, 404])
        expect(changed.data).toMatchObject({ message: "cp.push_device_unknown" })
        expect(theirs.data.devices).toEqual([])
        expect(mine.data.devices.map((device) => device.id)).toEqual([id])
        expect(mine.data.devices[0]?.groups).toEqual(created.data.device.groups)
      })

      it("takes only a push service's https address, and well-formed keys and label", async () => {
        const owner = await makeMember(http, getContainer(), "owner")
        const send = (body: unknown) => post(owner, PATH, body)

        const answers = await Promise.all([
          send({ subscription: subscription("http://fcm.googleapis.com/fcm/send/x"), label: "a" }),
          send({ subscription: subscription("https://example.com/push"), label: "a" }),
          send({ subscription: subscription("https://127.0.0.1/push"), label: "a" }),
          send({ subscription: subscription("https://fcm.googleapis.com:8443/x"), label: "a" }),
          send({
            subscription: subscription(`https://fcm.googleapis.com/${"a".repeat(1100)}`),
            label: "a",
          }),
          send({
            subscription: { ...subscription(), keys: { p256dh: "short", auth: "a".repeat(22) } },
            label: "a",
          }),
          send({ subscription: subscription(), label: "" }),
          send({ subscription: subscription(), label: "a", groups: ["nope"] }),
          send({ subscription: subscription(), label: "a", groups: ["health", "health"] }),
          send({ subscription: subscription(), label: "a", user_id: "user_other" }),
          send({
            subscription: subscription(),
            label: "a",
            old_endpoint: "https://example.com/push",
          }),
        ])

        expect(answers.map((answer) => answer.status)).toEqual(Array(answers.length).fill(400))
        expect((await get(owner)).data.devices).toEqual([])
      })

      describe("a service worker's renewal (old_endpoint)", () => {
        it("replaces the caller's own device, its groups kept", async () => {
          const member = await makeMember(http, getContainer(), "operator")
          const old = subscription()
          const created = await post(member, PATH, { subscription: old, label: "Telefon" })
          await post(member, `${PATH}/${created.data.device.id}`, { groups: ["support"] })

          const renewed = await post(member, PATH, {
            subscription: subscription(),
            label: "Telefon",
            old_endpoint: old.endpoint,
          })
          const listed = await get(member)

          expect(renewed.status).toBe(200)
          expect(renewed.data.device.groups).toEqual(["support"])
          expect(listed.data.devices.map((device) => device.id)).toEqual([renewed.data.device.id])
        })

        it("refuses to carry another member's device over", async () => {
          const owner = await makeMember(http, getContainer(), "owner")
          const other = await makeMember(http, getContainer(), "operator")
          const old = subscription()
          const created = await post(owner, PATH, { subscription: old, label: "Telefon" })

          const refused = await post(other, PATH, {
            subscription: subscription(),
            label: "Telefon",
            old_endpoint: old.endpoint,
          })

          expect(refused.status).toBe(400)
          expect(refused.data).toMatchObject({ message: "cp.push_renewal_refused" })
          expect((await get(other)).data.devices).toEqual([])
          expect((await get(owner)).data.devices.map((device) => device.id)).toEqual([
            created.data.device.id,
          ])
        })

        it("with no old row, saves only an address already the caller's", async () => {
          const member = await makeMember(http, getContainer(), "readonly")
          const other = await makeMember(http, getContainer(), "finance")
          const sub = subscription()
          const theirs = subscription()
          await post(member, PATH, { subscription: sub, label: "Telefon" })
          await post(other, PATH, { subscription: theirs, label: "Telefon" })

          const again = await post(member, PATH, {
            subscription: sub,
            label: "Telefon",
            old_endpoint: null,
          })
          const unknown = await post(member, PATH, {
            subscription: subscription(),
            label: "Telefon",
            old_endpoint: subscription().endpoint,
          })
          const takeover = await post(member, PATH, {
            subscription: theirs,
            label: "Telefon",
            old_endpoint: null,
          })

          expect(again.status).toBe(200)
          expect([unknown.status, takeover.status]).toEqual([400, 400])
          expect(takeover.data).toMatchObject({ message: "cp.push_renewal_refused" })
          expect((await get(member)).data.devices).toHaveLength(1)
          expect((await get(other)).data.devices).toHaveLength(1)
        })
      })

      it("forgets a member's devices when their role changes", async () => {
        const owner = await makeMember(http, getContainer(), "owner")
        const member = await makeMember(http, getContainer(), "operator")
        expect((await register(member)).status).toBe(200)

        const roled = await http.post(
          `/admin/cp/staff/members/${member.userId}`,
          { role: "readonly" },
          { ...anyStatus, headers: await stepUp(http, owner) }
        )

        expect(roled.status).toBe(200)
        expect((await get(member)).data.devices).toEqual([])
      })

      it("answers a signed-out caller with 401", async () => {
        const answer = await http.get(PATH, anyStatus)
        expect(answer.status).toBe(401)
      })
    })

    describe("with push off", () => {
      beforeAll(() => {
        // Blank, not deleted: a developer's env file never fills them back in
        for (const name of Object.keys(VAPID_ENV)) {
          process.env[name] = ""
        }
      })

      it("says so, and registers nothing", async () => {
        const owner = await makeMember(http, getContainer(), "owner")

        const listed = await get(owner)
        const refused = await register(owner)

        expect(listed.status).toBe(200)
        expect(listed.data).toMatchObject({ enabled: false, public_key: null, devices: [] })
        expect(refused.status).toBe(400)
        expect(refused.data).toMatchObject({ message: "cp.push_disabled" })
      })
    })
  },
})
