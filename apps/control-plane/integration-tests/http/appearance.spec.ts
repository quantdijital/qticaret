import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  CP_APPEARANCE_DEFAULTS,
  CP_APPEARANCE_IMAGE_MAX_BYTES,
  CP_APPEARANCE_PATHS,
  cpAppearancePublicResponseSchema,
  cpAppearanceResponseSchema,
  cpAppearanceUploadResponseSchema,
} from "@qticaret/types/control-plane"
import type { CpAppearanceImageKind } from "@qticaret/types/control-plane"
import sharp from "sharp"
import { anyStatus, makeMember, openSession } from "../helpers/staff"
import type { Answer, HttpClient, Member } from "../helpers/staff"
import { auditRows, client } from "../helpers/tenants"

jest.setTimeout(240 * 1000)

const A = CP_APPEARANCE_PATHS

const picture = (format: "png" | "jpeg" | "webp", width = 320, height = 80) =>
  sharp({ create: { width, height, channels: 3, background: { r: 15, g: 118, b: 110 } } })
    .withExif({ IFD0: { Copyright: "Gizli Konum 41.0,29.0" } })
    .toFormat(format)
    .toBuffer()

/**
 * adr/0061 §1.4, Ek 2026-12-10: the control plane panel's look. Every
 * member reads it; the owner alone uploads its images and saves it, each
 * recorded; the sign-in page reads it and its images without a session,
 * and nothing else comes with it. Each member keeps their own light or dark.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    const call = client(http)
    let owner: Member
    let operator: Member
    let readonly: Member

    beforeAll(async () => {
      const member = await makeMember(http, getContainer(), "owner")
      // Security review M: the owner as the panel calls, a cookie session from its origin (CSRF)
      owner = { ...member, headers: await openSession(http, member) }
      operator = await makeMember(http, getContainer(), "operator")
      readonly = await makeMember(http, getContainer(), "readonly")
    })

    const upload = (
      member: Member,
      kind: CpAppearanceImageKind | "banner",
      bytes: Buffer,
      headers: Record<string, string> = {}
    ): Promise<Answer> =>
      http.post(`${A.uploads}/${kind}`, bytes, {
        ...anyStatus,
        headers: { ...member.headers, "content-type": "application/octet-stream", ...headers },
      })

    it("takes the panel's cookie upload from its origin, typed as the file, and refuses another origin", async () => {
      expect(owner.headers["cookie"]).toBeTruthy()
      const typed = await upload(owner, "favicon", await picture("png"), {
        "content-type": "image/png",
      })
      expect(typed.status).toBe(201)

      const foreign = await upload(owner, "logo_light", await picture("png"), {
        origin: "https://evil.example",
      })
      expect(foreign.status).toBe(403)
      expect(foreign.data).toMatchObject({ message: "errors.csrf_rejected" })

      // A form's type is still refused on the upload path, from the panel's own origin too
      const form = await upload(owner, "logo_light", await picture("png"), {
        "content-type": "text/plain",
      })
      expect(form.status).toBe(403)
    })

    async function uploaded(kind: CpAppearanceImageKind, bytes: Buffer) {
      const answer = await upload(owner, kind, bytes)
      expect(answer.status).toBe(201)
      return cpAppearanceUploadResponseSchema.parse(answer.data).image
    }

    it("answers the defaults before anything is saved, to staff and without a session", async () => {
      const staff = await call.get(A.settings, readonly)
      expect(staff.status).toBe(200)
      expect(cpAppearanceResponseSchema.parse(staff.data)).toEqual({
        appearance: CP_APPEARANCE_DEFAULTS,
        updated_at: null,
        updated_by: null,
      })
      const open = await http.get(A.public, anyStatus)
      expect(open.status).toBe(200)
      expect(open.headers["cache-control"]).toBe("public, max-age=60")
      expect(cpAppearancePublicResponseSchema.parse(open.data).appearance).toEqual(
        CP_APPEARANCE_DEFAULTS
      )
    })

    it("lets the owner upload and save; the sign-in page sees the look and its images, nothing more", async () => {
      const logo = await uploaded("logo_light", await picture("jpeg"))
      const icon = await uploaded("favicon", await picture("webp", 64, 32))
      expect(logo).toMatchObject({ kind: "logo_light", mime_type: "image/jpeg", width: 320 })
      expect(icon).toMatchObject({ kind: "favicon", mime_type: "image/png", width: 256 })

      const look = {
        ...CP_APPEARANCE_DEFAULTS,
        brand_color: "#0F766E",
        sidebar: "brand",
        logo_light_id: logo.id,
        favicon_id: icon.id,
      }
      const saved = await call.post(A.settings, look, owner)
      expect(saved.status).toBe(200)
      const answer = cpAppearanceResponseSchema.parse(saved.data)
      expect(answer.appearance).toMatchObject({ brand_color: "#0f766e", logo_light_id: logo.id })
      expect(answer.updated_by).not.toBeNull()

      const open = await http.get(A.public, anyStatus)
      expect(open.data).toEqual({ appearance: { ...answer.appearance } })
      expect(JSON.stringify(open.data)).not.toContain(owner.email)

      const image = await http.get(`${A.images}/${logo.id}`, {
        ...anyStatus,
        responseType: "arraybuffer",
      })
      expect(image.status).toBe(200)
      expect(image.headers["content-type"]).toBe("image/jpeg")
      expect(image.headers["x-content-type-options"]).toBe("nosniff")
      expect(image.headers["cache-control"]).toContain("immutable")
      const bytes = Buffer.from(image.data as unknown as ArrayBuffer)
      expect((await sharp(bytes).metadata()).exif).toBeUndefined()
      expect(bytes.toString("latin1")).not.toContain("Gizli Konum")

      const audit = await auditRows(getContainer(), { action: "POST /admin/cp/appearance" })
      expect(audit.find((each) => each.outcome === 200)?.changes).toMatchObject({
        brand_color: { from: "#5b21b6", to: "#0f766e" },
        logo_light_id: { from: null, to: logo.id },
      })
    })

    it("drops a replaced image once the new look is saved", async () => {
      const first = await uploaded("logo_dark", await picture("png"))
      const current = cpAppearanceResponseSchema.parse((await call.get(A.settings, owner)).data)
      const withFirst = { ...current.appearance, logo_dark_id: first.id }
      expect((await call.post(A.settings, withFirst, owner)).status).toBe(200)
      const second = await uploaded("logo_dark", await picture("webp"))
      expect(
        (await call.post(A.settings, { ...withFirst, logo_dark_id: second.id }, owner)).status
      ).toBe(200)
      expect((await http.get(`${A.images}/${first.id}`, anyStatus)).status).toBe(404)
      expect((await http.get(`${A.images}/${second.id}`, anyStatus)).status).toBe(200)
    })

    it("refuses everyone but the owner, and a session-less write", async () => {
      const look = { ...CP_APPEARANCE_DEFAULTS, brand_color: "#b42318" }
      for (const member of [operator, readonly]) {
        expect((await call.post(A.settings, look, member)).status).toBe(403)
        expect((await upload(member, "logo_light", await picture("png"))).status).toBe(403)
      }
      expect([401, 403]).toContain((await http.post(A.settings, look, anyStatus)).status)
      const audit = await auditRows(getContainer(), {
        action: "POST /admin/cp/appearance",
        actor_id: operator.userId,
      })
      expect(audit.map((each) => each.outcome)).toEqual([403])
    })

    it("refuses an SVG, a file past 2 MB, an unknown place and an image of another place", async () => {
      const svg = await upload(
        owner,
        "logo_light",
        Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
      )
      expect(svg.status).toBe(400)
      expect(svg.data).toMatchObject({ message: "cp.appearance_image_type" })

      const large = await upload(
        owner,
        "logo_light",
        Buffer.alloc(CP_APPEARANCE_IMAGE_MAX_BYTES + 1, 0xff)
      )
      expect(large.status).toBe(400)
      expect(large.data).toMatchObject({ message: "cp.appearance_image_too_large" })

      // Strict CSRF (security review): a file body goes to the three image paths only,
      // so another slot is refused before any route (the route's own check is a second net)
      expect((await upload(owner, "banner", await picture("png"))).status).toBe(403)

      const logo = await uploaded("logo_light", await picture("png"))
      const misplaced = await call.post(
        A.settings,
        { ...CP_APPEARANCE_DEFAULTS, favicon_id: logo.id },
        owner
      )
      expect(misplaced.status).toBe(400)
      expect(misplaced.data).toMatchObject({ message: "cp.appearance_image_unknown" })

      const outside = await call.post(
        A.settings,
        { ...CP_APPEARANCE_DEFAULTS, logo_light_id: "https://elsewhere.example/logo.png" },
        owner
      )
      expect(outside.status).toBe(400)
    })

    it("keeps each member's own light or dark with their account", async () => {
      const set = await call.post("/admin/cp/me/preferences", { color_mode: "dark" }, readonly)
      expect(set.status).toBe(200)
      const me = await call.get("/admin/cp/me", readonly)
      expect((me.data as { me: { color_mode: unknown } }).me.color_mode).toBe("dark")
      const other = await call.get("/admin/cp/me", operator)
      expect((other.data as { me: { color_mode: unknown } }).me.color_mode).toBeNull()

      expect(
        (await call.post("/admin/cp/me/preferences", { color_mode: null }, readonly)).status
      ).toBe(200)
      const back = await call.get("/admin/cp/me", readonly)
      expect((back.data as { me: { color_mode: unknown } }).me.color_mode).toBeNull()
      expect(
        (await call.post("/admin/cp/me/preferences", { color_mode: "sepia" }, readonly)).status
      ).toBe(400)
    })
  },
})
