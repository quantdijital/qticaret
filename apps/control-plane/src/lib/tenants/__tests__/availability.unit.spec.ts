import { hostnameAvailability, slugAvailability } from "../availability"
import type { AvailabilityLookups } from "../availability"

const LOCAL = { platformDomain: "localhost" }

const lookups = (slugs: string[] = [], hosts: string[] = [], alike: string | null = null) => {
  const asked: string[] = []
  const found: AvailabilityLookups = {
    slugTaken: (slug) => {
      asked.push(`slug:${slug}`)
      return Promise.resolve(slugs.includes(slug))
    },
    slugLookalike: (slug) => {
      asked.push(`alike:${slug}`)
      return Promise.resolve(alike)
    },
    hostTaken: (host) => {
      asked.push(`host:${host}`)
      return Promise.resolve(hosts.includes(host))
    },
  }
  return { found, asked }
}

describe("a new shop's address (C11)", () => {
  it("says a free slug is free, with the storefront host it records", async () => {
    const { found } = lookups()

    expect(await slugAvailability("Kalem-Evi ", LOCAL, found)).toEqual({
      value: "kalem-evi",
      hostname: "kalem-evi-vitrin.localhost",
      problem: null,
      lookalike: null,
    })
    expect(
      (
        await slugAvailability(
          "kalem-evi",
          { platformDomain: "platform.example", storefrontDomain: "storefront.example" },
          found
        )
      ).hostname
    ).toBe("kalem-evi.storefront.example")
  })

  it("warns of a look-alike code, never refuses it", async () => {
    const { found } = lookups([], [], "my-larte")

    expect(await slugAvailability("mylarte", LOCAL, found)).toEqual({
      value: "mylarte",
      hostname: "mylarte-vitrin.localhost",
      problem: null,
      lookalike: "my-larte",
    })
  })

  it.each([
    ["ab", "cp.slug_invalid"],
    ["9kalem", "cp.slug_invalid"],
    ["kalem--evi", "cp.slug_invalid"],
    ["www", "cp.slug_reserved"],
    ["giris", "cp.slug_reserved"],
    ["files", "cp.slug_reserved"],
    ["kalem-vitrin", "cp.slug_reserved"],
  ])("refuses %s by its rules (%s) without asking the database", async (slug, problem) => {
    const { found, asked } = lookups()

    expect((await slugAvailability(slug, LOCAL, found)).problem).toBe(problem)
    expect(asked).toEqual([])
  })

  it("says a slug a shop has or had is taken, and a storefront host held apart too", async () => {
    const taken = lookups(["kalem"], [], "kalem")
    const held = lookups([], ["defter-vitrin.localhost"])

    const answer = await slugAvailability("kalem", LOCAL, taken.found)
    expect(answer).toMatchObject({ problem: "cp.slug_taken", lookalike: null })
    expect(taken.asked).toEqual(["slug:kalem"])
    expect((await slugAvailability("defter", LOCAL, held.found)).problem).toBe("cp.domain_taken")
  })

  it.each([
    ["kalem", "cp.domain_invalid"],
    ["kalem.localhost", "cp.domain_invalid"],
    ["-kalem.com", "cp.domain_invalid"],
    ["kalem.quant.com.tr", "cp.domain_platform"],
    ["quant.com.tr", "cp.domain_platform"],
  ])("refuses the own domain %s by its rules (%s)", async (hostname, problem) => {
    const { found, asked } = lookups()

    expect(
      (await hostnameAvailability(hostname, { platformDomain: "quant.com.tr" }, found)).problem
    ).toBe(problem)
    expect(asked).toEqual([])
  })

  it("normalises an own domain and says whether a shop answers on it", async () => {
    const { found } = lookups([], ["kalemevi.com"])

    expect(await hostnameAvailability(" KalemEvi.com. ", LOCAL, found)).toEqual({
      value: "kalemevi.com",
      problem: "cp.domain_taken",
    })
    expect(await hostnameAvailability("defter.com.tr", LOCAL, found)).toEqual({
      value: "defter.com.tr",
      problem: null,
    })
  })
})
