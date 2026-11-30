import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { CLICK_PATH, OPEN_PATH, signMark } from "../../src/lib/email-metrics/token"
import { EMAIL_METRICS_MODULE } from "../../src/modules/email-metrics"
import type EmailMetricsModuleService from "../../src/modules/email-metrics/service"
import { MESSAGING_MODULE } from "../../src/modules/messaging"
import type MessagingModuleService from "../../src/modules/messaging/service"
import { PLATFORM_SETTINGS_MODULE } from "../../src/modules/platform-settings"
import type PlatformSettingsModuleService from "../../src/modules/platform-settings/service"
import { eraseEngagements } from "../../src/workflows/email-metrics/customer-data"
import type { HttpClient, RequestConfig } from "../helpers/http"
import { settle } from "../helpers/http"

jest.setTimeout(180 * 1000)

const NO_FOLLOW = { responseType: "text", maxRedirects: 0 } as RequestConfig
const ADDRESS = "olcum@example.com"
const TARGET = "https://magaza.example.com/urun/bicak?utm_campaign=kis"

/**
 * docs/27 M5: the pixel and the redirect count on the counter a message
 * names; distinct opens by slot; a person-level row only with the
 * setting and the recipient's `email_tracking` consent; erasure and
 * pruning remove the rows, the counts stay. A message's repeated mark
 * counts once a minute; an expired one counts nothing.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    const metrics = () => getContainer().resolve<EmailMetricsModuleService>(EMAIL_METRICS_MODULE)
    const messaging = () => getContainer().resolve<MessagingModuleService>(MESSAGING_MODULE)
    const settings = () =>
      getContainer().resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
    const key = "campaign:camp_01M5TEST"
    const target = { key, source: "campaign" as const, ref: "camp_01M5TEST", period: null }
    const hash = () => messaging().recipientOf("email", ADDRESS)?.hash ?? ""

    const live = () => Math.floor(Date.now() / 1000) + 3600
    const PAST = Math.floor(Date.now() / 1000) - 60
    const open = (nonce: string, person: string | null = null, exp = live()) =>
      settle(
        http.get(
          `${OPEN_PATH}?${new URLSearchParams({ t: signMark("open", { key, nonce, person, exp }) }).toString()}`,
          NO_FOLLOW
        )
      )
    const click = (nonce: string, url: string, signedFor = url, exp = live()) =>
      settle(
        http.get(
          `${CLICK_PATH}?${new URLSearchParams({
            t: signMark("click", { key, nonce, person: null, exp }, signedFor),
            u: url,
          }).toString()}`,
          NO_FOLLOW
        )
      )
    const counter = async () => (await metrics().metricsOf([key]))[0]

    it("counts opens on the message's counter, the same message once among the distinct", async () => {
      await metrics().countSent(target)
      await metrics().countSent(target)
      const pixel = await open("aaaaaaaaaaaaaaaa")
      expect(pixel.status).toBe(200)
      expect(String(pixel.headers["content-type"])).toContain("image/gif")
      expect(String(pixel.headers["cache-control"])).toContain("no-store")
      // The same message again within the minute: not counted again
      await open("aaaaaaaaaaaaaaaa")
      await open("bbbbbbbbbbbbbbbb")
      expect(await counter()).toMatchObject({ sent: 2, opens: 2, open_marks: 2 })
      // A forged mark and an expired one: the same pixel, nothing counted
      const forged = await settle(http.get(`${OPEN_PATH}?t=forged`, NO_FOLLOW))
      expect(forged.status).toBe(200)
      const expired = await open("gggggggggggggggg", null, PAST)
      expect(expired.status).toBe(200)
      expect(await counter()).toMatchObject({ opens: 2, open_marks: 2 })
    })

    it("leads a click only where it was signed for, and counts it", async () => {
      const ok = await click("cccccccccccccccc", TARGET)
      expect(ok.status).toBe(302)
      expect(ok.headers["location"]).toBe(TARGET)
      const elsewhere = await click("cccccccccccccccc", "https://evil.example/", TARGET)
      expect(elsewhere.status).toBe(400)
      expect(elsewhere.headers["location"]).toBeUndefined()
      // An expired mark still leads on, uncounted
      const old = await click("hhhhhhhhhhhhhhhh", TARGET, TARGET, PAST)
      expect(old.status).toBe(302)
      expect(old.headers["location"]).toBe(TARGET)
      expect(await counter()).toMatchObject({ clicks: 1, click_marks: 1 })
    })

    it("writes a person-level row only with the setting on and the consent given", async () => {
      const person = hash()
      await open("dddddddddddddd01", person)
      expect(await metrics().listEmailEngagements({ recipient_hash: person })).toHaveLength(0)

      await settings().saveSection("marketing", { email_person_tracking: true }, null)
      await open("dddddddddddddd02", person)
      expect(await metrics().listEmailEngagements({ recipient_hash: person })).toHaveLength(0)

      await messaging().recordConsent({
        channel: "email_tracking",
        address: ADDRESS,
        status: "granted",
        source: "panel",
        evidence: { note: "Mağazada yazılı izin verdi" },
      })
      const [consent] = await messaging().listMessageConsents({
        channel: "email_tracking",
        recipient_hash: person,
      })
      // İYS never hears of measurement consent
      expect(consent?.iys_status).toBe("not_required")
      await open("dddddddddddddd03", person)
      await open("dddddddddddddd04", person)
      const [row] = await metrics().listEmailEngagements({ recipient_hash: person })
      expect(row).toMatchObject({ metric_key: key, kind: "open", count: 2 })

      // Erasure removes the row and withdraws the consent; the counter keeps its numbers
      expect(await eraseEngagements(getContainer(), [ADDRESS])).toBe(1)
      expect(await metrics().listEmailEngagements({ recipient_hash: person })).toHaveLength(0)
      const [withdrawn] = await messaging().listMessageConsents({
        channel: "email_tracking",
        recipient_hash: person,
      })
      expect(withdrawn?.status).toBe("revoked")
      // A mark naming them in a message already sent counts only on the counter
      const before = (await counter())?.opens ?? 0
      await open("dddddddddddddd05", person)
      expect((await counter())?.opens).toBe(before + 1)
      expect(await metrics().listEmailEngagements({ recipient_hash: person })).toHaveLength(0)
      await settings().saveSection("marketing", { email_person_tracking: false }, null)
    })

    it("prunes person-level rows and old slots, never the counters", async () => {
      await metrics().noteEngagement({
        metric_key: key,
        recipient_hash: "e".repeat(64),
        kind: "click",
      })
      const future = new Date(Date.now() + 60_000)
      const removed = await metrics().prune(future, future)
      expect(removed.engagements).toBeGreaterThanOrEqual(1)
      expect(removed.marks).toBeGreaterThanOrEqual(3)
      // Two plain messages and the five named ones opened; one clicked
      expect(await counter()).toMatchObject({ sent: 2, open_marks: 7, click_marks: 1 })
    })

    it("stops counting when the shop turns measurement off", async () => {
      const before = (await counter())?.opens ?? 0
      await settings().saveSection("marketing", { email_measure_enabled: false }, null)
      await open("ffffffffffffffff")
      expect((await counter())?.opens).toBe(before)
      await settings().saveSection("marketing", { email_measure_enabled: true }, null)
    })
  },
})
