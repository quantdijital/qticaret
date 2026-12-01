import { SUPPORT_ATTACHMENT_MAX_BYTES } from "@qticaret/types/control-plane"
import sharp from "sharp"
import { cleanSupportImage } from "../images"

const picture = (format: "png" | "jpeg" | "webp" | "gif", width = 64, height = 48) =>
  sharp({ create: { width, height, channels: 3, background: { r: 30, g: 120, b: 200 } } })
    .withExif({ IFD0: { Copyright: "Konum 41.01,28.97" } })
    .toFormat(format)
    .toBuffer()

const refusal = async (bytes: Buffer) =>
  cleanSupportImage(bytes).then(
    () => "kept",
    (error: unknown) => (error as Error).message
  )

describe("a support image as it is kept (adr/0061 Ek, 2026-12-01)", () => {
  it.each(["png", "jpeg", "webp"] as const)(
    "keeps a %s re-encoded without its metadata",
    async (format) => {
      const clean = await cleanSupportImage(await picture(format))
      expect(clean.mimeType).toBe(`image/${format}`)
      expect(clean).toMatchObject({ width: 64, height: 48 })
      const meta = await sharp(clean.data).metadata()
      expect(meta.format).toBe(format)
      expect(meta.exif).toBeUndefined()
      expect(clean.data.toString("latin1")).not.toContain("Konum")
    }
  )

  it("brings a large image down to 2560 px a side", async () => {
    const clean = await cleanSupportImage(await picture("jpeg", 4000, 1000))
    expect(clean).toMatchObject({ width: 2560, height: 640 })
  })

  it("refuses GIF, SVG, HTML and a broken PNG by their bytes", async () => {
    const png = await picture("png")
    for (const bytes of [
      await picture("gif"),
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
      Buffer.from("<html></html>"),
      Buffer.concat([png.subarray(0, 40), Buffer.alloc(100, 3)]),
      Buffer.alloc(0),
    ]) {
      expect(await refusal(bytes)).toBe("support.attachment_type")
    }
  })

  it("refuses a file past 5 MB", async () => {
    expect(await refusal(Buffer.alloc(SUPPORT_ATTACHMENT_MAX_BYTES + 1, 0xff))).toBe(
      "support.attachment_too_large"
    )
  })
})
