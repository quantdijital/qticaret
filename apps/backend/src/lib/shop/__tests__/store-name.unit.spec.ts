import { ENGINE_STORE_NAME, ownStoreName } from "../store-name"

describe("ownStoreName", () => {
  it("gives the shop's name, trimmed", () => {
    expect(ownStoreName("  My L'arte ")).toBe("My L'arte")
  })

  it("is null for no name and for the engine's placeholder", () => {
    expect(ownStoreName(undefined)).toBeNull()
    expect(ownStoreName(null)).toBeNull()
    expect(ownStoreName("   ")).toBeNull()
    expect(ownStoreName(ENGINE_STORE_NAME)).toBeNull()
    expect(ownStoreName(` ${ENGINE_STORE_NAME} `)).toBeNull()
  })
})
