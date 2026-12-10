import type { Knex } from "@medusajs/framework/mikro-orm/knex"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { fakeSecret } from "@qticaret/testing"
import { resetAiBreakers } from "../../src/lib/ai/breaker"
import { PLATFORM_SETTINGS_MODULE } from "../../src/modules/platform-settings"
import { AI_ASSISTANT } from "../../src/modules/platform-settings/features"
import type PlatformSettingsModuleService from "../../src/modules/platform-settings/service"
import { runDueActions } from "../../src/workflows/ai/chat-actions/scheduler"
import { createAdminUser } from "../helpers/admin"
import { connectFake, pushPlan } from "../helpers/ai"
import { chatClient } from "../helpers/ai-chat"
import { managedForThisFile } from "../helpers/control-plane"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { setPlanStatus } from "../helpers/plan-limits"

jest.setTimeout(240 * 1000)

interface MenuLink {
  id: string
  kind: string
  target: string | null
  label: string | null
  children: MenuLink[]
}

interface Menu {
  id: string
  title: string
  location: string
  items: MenuLink[]
}

interface Entry {
  id: string
  title: string
  status: string
  excerpt: string | null
  body: unknown
}

const HOUR = 60 * 60_000

/**
 * adr/0093 Ek 2026-12-06: `menus.edit` and `content.update_draft` end to
 * end, and the plan guard on the chat's planned runs (adr/0061 §5.5): a
 * shop restricted after the approval runs nothing forward, but a planned
 * return is still made.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    const chat = chatClient(http)
    // Plainly fake, fresh per run (docs/04)
    const key = `test-key-${fakeSecret()}`
    let owner: { headers: Record<string, string>; userId: string }
    let menuId: string
    const settings = () =>
      getContainer().resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)

    const mainMenu = async (): Promise<Menu | undefined> =>
      (
        await settle(
          http.get<{ menus: Menu[] }>("/admin/storefront-menus", { headers: owner.headers })
        )
      ).data.menus.find((menu) => menu.id === menuId)
    const targets = async () => (await mainMenu())?.items.map((item) => item.target) ?? []

    const entry = async (id: string): Promise<Entry> =>
      (await settle(http.get<{ entry: Entry }>(`/admin/content/${id}`, { headers: owner.headers })))
        .data.entry
    const page = async (
      title: string,
      status: "draft" | "published",
      kind: "page" | "post" = "page"
    ) =>
      (
        await settle(
          http.post<{ entry: Entry }>(
            "/admin/content",
            { kind, title, status },
            { headers: owner.headers }
          )
        )
      ).data.entry

    /** The clock moved on: the plan's (or its return's) time has come. */
    const dueNow = (id: string, column: "run_at" | "revert_at") =>
      getContainer()
        .resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION)
        .raw(`UPDATE ai_chat_action SET ${column} = now() - interval '1 minute' WHERE id = ?`, [id])

    /** The shop's status set, and its one-second cache let go. */
    async function planStatus(status: "active" | "restricted"): Promise<void> {
      await setPlanStatus(getContainer(), status)
      await new Promise((resolve) => setTimeout(resolve, 1_100))
    }

    const addCart = { op: "add", link: { kind: "system", target: "cart" }, label: "Sepetim" }

    managedForThisFile()

    beforeEach(async () => {
      resetAiBreakers()
      await pushPlan(http, true)
      owner = await createAdminUser(http, getContainer())
      await settings().setFeature(AI_ASSISTANT, true, null)
      await connectFake(http, owner.headers, key)
      const made = await settle(
        http.post<{ menu: { id: string } }>(
          "/admin/storefront-menus",
          {
            title: "Ana menü",
            location: "main",
            items: [{ link: { kind: "system", target: "home", label: null }, children: [] }],
          },
          { headers: owner.headers }
        )
      )
      expect(made.status).toBe(201)
      menuId = made.data.menu.id
    })

    afterEach(() => {
      jest.restoreAllMocks()
    })

    describe("menus.edit", () => {
      it("changes nothing on the card; the click adds the link, and undo puts the menu back", async () => {
        const card = await chat.proposed(owner.headers, "menus.edit", {
          menu: "main",
          ops: [addCart],
        })
        expect(await targets()).toEqual(["home"])

        const confirmed = await chat.click(card.action_id, "confirm", owner.headers)

        expect(confirmed.data.action).toMatchObject({ status: "done", result: { changed: 1 } })
        expect(await targets()).toEqual(["home", "cart"])

        const undone = await chat.click(card.action_id, "undo", owner.headers)

        expect(undone.data.action.status).toBe("undone")
        expect(await targets()).toEqual(["home"])
      })

      it("shows an external address in full and asks a second time; never a script address (PR #701 C1)", async () => {
        const url = "https://kotu-site.example/kampanyalar"
        const card = await chat.proposed(owner.headers, "menus.edit", {
          menu: "main",
          ops: [{ op: "add", link: { kind: "url", url }, label: "Kampanyalar" }],
        })

        expect(card.external_link).toEqual({ host: "kotu-site.example" })
        expect(card.second_confirm?.text).toContain("kotu-site.example")
        expect(card.warnings.map((each) => each.code)).toContain("external_link")
        expect(card.table?.rows[0]?.["target"]).toContain(url)
        expect(card.body).toContain(url)
        expect(await targets()).toEqual(["home"])

        // The second question is the server's to ask too: a click without its answer runs nothing
        const once = await chat.click(card.action_id, "confirm", owner.headers)
        expect(once.status).toBe(409)
        expect((once.data as unknown as { message: string }).message).toBe(
          "ai.action_second_confirm_required"
        )
        expect(await targets()).toEqual(["home"])
        // Only the answer itself: any other field is refused
        const odd = await chat.click(card.action_id, "confirm", owner.headers, {
          confirm_twice: "yes",
        })
        expect(odd.status).toBe(400)

        // What runs is the address the card showed, nothing else
        const twice = await chat.click(card.action_id, "confirm", owner.headers, {
          confirm_twice: true,
        })
        expect(twice.status).toBe(200)
        const added = (await mainMenu())?.items[1] as (MenuLink & { url?: string }) | undefined
        expect(added).toMatchObject({ kind: "url", url, label: "Kampanyalar" })

        const { card: none, requests } = await chat.propose(owner.headers, "menus.edit", {
          menu: "main",
          ops: [{ op: "add", link: { kind: "url", url: "javascript:alert(1)" }, label: "X" }],
        })
        expect(none).toBeUndefined()
        expect(JSON.stringify(requests[1]?.messages)).toContain("address_invalid")
      })

      it("asks the second answer again on Şimdi uygula of a planned off-shop link (PR #701 follow-up)", async () => {
        const url = "https://kotu-site.example/kis"
        const later = await chat.proposed(
          owner.headers,
          "menus.edit",
          { menu: "main", ops: [{ op: "add", link: { kind: "url", url }, label: "Kış" }] },
          { run_at: new Date(Date.now() + HOUR).toISOString() }
        )
        expect(later.second_confirm).not.toBeNull()
        expect((await chat.click(later.action_id, "confirm", owner.headers)).status).toBe(409)
        const planned = await chat.click(later.action_id, "confirm", owner.headers, {
          confirm_twice: true,
        })
        expect(planned.data.action.status).toBe("scheduled")

        const bare = await chat.click(later.action_id, "run-now", owner.headers)
        expect(bare.status).toBe(409)
        expect(await targets()).toEqual(["home"])
        const now = await chat.click(later.action_id, "run-now", owner.headers, {
          confirm_twice: true,
        })
        expect(now.status).toBe(200)
        expect(now.data.action.status).toBe("done")
      })

      it("runs no planned change once the shop is restricted, but still makes a planned return", async () => {
        const later = await chat.proposed(
          owner.headers,
          "menus.edit",
          { menu: "main", ops: [addCart] },
          { run_at: new Date(Date.now() + HOUR).toISOString() }
        )
        expect((await chat.click(later.action_id, "confirm", owner.headers)).status).toBe(200)
        const home = (await mainMenu())?.items[0]?.id ?? ""
        const back = await chat.proposed(
          owner.headers,
          "menus.edit",
          { menu: "main", ops: [{ op: "rename", item: home, label: "Anasayfa" }] },
          { revert_at: new Date(Date.now() + HOUR).toISOString() }
        )
        expect(
          (await chat.click(back.action_id, "confirm", owner.headers)).data.action.status
        ).toBe("done")
        expect((await mainMenu())?.items[0]?.label).toBe("Anasayfa")

        await planStatus("restricted")
        await dueNow(later.action_id, "run_at")
        await dueNow(back.action_id, "revert_at")
        const ran = await runDueActions(getContainer())
        await planStatus("active")

        expect(ran.reverted).toEqual([back.action_id])
        expect(await targets()).toEqual(["home"])
        expect((await mainMenu())?.items[0]?.label).toBeNull()
        const failed = await chat.read(later.action_id, owner.headers)
        expect(failed.data.action).toMatchObject({
          status: "failed",
          error: { code: "plan.restricted" },
        })
      })
    })

    describe("content.update_draft", () => {
      it("renames a draft page on the click (its text is the editor's) and undoes it", async () => {
        const draft = await page("Hakkımızda", "draft")

        const card = await chat.proposed(owner.headers, "content.update_draft", {
          kind: "page",
          entry: draft.id,
          title: "Hakkımızda: Atölyemiz",
          excerpt: "Atölyemizi tanıyın.",
        })
        expect((await entry(draft.id)).title).toBe("Hakkımızda")

        const confirmed = await chat.click(card.action_id, "confirm", owner.headers)

        expect(confirmed.data.action).toMatchObject({
          status: "done",
          target: { type: "content", id: draft.id },
        })
        expect(await entry(draft.id)).toMatchObject({
          title: "Hakkımızda: Atölyemiz",
          status: "draft",
          excerpt: "Atölyemizi tanıyın.",
        })

        const undone = await chat.click(card.action_id, "undo", owner.headers)

        expect(undone.data.action.status).toBe("undone")
        expect((await entry(draft.id)).title).toBe("Hakkımızda")
      })

      it("rewrites a draft post's text on the click and undoes it", async () => {
        const post = await page("Bıçak bakımı", "draft", "post")

        const card = await chat.proposed(owner.headers, "content.update_draft", {
          kind: "post",
          entry: post.id,
          paragraphs: ["Bıçağı kuru ve temiz tutun.", "Bilemeyi ayda bir yapın."],
        })
        const confirmed = await chat.click(card.action_id, "confirm", owner.headers)

        expect(confirmed.data.action.status).toBe("done")
        expect(JSON.stringify((await entry(post.id)).body)).toContain("Bilemeyi ayda bir yapın.")

        const undone = await chat.click(card.action_id, "undo", owner.headers)

        expect(undone.data.action.status).toBe("undone")
        expect(JSON.stringify((await entry(post.id)).body)).not.toContain("Bilemeyi")
      })

      it("prepares nothing for a published page", async () => {
        const live = await page("İletişim", "published")

        const { card, requests } = await chat.propose(owner.headers, "content.update_draft", {
          kind: "page",
          entry: live.id,
          title: "Bize ulaşın",
        })

        expect(card).toBeUndefined()
        expect(JSON.stringify(requests[1]?.messages)).toContain("entry_published")
        expect((await entry(live.id)).status).toBe("published")
      })
    })
  },
})
