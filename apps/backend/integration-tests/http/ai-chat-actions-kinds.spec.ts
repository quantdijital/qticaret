import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { fakeSecret } from "@qticaret/testing"
import { resetAiBreakers } from "../../src/lib/ai/breaker"
import { fakeTextConnector } from "../../src/lib/ai/connectors/fake"
import { AUDIT_LOG_MODULE } from "../../src/modules/audit-log"
import type AuditLogModuleService from "../../src/modules/audit-log/service"
import { CONTENT_DRAFTS_MODULE } from "../../src/modules/content-drafts"
import type ContentDraftsModuleService from "../../src/modules/content-drafts/service"
import { PLATFORM_SETTINGS_MODULE } from "../../src/modules/platform-settings"
import { AI_ASSISTANT, MARKETING_CAMPAIGNS } from "../../src/modules/platform-settings/features"
import type PlatformSettingsModuleService from "../../src/modules/platform-settings/service"
import { createAdminUser } from "../helpers/admin"
import { aiProduct, connectFake, pushPlan } from "../helpers/ai"
import { chatClient } from "../helpers/ai-chat"
import { managedForThisFile } from "../helpers/control-plane"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"

jest.setTimeout(240 * 1000)

// A search title that keeps to the gate: the product's own words, within the length
const TITLE = "Keten Gömlek Yazlık, Nefes Alan Kumaş ve Rahat Kesim"
const HAND = "Elle Yazılmış Keten Gömlek Başlığı, Değişmemeli"

interface Seo {
  seo_title: string | null
  seo_description: string | null
}

/**
 * adr/0093 Ek 2026-12-06: the chat's new kinds end to end on the fake
 * service. `seo.fill_missing` asks no model on the card, writes only the
 * empty fields once approved (one filled meanwhile is left), skips the rest
 * when the credits run out, and its undo empties only its own texts.
 * `campaigns.create_draft` keeps a draft that is never sent. A role the
 * panel would refuse gets no card.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    const chat = chatClient(http)
    // Plainly fake, fresh per run (docs/04)
    const key = `test-key-${fakeSecret()}`
    let owner: { headers: Record<string, string>; userId: string }
    const settings = () =>
      getContainer().resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)

    const seoOf = async (id: string): Promise<Seo> =>
      (await settle(http.get<{ seo: Seo }>(`/admin/seo/product/${id}`, { headers: owner.headers })))
        .data.seo
    const setTitle = (id: string, title: string) =>
      settle(http.put(`/admin/seo/product/${id}`, { seo_title: title }, { headers: owner.headers }))

    /** The fake text service: the title for every ask; the asks it got. */
    function answering(): number[] {
      const asks: number[] = []
      jest.spyOn(fakeTextConnector, "complete").mockImplementation(() => {
        asks.push(Date.now())
        return Promise.resolve({
          text: [TITLE, TITLE].join("\n"),
          usage: { inputTokens: 10, outputTokens: 10 },
        })
      })
      return asks
    }

    managedForThisFile()

    beforeEach(async () => {
      resetAiBreakers()
      await pushPlan(http, true)
      owner = await createAdminUser(http, getContainer())
      await settings().setFeature(AI_ASSISTANT, true, null)
      await connectFake(http, owner.headers, key)
    })

    afterEach(() => {
      jest.restoreAllMocks()
    })

    describe("seo.fill_missing", () => {
      it("asks nothing on the card, writes the empty fields once approved, and undoes only its own", async () => {
        const a = await aiProduct(getContainer())
        const b = await aiProduct(getContainer())
        const c = await aiProduct(getContainer())
        // c is filled already: it is never on the card
        expect((await setTitle(c, HAND)).status).toBe(200)
        const asks = answering()

        const card = await chat.proposed(owner.headers, "seo.fill_missing", {
          entity_type: "product",
          ids: [a, b, c],
          fields: ["seo_title"],
        })

        expect(asks).toHaveLength(0)
        expect(card.table?.total_rows).toBe(2)
        expect(card.warnings.map((each) => each.code)).toEqual(
          expect.arrayContaining(["ai_credits", "empty_only"])
        )
        expect((await seoOf(a)).seo_title).toBeNull()

        // b filled by hand between the card and the click: it is not written over
        expect((await setTitle(b, HAND)).status).toBe(200)
        const confirmed = await chat.click(card.action_id, "confirm", owner.headers)

        expect(confirmed.status).toBe(200)
        expect(confirmed.data.action).toMatchObject({ status: "done", result: { changed: 1 } })
        expect((await seoOf(a)).seo_title).toBe(TITLE)
        expect((await seoOf(b)).seo_title).toBe(HAND)
        expect((await seoOf(c)).seo_title).toBe(HAND)
        // The result card lists what was written, record by record (PR #701 review O2)
        expect(confirmed.data.action.result?.lines).toEqual([
          expect.objectContaining({ text: TITLE }),
        ])
        expect(confirmed.data.action.result?.lines_total).toBe(1)
        const written = await settle(
          http.get<{ rows: { text: string }[]; count: number }>(
            `/admin/ai/chat/actions/${card.action_id}/rows?part=result`,
            { headers: owner.headers }
          )
        )
        expect(written.data).toMatchObject({ count: 1, rows: [{ text: TITLE }] })
        const entries = await getContainer()
          .resolve<AuditLogModuleService>(AUDIT_LOG_MODULE)
          .listAuditEntries({ resource_type: "ai_chat_action", resource_id: card.action_id })
        expect(entries[0]?.changes).toMatchObject({ via: "assistant", op: "confirm" })

        const undone = await chat.click(card.action_id, "undo", owner.headers)

        expect(undone.status).toBe(200)
        expect(undone.data.action.status).toBe("undone")
        expect((await seoOf(a)).seo_title).toBeNull()
        expect((await seoOf(b)).seo_title).toBe(HAND)
      })

      it("skips the rest when the month's credits run out, and says why when none was written", async () => {
        const ids = [
          await aiProduct(getContainer()),
          await aiProduct(getContainer()),
          await aiProduct(getContainer()),
        ]
        answering()
        const card = await chat.proposed(owner.headers, "seo.fill_missing", {
          entity_type: "product",
          ids,
          fields: ["seo_title"],
        })
        // A second card made now: once the month is used up no chat turn is answered either
        const again = await chat.proposed(owner.headers, "seo.fill_missing", {
          entity_type: "product",
          ids,
          fields: ["seo_title"],
        })
        const drafts = getContainer().resolve<ContentDraftsModuleService>(CONTENT_DRAFTS_MODULE)
        // One ask left this month
        await pushPlan(http, true, { llm_credits_per_month: (await drafts.usedThisMonth()) + 1 })

        const confirmed = await chat.click(card.action_id, "confirm", owner.headers)

        expect(confirmed.status).toBe(200)
        expect(confirmed.data.action).toMatchObject({
          status: "done",
          result: { changed: 1, failed: 2 },
        })
        const titles = await Promise.all(ids.map(async (id) => (await seoOf(id)).seo_title))
        expect(titles.filter((title) => title === TITLE)).toHaveLength(1)

        // None left: nothing written, and the card names the AI quota
        await pushPlan(http, true, { llm_credits_per_month: await drafts.usedThisMonth() })
        const refused = await chat.click(again.action_id, "confirm", owner.headers)

        expect(refused.data.action.status).toBe("failed")
        expect(refused.data.action.error?.code).toBe("ai.action_ai_quota")
      })

      it("is refused to a role the panel would refuse: no card, nothing asked", async () => {
        const id = await aiProduct(getContainer())
        const asks = answering()
        const operations = await createAdminUser(http, getContainer(), "operations")

        const { card, requests } = await chat.propose(operations.headers, "seo.fill_missing", {
          entity_type: "product",
          ids: [id],
        })

        expect(card).toBeUndefined()
        expect(JSON.stringify(requests[1]?.messages)).toContain("not_allowed_for_role")
        expect(asks).toHaveLength(0)
        expect((await seoOf(id)).seo_title).toBeNull()
      })
    })

    describe("campaigns.create_draft", () => {
      beforeEach(async () => {
        await settings().setFeature(MARKETING_CAMPAIGNS, true, null)
      })

      it("keeps a draft that is never sent, opens it, and takes it back while untouched", async () => {
        const card = await chat.proposed(owner.headers, "campaigns.create_draft", {
          channel: "email",
          name: "Yaz indirimi duyurusu",
          subject: "Yaz indirimi başladı",
          paragraphs: ["Keten gömleklerde yaz indirimi başladı.", "Stoklar sınırlı."],
        })

        expect(card.warnings.map((each) => each.code)).toEqual(
          expect.arrayContaining(["never_sent", "no_audience"])
        )
        const confirmed = await chat.click(card.action_id, "confirm", owner.headers)

        expect(confirmed.data.action).toMatchObject({
          status: "done",
          target: { type: "campaign" },
        })
        const id = confirmed.data.action.target?.id ?? ""
        const campaign = await settle(
          http.get<{ campaign: { status: string; counts: { sent: number } } }>(
            `/admin/bulk-messages/${id}`,
            { headers: owner.headers }
          )
        )
        expect(campaign.data.campaign).toMatchObject({ status: "draft", counts: { sent: 0 } })

        const undone = await chat.click(card.action_id, "undo", owner.headers)

        expect(undone.data.action.status).toBe("undone")
        expect(
          (await settle(http.get(`/admin/bulk-messages/${id}`, { headers: owner.headers }))).status
        ).toBe(404)
      })

      it("prepares nothing while the shop has campaigns off", async () => {
        await settings().setFeature(MARKETING_CAMPAIGNS, false, null)

        const { card, requests } = await chat.propose(owner.headers, "campaigns.create_draft", {
          channel: "email",
          name: "Kapalı özellik",
          subject: "Deneme",
          paragraphs: ["Deneme."],
        })

        expect(card).toBeUndefined()
        expect(JSON.stringify(requests[1]?.messages)).toContain("feature_off")
      })
    })
  },
})
