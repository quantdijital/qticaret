import { moduleIntegrationTestRunner } from "@medusajs/test-utils"
import { MIGRATION_MODULE } from ".."
import { legacyDetail, legacyFull } from "../../../lib/migration/__tests__/legacy-order-fixture"
import type MigrationModuleService from "../service"
import type { LegacyOrderInput } from "../service"

jest.setTimeout(120 * 1000)

const ERASED = "anonim-cus_1@kvkk.invalid"

const order = (key: string, changes: Partial<LegacyOrderInput> = {}): LegacyOrderInput => ({
  source_key: key,
  number: `#${key}`,
  placed_at: new Date("2025-06-01T09:00:00Z"),
  currency_code: "try",
  total: "1299.90",
  status: "completed",
  customer_id: "cus_1",
  email: "ayse@example.com",
  lines: [{ title: "Döküm Tava", sku: "TAVA-28", quantity: 1, total: "1299.90" }],
  ...changes,
})

/** adr/0042 §4: the old-order archive's long form, written again only from a newer change. */
moduleIntegrationTestRunner<MigrationModuleService>({
  moduleName: MIGRATION_MODULE,
  resolve: "./src/modules/migration",
  testSuite: ({ service }) => {
    const rowOf = async (key: string, source = "wc") =>
      (await service.listLegacyOrders({ source, source_key: key }))[0]

    it("keeps the long form beside the short one; a short-form row has nulls", async () => {
      const done = await service.upsertLegacyOrders("wc", [
        order("o1", { full: legacyFull("2025-06-05T15:00:00Z") }),
        order("o2"),
      ])
      expect(done).toMatchObject({ added: 2, updated: 0 })

      const full = await rowOf("o1")
      expect(full).toMatchObject({
        status_code: "completed",
        source_status: "completed",
        prices_include_tax: true,
        payment_method: "Kredi kartı",
        shipping_method: "Aras Kargo",
        customer_note: "Kapıya bırakın lütfen",
        erased_at: null,
        detail: legacyDetail(),
        // The short form is written as before
        lines: { lines: order("o1").lines },
      })
      expect(Number(full?.discount_total)).toBe(50)
      expect(Number(full?.refunded_total)).toBe(50)
      expect(new Date(full?.source_modified_at ?? 0).toISOString()).toBe("2025-06-05T15:00:00.000Z")

      const short = await rowOf("o2")
      expect(short).toMatchObject({
        status_code: null,
        subtotal: null,
        detail: null,
        source_modified_at: null,
        lines: { lines: order("o2").lines },
      })
    })

    it("updates a kept order only from a newer change, never from an older or equal one", async () => {
      await service.upsertLegacyOrders("wc", [
        order("o3", { full: legacyFull("2025-06-05T15:00:00Z") }),
      ])

      const older = legacyFull("2025-06-04T00:00:00Z", { source_status: "on-hold" })
      const same = legacyFull("2025-06-05T15:00:00Z", { source_status: "on-hold" })
      expect(await service.upsertLegacyOrders("wc", [order("o3", { full: older })])).toMatchObject({
        added: 0,
        updated: 0,
      })
      expect(await service.upsertLegacyOrders("wc", [order("o3", { full: same })])).toMatchObject({
        added: 0,
        updated: 0,
      })
      expect((await rowOf("o3"))?.source_status).toBe("completed")

      const newer = legacyFull("2025-07-01T00:00:00Z", {
        status_code: "refunded",
        source_status: "refunded",
      })
      expect(
        await service.upsertLegacyOrders("wc", [
          order("o3", { full: newer, total: "0", customer_id: "cus_other" }),
        ])
      ).toMatchObject({ added: 0, updated: 1 })
      const row = await rowOf("o3")
      expect(row).toMatchObject({ status_code: "refunded", source_status: "refunded" })
      expect(Number(row?.total)).toBe(0)
      // The customer it is tied to here stays
      expect(row?.customer_id).toBe("cus_1")
      expect(await service.listLegacyOrders({ source: "wc", source_key: "o3" })).toHaveLength(1)
    })

    it("never updates a row without change times (Shopify, a file): add-only, as before", async () => {
      await service.upsertLegacyOrders("shopify", [order("s1")])
      expect(
        await service.upsertLegacyOrders("shopify", [order("s1", { status: "refunded" })])
      ).toMatchObject({ added: 0, updated: 0 })
      expect((await rowOf("s1", "shopify"))?.status).toBe("completed")
    })

    it("leaves an erased customer's order erased, whatever the source sends", async () => {
      await service.upsertLegacyOrders("wc", [
        order("o4", { full: legacyFull("2025-06-05T15:00:00Z") }),
        order("o5", { full: legacyFull("2025-06-05T15:00:00Z") }),
      ])
      const [o4, o5] = [await rowOf("o4"), await rowOf("o5")]
      // One erased now; one as erased before `erased_at` existed (its e-mail only)
      await service.updateLegacyOrders([
        {
          id: o4?.id ?? "",
          email: ERASED,
          customer_note: null,
          detail: { ...legacyDetail(), billing: null, shipping: null, notes: [], tracking: [] },
          erased_at: new Date(),
        },
        { id: o5?.id ?? "", email: ERASED },
      ])

      const newer = legacyFull("2026-01-01T00:00:00Z")
      expect(
        await service.upsertLegacyOrders("wc", [
          order("o4", { full: newer }),
          order("o5", { full: newer }),
        ])
      ).toMatchObject({ added: 0, updated: 0 })
      const stamps = await service.legacyOrderStamps("wc", ["o4", "o5"])
      expect(stamps.get("o4")?.erased).toBe(true)
      expect(stamps.get("o5")?.erased).toBe(true)
      const erased = await rowOf("o4")
      expect(erased).toMatchObject({ email: ERASED, customer_note: null })
      expect(erased?.detail).toMatchObject({
        billing: null,
        shipping: null,
        notes: [],
        tracking: [],
      })
      expect((await rowOf("o5"))?.email).toBe(ERASED)
    })

    it("refuses a malformed order by itself, never stored, and writes the rest of the batch", async () => {
      const full = legacyFull("2025-06-05T15:00:00Z")
      // 501 lines: the fixture's one, repeated
      const lines = Array.from({ length: 501 }, () => full.detail.lines).flat()
      const done = await service.upsertLegacyOrders("wc", [
        order("o6", { full: { ...full, detail: { ...full.detail, lines } } }),
        order("o7", { full }),
        order("o9"),
      ])
      expect(done).toEqual({
        added: 2,
        updated: 0,
        refused: [{ source_key: "o6", code: "migration.order_invalid" }],
      })
      expect(await rowOf("o6")).toBeUndefined()
      expect(await rowOf("o7")).toBeDefined()
      expect(await rowOf("o9")).toBeDefined()
    })

    it("keeps a 13-digit amount with 6 decimals exact", async () => {
      await service.upsertLegacyOrders("wc", [
        order("big", {
          total: "1234567890123.123456",
          full: legacyFull(null, { subtotal: "1234567890123.123456" }),
        }),
      ])
      const row = (await rowOf("big")) as unknown as Record<string, { value?: string } | null>
      expect(row["raw_total"]?.value).toBe("1234567890123.123456")
      expect(row["raw_subtotal"]?.value).toBe("1234567890123.123456")
    })

    it("keeps erased persons' e-mail digests once and finds them", async () => {
      await service.rememberErased(["erased:a", "erased:b", "erased:a"])
      await service.rememberErased(["erased:b"])
      expect(await service.listErasedContacts({})).toHaveLength(2)
      expect([...(await service.erasedAmong(["erased:a", "erased:c"]))]).toEqual(["erased:a"])
    })
  },
})
