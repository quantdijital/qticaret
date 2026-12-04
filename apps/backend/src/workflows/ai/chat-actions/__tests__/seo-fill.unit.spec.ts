import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { outcomeOnCard } from "../../../../lib/ai/chat/actions/block"
import { ActionRunError, STALE } from "../../../../lib/ai/chat/actions/types"
import { ConflictError } from "../../../../lib/errors"
import { holdsExpected } from "../../../seo/steps/plan-seo-meta"
import { fieldTextProblems } from "../kinds/fields"
import type { ActionContext } from "../../../../lib/ai/chat/actions/types"
import { AUDIT_LOG_MODULE } from "../../../../modules/audit-log"
import { upsertSeoMetaWorkflow } from "../../../seo/upsert-seo-meta"
import { readQuota } from "../../bulk-seo/read"
import { decideSuggestion } from "../../decide-suggestion"
import { suggestTextWorkflow } from "../../suggest-text"
import { fillSeoAction } from "../kinds/seo-fill"
import { mayRun } from "../registry"

/**
 * adr/0093 Ek 2026-12-06 `seo.fill_missing`: only empty fields, nothing
 * asked before approval, a field filled meanwhile never written over,
 * the rest skipped when the credits run out, 50 at most, undo empties
 * only what still holds its text.
 */

jest.mock("../../../../links/product-brand", () => ({
  __esModule: true,
  default: { entryPoint: "product_brand" },
}))
jest.mock("../../suggest-text", () => ({ suggestTextWorkflow: jest.fn() }))
jest.mock("../../decide-suggestion", () => ({ decideSuggestion: jest.fn() }))
jest.mock("../../../seo/upsert-seo-meta", () => ({ upsertSeoMetaWorkflow: jest.fn() }))
jest.mock("../../bulk-seo/read", () => ({ readQuota: jest.fn() }))
jest.mock("../../connections", () => ({ taskFlagOpen: jest.fn(() => Promise.resolve(true)) }))

interface Seo {
  seo_title: string | null
  seo_description: string | null
}

const products = new Map<string, { id: string; title: string; seo_meta: Seo | null }>()
const audit = { record: jest.fn(() => Promise.resolve()) }
const suggestRun = jest.fn()
const upsertRun = jest.fn()

const graph = jest.fn((request: { filters: { id?: string[] } }) => {
  const rows = [...products.values()].filter(
    (row) => request.filters.id === undefined || request.filters.id.includes(row.id)
  )
  return Promise.resolve({
    data: rows.map((row) => ({ ...row, seo_meta: row.seo_meta && { ...row.seo_meta } })),
  })
})

const container = {
  resolve: (key: string) =>
    key === ContainerRegistrationKeys.QUERY ? { graph } : key === AUDIT_LOG_MODULE ? audit : {},
} as unknown as MedusaContainer

const contextOf = (role: ActionContext["role"] = "owner"): ActionContext => ({
  container,
  role,
  locale: "tr",
  user_id: "user_1",
  action_id: "aiact_1",
  progress: jest.fn(() => Promise.resolve()),
})

/** Texts within the fields' lengths, as the gate wants them. */
const textFor = (task: string, id: string): string =>
  task === "seo_title"
    ? `El yapımı çelik mutfak bıçağı ${id} modeli`
    : `Paslanmaz çelikten el yapımı ${id} mutfak bıçağı; dengeli sap, uzun ömürlü keskin ağız ve özenli işçilikle mutfağınızın güvenilir yardımcısı olur.`

const product = (id: string, seo: Seo | null) =>
  products.set(id, { id, title: `Ürün ${id}`, seo_meta: seo })

beforeEach(() => {
  products.clear()
  jest.clearAllMocks()
  ;(readQuota as jest.Mock).mockResolvedValue({
    monthly: { used: 0, limit: null },
    daily: { used: 0, limit: 500 },
  })
  ;(suggestTextWorkflow as unknown as jest.Mock).mockReturnValue({ run: suggestRun })
  ;(upsertSeoMetaWorkflow as unknown as jest.Mock).mockReturnValue({ run: upsertRun })
  let n = 0
  suggestRun.mockImplementation(({ input }: { input: { task: string; entity_id: string } }) => {
    n += 1
    return Promise.resolve({
      result: {
        id: `cdraft_${String(n)}`,
        status: "draft",
        text: textFor(input.task, input.entity_id),
      },
    })
  })
  upsertRun.mockImplementation(
    ({ input }: { input: { entity_id: string; values: Record<string, string | null> } }) => {
      const row = products.get(input.entity_id)
      if (row) {
        row.seo_meta = { seo_title: null, seo_description: null, ...row.seo_meta, ...input.values }
      }
      return Promise.resolve({ result: {} })
    }
  )
})

const propose = (params: Record<string, unknown>, role?: ActionContext["role"]) =>
  fillSeoAction.propose(contextOf(role), fillSeoAction.params.parse(params))

describe("seo.fill_missing propose", () => {
  it("lists only empty fields, counts credits and asks no model", async () => {
    product("prod_a", null)
    product("prod_b", { seo_title: "Dolu", seo_description: null })
    product("prod_c", { seo_title: "Dolu", seo_description: "Dolu" })
    const made = await propose({ entity_type: "product", ids: ["prod_a", "prod_b", "prod_c"] })
    if (!made.ok) throw new Error(made.error)
    expect(made.proposal.payload["rows"]).toEqual([
      { id: "prod_a", name: "Ürün prod_a", fields: ["seo_title", "seo_description"] },
      { id: "prod_b", name: "Ürün prod_b", fields: ["seo_description"] },
    ])
    expect(made.proposal.payload["credits"]).toBe(3)
    expect(made.proposal.preview.counts).toEqual({
      targets: 3,
      changed: 2,
      unchanged: 1,
      skipped: 0,
    })
    expect(made.proposal.preview.warnings.map((each) => each.code)).toEqual([
      "ai_credits",
      "empty_only",
    ])
    expect(made.proposal.preview.summary).toContain("Ürün prod_a")
    expect(suggestRun).not.toHaveBeenCalled()
  })

  it("refuses an id no record has, and one with nothing empty", async () => {
    product("prod_c", { seo_title: "Dolu", seo_description: "Dolu" })
    expect(await propose({ entity_type: "product", ids: ["prod_zz"] })).toMatchObject({
      ok: false,
      error: "product_not_found",
    })
    expect(await propose({ entity_type: "product", ids: ["prod_c"] })).toMatchObject({
      ok: false,
      error: "nothing_to_fill",
    })
    expect(await propose({ entity_type: "product", ids: ["pcat_1"] })).toMatchObject({
      ok: false,
      error: "invalid_id",
    })
  })

  it("takes 50 at most and says more are left", async () => {
    for (let at = 0; at < 60; at += 1) product(`prod_${String(at)}`, null)
    const made = await propose({ entity_type: "product", fields: ["seo_title"] })
    if (!made.ok) throw new Error(made.error)
    expect((made.proposal.payload["rows"] as unknown[]).length).toBe(50)
    expect(made.proposal.preview.warnings.map((each) => each.code)).toContain("more_left")
  })

  it("is refused past the day's limit and warns when it is short", async () => {
    product("prod_a", null)
    ;(readQuota as jest.Mock).mockResolvedValue({
      monthly: { used: 0, limit: null },
      daily: { used: 500, limit: 500 },
    })
    expect(await propose({ entity_type: "product" })).toMatchObject({
      ok: false,
      error: "ai.daily_limit_reached",
    })
    ;(readQuota as jest.Mock).mockResolvedValue({
      monthly: { used: 0, limit: null },
      daily: { used: 499, limit: 500 },
    })
    const made = await propose({ entity_type: "product" })
    if (!made.ok) throw new Error(made.error)
    expect(made.proposal.preview.warnings.map((each) => each.code)).toContain("quota_short")
  })

  it("is the search text tasks' roles only", async () => {
    product("prod_a", null)
    expect(await propose({ entity_type: "product" }, "operations")).toMatchObject({
      ok: false,
      error: "not_allowed_for_role",
    })
    expect(mayRun("owner", fillSeoAction)).toBe(true)
    expect(mayRun("admin", fillSeoAction)).toBe(true)
    expect(mayRun("readonly", fillSeoAction)).toBe(false)
  })
})

const payloadOf = async (ids: string[]) => {
  const made = await propose({ entity_type: "product", ids })
  if (!made.ok) throw new Error(made.error)
  return made.proposal.payload
}

describe("seo.fill_missing run", () => {
  it("writes the empty fields, takes each suggestion and audits each record", async () => {
    product("prod_a", null)
    const done = await fillSeoAction.execute(contextOf(), await payloadOf(["prod_a"]))
    if ("stale" in done) throw new Error("stale")
    expect(done.changed).toBe(1)
    expect(products.get("prod_a")?.seo_meta).toEqual({
      seo_title: textFor("seo_title", "prod_a"),
      seo_description: textFor("seo_description", "prod_a"),
    })
    expect(decideSuggestion).toHaveBeenCalledWith(
      container,
      expect.objectContaining({ decision: "accept", candidate_index: 0 })
    )
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        changes: expect.objectContaining({ via: "assistant", kind: "seo.fill_missing" }) as unknown,
      })
    )
  })

  it("never writes over a field filled during the ask", async () => {
    product("prod_a", null)
    const payload = await payloadOf(["prod_a"])
    suggestRun.mockImplementationOnce(() => {
      // The person types a title by hand while the text is asked for
      products.set("prod_a", {
        id: "prod_a",
        title: "Ürün prod_a",
        seo_meta: { seo_title: "Elle", seo_description: null },
      })
      return Promise.resolve({
        result: { id: "cdraft_x", status: "draft", text: textFor("seo_title", "prod_a") },
      })
    })
    await fillSeoAction.execute(contextOf(), payload)
    expect(products.get("prod_a")?.seo_meta?.seo_title).toBe("Elle")
    expect(decideSuggestion).toHaveBeenCalledWith(
      container,
      expect.objectContaining({ id: "cdraft_x", decision: "dismiss" })
    )
  })

  it("skips the rest when the credits run out and says so", async () => {
    product("prod_a", null)
    product("prod_b", null)
    const payload = await payloadOf(["prod_a", "prod_b"])
    let calls = 0
    suggestRun.mockImplementation(({ input }: { input: { task: string; entity_id: string } }) => {
      calls += 1
      return calls > 2
        ? Promise.reject(Object.assign(new Error("x"), { safeMessage: "ai.credits_exhausted" }))
        : Promise.resolve({
            result: {
              id: `cdraft_${String(calls)}`,
              status: "draft",
              text: textFor(input.task, input.entity_id),
            },
          })
    })
    const done = await fillSeoAction.execute(contextOf(), payload)
    if ("stale" in done) throw new Error("stale")
    expect(done.changed).toBeGreaterThanOrEqual(1)
    expect(done.text).toContain("kalanlar atlandı")
  })

  it("fails with the credits' own reason when nothing was written", async () => {
    product("prod_a", null)
    const payload = await payloadOf(["prod_a"])
    suggestRun.mockRejectedValue(
      Object.assign(new Error("x"), { safeMessage: "ai.credits_exhausted" })
    )
    await expect(fillSeoAction.execute(contextOf(), payload)).rejects.toEqual(
      new ActionRunError("ai.credits_exhausted")
    )
    suggestRun.mockRejectedValue(Object.assign(new Error("x"), { qtErrorKind: "plan_limit" }))
    await expect(fillSeoAction.execute(contextOf(), payload)).rejects.toEqual(
      new ActionRunError("ai.action_ai_quota")
    )
  })

  it("is stale when every record was filled since the card, nothing spent", async () => {
    product("prod_a", null)
    const payload = await payloadOf(["prod_a"])
    product("prod_a", { seo_title: "Elle", seo_description: "Elle" })
    expect(await fillSeoAction.execute(contextOf(), payload)).toBe(STALE)
    expect(suggestRun).not.toHaveBeenCalled()
  })
})

describe("seo.fill_missing undo", () => {
  it("empties only what still holds the text it wrote", async () => {
    product("prod_a", null)
    product("prod_b", null)
    const done = await fillSeoAction.execute(contextOf(), await payloadOf(["prod_a", "prod_b"]))
    if ("stale" in done || done.undo === null) throw new Error("no undo")
    // prod_b's title edited by hand after
    const b = products.get("prod_b")
    if (b?.seo_meta) b.seo_meta.seo_title = "Elle"
    const undone = await fillSeoAction.undo?.(contextOf(), {}, done.undo)
    expect(undone?.changed).toBe(2)
    expect(products.get("prod_a")?.seo_meta).toEqual({ seo_title: null, seo_description: null })
    expect(products.get("prod_b")?.seo_meta).toEqual({ seo_title: "Elle", seo_description: null })
    // Each emptying held only while the field still holds its own text (D3)
    expect(upsertRun).toHaveBeenCalledWith(
      expect.objectContaining({
        input: expect.objectContaining({
          expected: { seo_description: textFor("seo_description", "prod_b") },
        }) as unknown,
      })
    )
  })

  it("leaves a text changed by a hand between its read and its write (D3)", async () => {
    product("prod_a", null)
    const done = await fillSeoAction.execute(contextOf(), await payloadOf(["prod_a"]))
    if ("stale" in done || done.undo === null) throw new Error("no undo")
    upsertRun.mockImplementationOnce(() => {
      const a = products.get("prod_a")
      if (a?.seo_meta) a.seo_meta.seo_title = "Elle"
      return Promise.reject(new ConflictError("seo.changed_meanwhile"))
    })
    expect(await fillSeoAction.undo?.(contextOf(), {}, done.undo)).toMatchObject({
      changed: 0,
      failed: 1,
    })
    expect(products.get("prod_a")?.seo_meta?.seo_title).toBe("Elle")
  })
})

describe("seo.fill_missing review fixes (PR #701 O2, D3)", () => {
  it("lists every text it wrote, record by record; the card carries the first five", async () => {
    for (const id of ["prod_a", "prod_b", "prod_c"]) product(id, null)
    const done = await fillSeoAction.execute(
      contextOf(),
      await payloadOf(["prod_a", "prod_b", "prod_c"])
    )
    if ("stale" in done) throw new Error("stale")
    expect(done.lines).toHaveLength(6)
    expect(done.lines).toContainEqual({
      record: "Ürün prod_a",
      field: "SEO başlığı",
      text: textFor("seo_title", "prod_a"),
    })
    const card = outcomeOnCard(done)
    expect(card?.lines).toHaveLength(5)
    expect(card?.lines_total).toBe(6)
  })

  it("writes only while the field is still empty under the page's lock", async () => {
    product("prod_a", null)
    const payload = await payloadOf(["prod_a"])
    // A hand fills the title after the last read, before the write
    upsertRun.mockImplementationOnce(() => {
      const a = products.get("prod_a")
      if (a) a.seo_meta = { seo_title: "Elle", seo_description: null }
      return Promise.reject(new ConflictError("seo.changed_meanwhile"))
    })
    expect(await fillSeoAction.execute(contextOf(), payload)).toBe(STALE)
    expect(upsertRun).toHaveBeenCalledWith(
      expect.objectContaining({
        input: expect.objectContaining({
          expected: { seo_title: null, seo_description: null },
        }) as unknown,
      })
    )
    expect(products.get("prod_a")?.seo_meta?.seo_title).toBe("Elle")
    expect(decideSuggestion).toHaveBeenCalledWith(
      container,
      expect.objectContaining({ decision: "dismiss" })
    )
  })

  it("holdsExpected: empty means null or blank; a text means that very text", () => {
    expect(holdsExpected(null, { seo_title: null })).toBe(true)
    expect(holdsExpected({ seo_title: "  " }, { seo_title: null })).toBe(true)
    expect(holdsExpected({ seo_title: "Elle" }, { seo_title: null })).toBe(false)
    expect(holdsExpected({ seo_title: "Benim" }, { seo_title: "Benim" })).toBe(true)
    expect(holdsExpected({ seo_title: "Benim!" }, { seo_title: "Benim" })).toBe(false)
    expect(holdsExpected({ seo_title: "x" }, undefined)).toBe(true)
  })

  it.each([
    ["another site's domain", "Keten gömlekler rakip-magaza.com'da daha ucuz"],
    ["an address", "Keten gömlekler için https://ornek.example adresine bakın"],
    ["www", "Keten gömlekler www.ornek dükkanında indirimde"],
    ["an e-mail", "Keten gömlek siparişi için satis@ornek.example yazın"],
    ["a phone", "Keten gömlek siparişi için 0532 123 45 67 numarasını arayın"],
  ])("the gate refuses %s before anything is written", (_what, text) => {
    expect(fieldTextProblems("seo_title", text).length).toBeGreaterThan(0)
  })
})
