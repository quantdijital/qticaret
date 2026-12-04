import type { Knex } from "@medusajs/framework/mikro-orm/knex"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { fakeSecret } from "@qticaret/testing"
import { resetAiBreakers } from "../../src/lib/ai/breaker"
import { fakeToolConnector } from "../../src/lib/ai/connectors/fake-tools"
import type { ConverseResult } from "../../src/lib/ai/connectors/types"
import { AUDIT_LOG_MODULE } from "../../src/modules/audit-log"
import type AuditLogModuleService from "../../src/modules/audit-log/service"
import { PLATFORM_SETTINGS_MODULE } from "../../src/modules/platform-settings"
import { AI_ASSISTANT } from "../../src/modules/platform-settings/features"
import type PlatformSettingsModuleService from "../../src/modules/platform-settings/service"
import { STAFF_ROLES_MODULE } from "../../src/modules/staff-roles"
import type StaffRolesModuleService from "../../src/modules/staff-roles/service"
import { runDueActions } from "../../src/workflows/ai/chat-actions/scheduler"
import { removeStaffMemberWorkflow } from "../../src/workflows/staff/remove-member"
import { createAdminUser } from "../helpers/admin"
import { connectFake, pushPlan } from "../helpers/ai"
import { managedForThisFile } from "../helpers/control-plane"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { stockShop, stockedProduct } from "../helpers/stock"

jest.setTimeout(240 * 1000)

interface ActionCard {
  type: "action"
  action_id: string
  status: string
  schedule: { run_at: string | null; revert_at: string | null; text: string } | null
  can_run_now: boolean
  can_cancel_revert: boolean
  error: { code: string } | null
  ran_by?: "person" | "scheduler"
}

interface Turn {
  message: { blocks: ({ type: string } | ActionCard)[] }
}

interface Click {
  action: ActionCard
  message: { blocks: { type: string; text?: string }[] } | null
}

interface Planned {
  scope: "all" | "own"
  actions: {
    action_id: string
    status: string
    mine: boolean
    by: string | null
    conversation_id: string | null
    can_cancel: boolean
    can_run_now: boolean
  }[]
}

interface Who {
  headers: Record<string, string>
  userId: string
}

const USAGE = { inputTokens: 10, outputTokens: 5 }
const call = (name: string, args: Record<string, unknown>): ConverseResult => ({
  toolCalls: [{ id: "c1", name, arguments: JSON.stringify(args) }],
  usage: USAGE,
})

/**
 * adr/0093 Ek "Planlı eylemler" end to end on the fake service: approving
 * a planned card changes nothing; the minute job makes the change at its
 * time on the approver's behalf (their role read again), tells them alone
 * and puts it back at the planned return; a plan cancelled, or an
 * approver no longer allowed, never runs; another staff member neither
 * runs nor sees it, a manager lists and may cancel it.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    const key = `test-key-${fakeSecret()}`
    let owner: Who
    let productId: string
    const settings = () =>
      getContainer().resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
    const roles = () => getContainer().resolve<StaffRolesModuleService>(STAFF_ROLES_MODULE)
    const click = (id: string, op: string, headers = owner.headers) =>
      settle(http.post<Click>(`/admin/ai/chat/actions/${id}/${op}`, {}, { headers }))
    const planned = (headers: Record<string, string>) =>
      settle(http.get<Planned>("/admin/ai/chat/scheduled", { headers }))

    async function priceOf(id: string): Promise<number | undefined> {
      const { data } = await getContainer()
        .resolve(ContainerRegistrationKeys.QUERY)
        .graph({
          entity: "product",
          fields: ["variants.prices.amount", "variants.prices.currency_code"],
          filters: { id },
        })
      const product = data[0] as
        { variants: { prices: { amount: number | string; currency_code: string }[] }[] } | undefined
      const price = product?.variants[0]?.prices.find((each) => each.currency_code === "try")
      return price === undefined ? undefined : Number(price.amount)
    }

    /** "Run it in an hour, put it back tomorrow": the card, approved, waiting. */
    async function planRise(revert = true, headers = owner.headers): Promise<ActionCard> {
      const steps = [
        () =>
          call("propose_action", {
            kind: "products.update_prices",
            params: {
              target: { product_ids: [productId] },
              change: { mode: "percent", value: 10 },
            },
            run_at: new Date(Date.now() + 60 * 60_000).toISOString(),
            ...(revert ? { revert_at: new Date(Date.now() + 24 * 60 * 60_000).toISOString() } : {}),
          }),
        (): ConverseResult => ({
          text: "Onaylarsanız fiyat bir saat sonra artacak.",
          usage: USAGE,
        }),
      ]
      let index = 0
      jest.spyOn(fakeToolConnector, "converse").mockImplementation(() => {
        const step = steps[index] ?? (() => ({ text: "Tamam.", usage: USAGE }))
        index += 1
        return Promise.resolve(step())
      })
      const answer = await settle(
        http.post<Turn>(
          "/admin/ai/chat/turns",
          { message: "bir saat sonra %10 zam yap, yarın geri al" },
          { headers }
        )
      )
      expect(answer.status).toBe(200)
      const card = answer.data.message.blocks.find(
        (block): block is ActionCard => block.type === "action"
      )
      if (card === undefined) {
        throw new Error("no action card in the reply")
      }
      expect(card.status).toBe("proposed")
      expect(card.schedule?.text).toContain("uygulanacak")
      const approved = await click(card.action_id, "confirm", headers)
      expect(approved.status).toBe(200)
      return approved.data.action
    }

    /** The clock moved on: the plan's (or its return's) time has come. */
    const dueNow = (id: string, column: "run_at" | "revert_at") =>
      getContainer()
        .resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION)
        .raw(`UPDATE ai_chat_action SET ${column} = now() - interval '1 minute' WHERE id = ?`, [id])

    const alertsFor = (receiver: string, trigger: string) =>
      getContainer()
        .resolve(Modules.NOTIFICATION)
        .listNotifications({ receiver_id: receiver, trigger_type: trigger })

    /** The action ids named on one's alerts page (the bell's feed). */
    const alertIds = async (headers: Record<string, string>) =>
      (
        await settle(
          http.get<{ notifications: { data: { action_id?: unknown } | null }[] }>("/admin/alerts", {
            headers,
          })
        )
      ).data.notifications.map((row) => row.data?.action_id)

    const read = (id: string, headers = owner.headers) =>
      settle(http.get<{ action: ActionCard }>(`/admin/ai/chat/actions/${id}`, { headers }))

    managedForThisFile()

    beforeEach(async () => {
      resetAiBreakers()
      await pushPlan(http, true)
      owner = await createAdminUser(http, getContainer())
      await settings().setFeature(AI_ASSISTANT, true, null)
      await connectFake(http, owner.headers, key)
      const shop = await stockShop(getContainer())
      productId = (
        await stockedProduct(getContainer(), shop, `plan-${fakeSecret().slice(0, 8)}`, 10, 100)
      ).productId
    })

    afterEach(() => {
      jest.restoreAllMocks()
    })

    it("approves without changing; runs at its time, tells the approver, puts it back", async () => {
      const card = await planRise()
      expect(card).toMatchObject({ status: "scheduled", can_run_now: true })
      expect(await priceOf(productId)).toBe(100)
      // Not yet due: the job leaves it
      expect((await runDueActions(getContainer())).ran).toEqual([])

      await dueNow(card.action_id, "run_at")
      const run = await runDueActions(getContainer())
      expect(run.ran).toEqual([card.action_id])
      expect(await priceOf(productId)).toBe(110)
      expect((await read(card.action_id)).data.action).toMatchObject({
        status: "done",
        can_cancel_revert: true,
        ran_by: "scheduler",
      })
      expect(await alertsFor(owner.userId, "ai.action_ran")).toHaveLength(1)
      // The approver's bell has it; another admin's does not
      const admin = await createAdminUser(http, getContainer(), "admin")
      expect(await alertIds(owner.headers)).toContain(card.action_id)
      expect(await alertIds(admin.headers)).not.toContain(card.action_id)
      const entries = await getContainer()
        .resolve<AuditLogModuleService>(AUDIT_LOG_MODULE)
        .listAuditEntries({ resource_type: "ai_chat_action", resource_id: card.action_id })
      expect(entries.map((entry) => entry.changes)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ op: "schedule", status: "scheduled" }),
          expect.objectContaining({ op: "run", status: "done", executed_by: "scheduler" }),
        ])
      )
      // The job again: nothing runs twice
      expect((await runDueActions(getContainer())).ran).toEqual([])

      await dueNow(card.action_id, "revert_at")
      expect((await runDueActions(getContainer())).reverted).toEqual([card.action_id])
      expect(await priceOf(productId)).toBe(100)
      expect((await read(card.action_id)).data.action.status).toBe("undone")
      expect(await alertsFor(owner.userId, "ai.action_reverted")).toHaveLength(1)
    })

    it("never runs a plan cancelled before its time", async () => {
      const card = await planRise(false)

      const cancelled = await click(card.action_id, "cancel")
      expect(cancelled.data.action.status).toBe("cancelled")
      await dueNow(card.action_id, "run_at")

      expect((await runDueActions(getContainer())).ran).toEqual([])
      expect(await priceOf(productId)).toBe(100)
    })

    it("runs nothing when the approver's role no longer allows it, and says why", async () => {
      const card = await planRise(false)
      // A shop keeps an owner: a second one lets the approver's role be taken away
      await createAdminUser(http, getContainer(), "owner")
      await roles().setRole(owner.userId, "readonly", null)
      await dueNow(card.action_id, "run_at")

      await runDueActions(getContainer())

      expect(await priceOf(productId)).toBe(100)
      await roles().setRole(owner.userId, "owner", null)
      expect((await read(card.action_id)).data.action).toMatchObject({
        status: "failed",
        error: { code: "ai.action_forbidden_at_run" },
      })
      expect(await alertsFor(owner.userId, "ai.action_failed")).toHaveLength(1)
    })

    it("is not another's to run or see; a manager lists and may cancel it, others see their own", async () => {
      const card = await planRise(false)
      const admin = await createAdminUser(http, getContainer(), "admin")
      const ops = await createAdminUser(http, getContainer(), "operations")

      expect((await click(card.action_id, "run-now", admin.headers)).status).toBe(404)
      expect((await read(card.action_id, admin.headers)).status).toBe(404)

      const own = await planned(owner.headers)
      expect(own.data.actions[0]).toMatchObject({
        action_id: card.action_id,
        mine: true,
        can_run_now: true,
      })
      expect(own.data.actions[0]?.conversation_id).not.toBeNull()
      const shop = await planned(admin.headers)
      expect(shop.data.scope).toBe("all")
      expect(shop.data.actions[0]).toMatchObject({
        action_id: card.action_id,
        mine: false,
        conversation_id: null,
        can_cancel: true,
        can_run_now: false,
      })
      expect(shop.data.actions[0]?.by).not.toBeNull()
      const theirs = await planned(ops.headers)
      expect(theirs.data).toEqual({ scope: "own", actions: [] })
      expect((await click(card.action_id, "cancel", ops.headers)).status).toBe(404)

      const cancelled = await click(card.action_id, "cancel", admin.headers)
      expect(cancelled.status).toBe(200)
      expect(cancelled.data.message).toBeNull()
      expect((await read(card.action_id)).data.action.status).toBe("cancelled")
    })

    it("runs one's own plan now on request", async () => {
      const card = await planRise(false)

      const now = await click(card.action_id, "run-now")

      expect(now.status).toBe(200)
      expect(now.data.action.status).toBe("done")
      // The card says the person made it, not the job (browser walk 2026-12-04)
      expect(now.data.action.ran_by).toBe("person")
      expect((await read(card.action_id)).data.action.ran_by).toBe("person")
      expect(await priceOf(productId)).toBe(110)
      expect((await click(card.action_id, "run-now")).status).toBe(409)
    })

    it("keeps a conversation with a plan ahead from being deleted (PR #697 review C1)", async () => {
      const card = await planRise(false)
      const conversation = (await planned(owner.headers)).data.actions[0]?.conversation_id ?? ""
      expect(conversation).not.toBe("")
      const remove = () =>
        settle(
          http.delete(`/admin/ai/chat/conversations/${conversation}`, { headers: owner.headers })
        )

      expect((await remove()).status).toBe(409)
      await click(card.action_id, "cancel")
      expect((await remove()).status).toBe(200)
    })

    it("keeps a conversation whose plan is running from being deleted (PR #697 review Y1)", async () => {
      const card = await planRise(false)
      const conversation = (await planned(owner.headers)).data.actions[0]?.conversation_id ?? ""
      const pg = getContainer().resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION)
      // The job took it and is writing: its row takes the undo and the planned return
      await pg.raw(
        `UPDATE ai_chat_action SET status = 'confirmed', updated_at = now() WHERE id = ?`,
        [card.action_id]
      )

      const removed = await settle(
        http.delete(`/admin/ai/chat/conversations/${conversation}`, { headers: owner.headers })
      )

      expect(removed.status).toBe(409)
      const kept = await pg.raw<{ rows: { id: string }[] }>(
        `SELECT id FROM ai_chat_action WHERE id = ?`,
        [card.action_id]
      )
      expect(kept.rows).toHaveLength(1)
    })

    it("cancels a removed member's plans, keeps their return and makes it, the team told (C1)", async () => {
      const staff = await createAdminUser(http, getContainer(), "admin")
      const waiting = await planRise(false, staff.headers)
      const made = await planRise(true, staff.headers)
      expect((await click(made.action_id, "run-now", staff.headers)).status).toBe(200)
      expect(await priceOf(productId)).toBe(110)

      await removeStaffMemberWorkflow(getContainer()).run({ input: { user_id: staff.userId } })

      const team = (trigger: string) =>
        getContainer().resolve(Modules.NOTIFICATION).listNotifications({ trigger_type: trigger })
      expect(await team("ai.action_team_cancelled")).toHaveLength(1)
      const list = (await planned(owner.headers)).data.actions
      expect(list.map((row) => row.action_id)).not.toContain(waiting.action_id)
      expect(list.find((row) => row.action_id === made.action_id)).toMatchObject({
        orphaned: true,
        by: null,
        can_cancel_revert: true,
      })

      await dueNow(made.action_id, "revert_at")
      expect((await runDueActions(getContainer())).reverted).toEqual([made.action_id])
      expect(await priceOf(productId)).toBe(100)
      expect(await team("ai.action_team_reverted")).toHaveLength(1)
    })
  },
})
