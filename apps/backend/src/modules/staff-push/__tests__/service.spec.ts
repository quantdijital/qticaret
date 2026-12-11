import { moduleIntegrationTestRunner } from "@medusajs/test-utils"
import { STAFF_PUSH_MODULE } from ".."
import type StaffPushModuleService from "../service"
import { groupsOf } from "../service"

jest.setTimeout(60 * 1000)

const KEY = "0".repeat(64)
const subscription = (endpoint: string) => ({
  endpoint,
  keys: { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u", auth: "tBHI" },
})

moduleIntegrationTestRunner<StaffPushModuleService>({
  moduleName: STAFF_PUSH_MODULE,
  resolve: "./src/modules/staff-push",
  moduleOptions: { hashKey: KEY, encryptionKey: "1".repeat(64) },
  testSuite: ({ service }) => {
    it("keeps one row per subscription, sealed, found by its hash", async () => {
      const endpoint = "https://fcm.googleapis.com/fcm/send/abc"
      const { device, before } = await service.register({
        user_id: "user_1",
        subscription: subscription(endpoint),
        label: "Telefon",
        default_groups: ["orders", "stock"],
      })

      expect(before).toBeNull()
      expect(device).toMatchObject({ user_id: "user_1", kind: "web", failure_count: 0 })
      expect(device.sealed).not.toContain(endpoint)
      expect(device.endpoint_hash).toBe(service.endpointHashOf(endpoint))
      expect(service.subscriptionOf(device)).toEqual(subscription(endpoint))
      expect(groupsOf(device)).toEqual(["orders", "stock"])
    })

    it("keeps the member's groups when they register again, a newcomer's default otherwise", async () => {
      const endpoint = "https://updates.push.services.mozilla.com/wpush/v2/x"
      const first = await service.register({
        user_id: "user_1",
        subscription: subscription(endpoint),
        label: "Firefox",
        groups: ["orders"],
        default_groups: ["orders", "stock"],
      })
      // An old registration, kept fresh only by pushes (security review B2)
      const old = new Date("2026-01-01T00:00:00.000Z")
      await service.updateStaffPushDevices({
        id: first.device.id,
        failure_count: 3,
        registered_at: old,
        last_seen_at: new Date(),
      })

      const again = await service.register({
        user_id: "user_1",
        subscription: subscription(endpoint),
        label: "Firefox",
        default_groups: ["orders", "stock"],
      })
      expect(again.device.id).toBe(first.device.id)
      expect(groupsOf(again.device)).toEqual(["orders"])
      expect(again.device.failure_count).toBe(0)
      // Registered again by its browser: the retention's clock starts again
      expect(new Date(again.device.registered_at).getTime()).toBeGreaterThan(old.getTime())

      // Another member signed in on the same browser takes it over
      const taken = await service.register({
        user_id: "user_2",
        subscription: subscription(endpoint),
        label: "Firefox",
        default_groups: ["stock"],
      })
      expect(taken.device.id).toBe(first.device.id)
      expect(taken.before?.user_id).toBe("user_1")
      expect(taken.device.user_id).toBe("user_2")
      expect(groupsOf(taken.device)).toEqual(["stock"])
      expect(await service.listStaffPushDevices({ user_id: "user_1" })).toEqual([])
    })

    // Security review (PR #734): the service worker's renewal, naming the old subscription
    describe("renew", () => {
      const input = (user_id: string, endpoint: string) => ({
        user_id,
        subscription: subscription(endpoint),
        label: "Telefon",
        default_groups: ["orders", "stock"],
      })

      it("puts the new subscription in the place of the member's own old one", async () => {
        const old = "https://fcm.googleapis.com/fcm/send/renew-old-1"
        const fresh = "https://fcm.googleapis.com/fcm/send/renew-new-1"
        const first = await service.register({ ...input("user_1", old), groups: ["orders"] })

        const renewed = await service.renew(input("user_1", fresh), old)
        if (!renewed) {
          throw new Error("refused")
        }

        expect(renewed.device.id).toBe(first.device.id)
        expect(renewed.before?.endpoint_hash).toBe(service.endpointHashOf(old))
        expect(renewed.device.endpoint_hash).toBe(service.endpointHashOf(fresh))
        expect(service.subscriptionOf(renewed.device)).toEqual(subscription(fresh))
        expect(groupsOf(renewed.device)).toEqual(["orders"])
        expect(
          await service.listStaffPushDevices({ endpoint_hash: service.endpointHashOf(old) })
        ).toEqual([])
      })

      it("refuses another member's old subscription, and leaves both as they were", async () => {
        const old = "https://fcm.googleapis.com/fcm/send/renew-old-2"
        const fresh = "https://fcm.googleapis.com/fcm/send/renew-new-2"
        await service.register(input("user_1", old))

        expect(await service.renew(input("user_2", fresh), old)).toBeNull()
        const [row] = await service.listStaffPushDevices({
          endpoint_hash: service.endpointHashOf(old),
        })
        expect(row?.user_id).toBe("user_1")
        expect(
          await service.listStaffPushDevices({ endpoint_hash: service.endpointHashOf(fresh) })
        ).toEqual([])
      })

      it("takes an unknown old subscription only when the new one is the caller's already", async () => {
        const gone = "https://fcm.googleapis.com/fcm/send/renew-gone-3"
        const fresh = "https://fcm.googleapis.com/fcm/send/renew-new-3"

        expect(await service.renew(input("user_1", fresh), gone)).toBeNull()
        expect(
          await service.listStaffPushDevices({ endpoint_hash: service.endpointHashOf(fresh) })
        ).toEqual([])

        const own = await service.register(input("user_1", fresh))
        const renewed = await service.renew(input("user_1", fresh), gone)
        expect(renewed?.device.id).toBe(own.device.id)
        expect(renewed?.dropped).toBeNull()
      })

      it("drops the member's old row when the new subscription is theirs too", async () => {
        const old = "https://fcm.googleapis.com/fcm/send/renew-old-4"
        const fresh = "https://fcm.googleapis.com/fcm/send/renew-new-4"
        const first = await service.register(input("user_1", old))
        const second = await service.register(input("user_1", fresh))

        const renewed = await service.renew(input("user_1", fresh), old)

        expect(renewed?.device.id).toBe(second.device.id)
        expect(renewed?.dropped?.id).toBe(first.device.id)
        expect(await service.listStaffPushDevices({ id: first.device.id })).toEqual([])
      })
    })

    it("reads a seal it cannot open as no subscription", () => {
      expect(service.subscriptionOf({ sealed: "bm90IGEgc2VhbA==" })).toBeNull()
      expect(service.fcmTokenOf({ sealed: "bm90IGEgc2VhbA==" })).toBeNull()
    })

    it("keeps a store app's token sealed, one row per token, never read as a browser's (adr/0094 §9)", async () => {
      const token = `app-token:APA91b${"t".repeat(140)}`
      const { device } = await service.register({
        user_id: "user_1",
        fcm: { token, platform: "ios" },
        label: "iPhone",
        default_groups: ["orders"],
      })
      expect(device).toMatchObject({ kind: "fcm", user_id: "user_1", failure_count: 0 })
      expect(device.sealed).not.toContain(token)
      expect(device.endpoint_hash).toBe(service.fcmTokenHashOf(token))
      expect(device.endpoint_hash).not.toBe(service.endpointHashOf(token))
      expect(service.fcmTokenOf(device)).toEqual({ token, platform: "ios" })
      expect(service.subscriptionOf(device)).toBeNull()

      const again = await service.register({
        user_id: "user_1",
        fcm: { token, platform: "ios" },
        label: "iPhone (yeni)",
        default_groups: ["orders", "stock"],
      })
      expect(again.device.id).toBe(device.id)
      expect(groupsOf(again.device)).toEqual(["orders"])
    })
  },
})
