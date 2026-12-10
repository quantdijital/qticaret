import {
  CP_APPEARANCE_DEFAULTS,
  CP_APPEARANCE_IMAGE_MAX_BYTES,
} from "@qticaret/types/control-plane"
import sharp from "sharp"
import { colorModeOf } from "../../../workflows/appearance/preferences"
import { cleanAppearanceImage } from "../images"
import { appearanceChanges, settingsOf } from "../views"

const picture = (format: "png" | "jpeg" | "webp" | "gif", width = 300, height = 100) =>
  sharp({ create: { width, height, channels: 4, background: { r: 91, g: 33, b: 182, alpha: 1 } } })
    .withExif({ IFD0: { Copyright: "Konum 41.01,28.97" } })
    .toFormat(format)
    .toBuffer()

const refusal = async (kind: "logo_light" | "favicon", bytes: Buffer) =>
  cleanAppearanceImage(kind, bytes).then(
    () => "kept",
    (error: unknown) => (error as Error).message
  )

describe("the panel's logos and site icon as kept (adr/0061 Ek 2026-12-10)", () => {
  it.each(["png", "jpeg", "webp"] as const)(
    "keeps a %s logo in its format, no metadata",
    async (format) => {
      const clean = await cleanAppearanceImage("logo_dark", await picture(format))
      expect(clean).toMatchObject({ mimeType: `image/${format}`, width: 300, height: 100 })
      expect((await sharp(clean.data).metadata()).exif).toBeUndefined()
    }
  )

  it("brings a large logo down to 1024 px a side", async () => {
    const clean = await cleanAppearanceImage("logo_light", await picture("png", 3000, 600))
    expect(clean).toMatchObject({ width: 1024, height: 205 })
  })

  it("makes the site icon a 256 px PNG square, whatever it came as", async () => {
    const clean = await cleanAppearanceImage("favicon", await picture("jpeg", 120, 60))
    expect(clean).toMatchObject({ mimeType: "image/png", width: 256, height: 256 })
    expect((await sharp(clean.data).metadata()).format).toBe("png")
  })

  it("refuses SVG, ICO, GIF and HTML by their bytes", async () => {
    const ico = Buffer.from([0, 0, 1, 0, 1, 0, 16, 16, 0, 0, 1, 0, 32, 0])
    for (const bytes of [
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
      ico,
      await picture("gif"),
      Buffer.from("<html></html>"),
      Buffer.alloc(0),
    ]) {
      expect(await refusal("favicon", bytes)).toBe("cp.appearance_image_type")
      expect(await refusal("logo_light", bytes)).toBe("cp.appearance_image_type")
    }
  })

  it("refuses more decoded pixels than its place needs (16 MP a logo, 4 MP the icon)", async () => {
    const fiveMegapixels = await picture("png", 2500, 2000)
    expect(await refusal("favicon", fiveMegapixels)).toBe("cp.appearance_image_type")
    expect(await refusal("logo_light", fiveMegapixels)).toBe("kept")
    expect(await refusal("logo_light", await picture("png", 5000, 3400))).toBe(
      "cp.appearance_image_type"
    )
  })

  it("refuses a file past 2 MB", async () => {
    expect(await refusal("logo_light", Buffer.alloc(CP_APPEARANCE_IMAGE_MAX_BYTES + 1, 0xff))).toBe(
      "cp.appearance_image_too_large"
    )
  })
})

describe("the look's answers and audit", () => {
  it("answers the defaults until one is saved", () => {
    expect(settingsOf(null)).toEqual(CP_APPEARANCE_DEFAULTS)
  })

  it("records only what changed", () => {
    const after = { ...CP_APPEARANCE_DEFAULTS, brand_color: "#0f766e", favicon_id: "cpimg_01A" }
    expect(appearanceChanges(CP_APPEARANCE_DEFAULTS, after)).toEqual({
      brand_color: { from: "#5b21b6", to: "#0f766e" },
      favicon_id: { from: null, to: "cpimg_01A" },
    })
  })
})

describe("a member's own light or dark", () => {
  it("reads a known choice, and anything else as the platform's", () => {
    expect(colorModeOf({ cp_color_mode: "dark" })).toBe("dark")
    expect(colorModeOf({ cp_color_mode: "purple" })).toBeNull()
    expect(colorModeOf({ cp_color_mode: null })).toBeNull()
    expect(colorModeOf(null)).toBeNull()
  })
})
