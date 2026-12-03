import { SHOP_NO_PATTERN } from "@qticaret/types/control-plane"
import { shopEntryUrl } from "../shop-entry"
import { MedusaError } from "@medusajs/framework/utils"
import {
  SHOP_NO_CLASH_RETRIES,
  SHOP_NO_TRIES,
  isShopNoClash,
  issueShopNo,
  randomShopNo,
  retryOnShopNoClash,
} from "../shop-no"

describe("a shop's Mağaza No (owner decision 2026-11-29)", () => {
  it("draws six or seven digits, never a leading zero", () => {
    for (let i = 0; i < 2000; i++) {
      const six = randomShopNo(6)
      const seven = randomShopNo(7)
      expect(six).toMatch(/^[1-9]\d{5}$/)
      expect(seven).toMatch(/^[1-9]\d{6}$/)
      expect(SHOP_NO_PATTERN.test(six) && SHOP_NO_PATTERN.test(seven)).toBe(true)
    }
  })

  it("is not drawn in order", () => {
    const drawn = Array.from({ length: 50 }, () => Number(randomShopNo(6)))
    const sorted = [...drawn].sort((a, b) => a - b)
    expect(drawn).not.toEqual(sorted)
    expect(new Set(drawn).size).toBeGreaterThan(45)
  })

  it("skips a number already given", async () => {
    const draws = ["482913", "482913", "731204"]
    const given = new Set(["482913"])
    const issued = await issueShopNo(
      (no) => Promise.resolve(given.has(no)),
      () => draws.shift() ?? "999999"
    )
    expect(issued).toBe("731204")
  })

  it("grows to seven digits once six run low, and gives up past that", async () => {
    const lengths: number[] = []
    const issued = await issueShopNo(
      (no) => Promise.resolve(no.length === 6),
      (digits) => {
        lengths.push(digits)
        return digits === 6 ? "100000" : "1000000"
      }
    )
    expect(issued).toBe("1000000")
    expect(lengths.filter((each) => each === 6)).toHaveLength(SHOP_NO_TRIES)

    await expect(issueShopNo(() => Promise.resolve(true))).rejects.toThrow("cp.shop_no_exhausted")
  })
})

describe("the local redirect page's address (adr/0091 addendum 2026-12-02)", () => {
  const open = { slug: "atolye", status: "active" as const, port: 9201 }

  it("is a local shop's panel, its backend port + 1000", () => {
    expect(shopEntryUrl(open, "local")).toBe("http://localhost:10201/")
    expect(shopEntryUrl(open, "fake")).toBe("http://localhost:10201/")
    expect(shopEntryUrl({ ...open, port: null }, "local")).toBeNull()
  })

  it("is nowhere for a provisioner that runs no shop here", () => {
    expect(shopEntryUrl(open, "docker")).toBeNull()
    expect(shopEntryUrl(open, null)).toBeNull()
  })

  it.each(["provisioning", "closing", "closed"] as const)(
    "answers a %s shop as an unknown code",
    (status) => {
      expect(shopEntryUrl({ ...open, status }, "local")).toBeNull()
    }
  )

  it("opens restricted and suspended shops (the owner still signs in)", () => {
    for (const status of ["restricted", "suspended"] as const) {
      expect(shopEntryUrl({ ...open, status }, "local")).not.toBeNull()
    }
    expect(shopEntryUrl(null, "local")).toBeNull()
    expect(shopEntryUrl({ ...open, slug: "482913" }, "local")).toBeNull()
  })
})

describe("two shops drawing the same number at once", () => {
  const clash = () =>
    Object.assign(
      new Error(
        'duplicate key value violates unique constraint "IDX_tenant_shop_no_unique" (shop_no)'
      ),
      { code: "23505" }
    )

  it("knows the shop number's unique index refusing an insert, nothing else", () => {
    expect(isShopNoClash(clash())).toBe(true)
    // The index over every row, a soft-deleted shop's number too
    expect(
      isShopNoClash(
        Object.assign(
          new Error('duplicate key value violates unique constraint "IDX_tenant_shop_no_ever"'),
          { code: "23505" }
        )
      )
    ).toBe(true)
    expect(
      isShopNoClash(
        new MedusaError(
          MedusaError.Types.DUPLICATE_ERROR,
          "Tenant with shop_no: 482913, already exists."
        )
      )
    ).toBe(true)
    expect(isShopNoClash(Object.assign(new Error("slug already exists"), { code: "23505" }))).toBe(
      false
    )
    expect(isShopNoClash(new Error("shop_no is required"))).toBe(false)
    expect(isShopNoClash("shop_no duplicate")).toBe(false)
  })

  it("makes the record again with a fresh draw, a bounded number of times", async () => {
    let tries = 0
    const made = await retryOnShopNoClash(() => {
      tries += 1
      return tries < 3 ? Promise.reject(clash()) : Promise.resolve("ten_01")
    })
    expect([made, tries]).toEqual(["ten_01", 3])

    let always = 0
    await expect(
      retryOnShopNoClash(() => {
        always += 1
        return Promise.reject(clash())
      })
    ).rejects.toThrow("IDX_tenant_shop_no_unique")
    expect(always).toBe(SHOP_NO_CLASH_RETRIES + 1)
  })

  it("never retries another error", async () => {
    let tries = 0
    await expect(
      retryOnShopNoClash(() => {
        tries += 1
        return Promise.reject(new MedusaError(MedusaError.Types.DUPLICATE_ERROR, "cp.slug_taken"))
      })
    ).rejects.toThrow("cp.slug_taken")
    expect(tries).toBe(1)
  })
})
