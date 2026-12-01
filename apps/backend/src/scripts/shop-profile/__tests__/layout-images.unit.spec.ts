import path from "node:path"
import { profileImageName } from "../layout-images"
import { profilePath } from "../profile"

describe("profileImageName", () => {
  it("names a picture by its file and its bytes, the same bytes the same name", () => {
    const one = profileImageName("gorseller/Tema Düzenleyici.webp", Buffer.from("a"))
    expect(one).toMatch(/^profil-tema-d-zenleyici-[0-9a-f]{10}\.webp$/)
    expect(profileImageName("gorseller/Tema Düzenleyici.webp", Buffer.from("a"))).toBe(one)
    expect(profileImageName("gorseller/Tema Düzenleyici.webp", Buffer.from("b"))).not.toBe(one)
  })
})

describe("profilePath", () => {
  const loaded = { profile: {} as never, dir: "/veri/site/profil" }

  it("keeps a picture inside the profile's folder tree", () => {
    expect(profilePath(loaded, "gorseller/tema.webp")).toBe(
      path.resolve("/veri/site/profil/gorseller/tema.webp")
    )
    expect(() => profilePath(loaded, "../../baska/x.webp")).toThrow(/outside the profile's folder/)
  })
})
