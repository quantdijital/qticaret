import { beforeEach, describe, expect, it, vi } from "vitest"
import { StoreApiError } from "@/lib/store-api/errors"

const store = vi.hoisted(() => ({ storeCall: vi.fn(), storeGet: vi.fn(), storePost: vi.fn() }))
vi.mock("@/lib/store-api/server", () => store)

const { sendContact } = await import("../contact")

const INITIAL = { ok: false, error: null, challenge: null }

const send = (fields: Record<string, string>) => {
  const form = new FormData()
  for (const [name, value] of Object.entries(fields)) {
    form.set(name, value)
  }
  return sendContact(INITIAL, form)
}

const lead = {
  name: "Ayşe Yılmaz",
  email: "Ayse@Ornek.com",
  subject: "demo",
  company: " Ornek Bıçak ",
  website: "",
  monthly_orders: "100-1000",
  current_platform: "",
  consent: "on",
}

const sent = () => store.storeCall.mock.calls[0]?.[1] as { body: Record<string, unknown> }

/** The contact form's action and its lead forms (2026-12-01). */
describe("sendContact", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    store.storeCall.mockResolvedValue({})
  })

  it("sends a contact message as before", async () => {
    await expect(
      send({
        name: "Ayşe Yılmaz",
        email: "ayse@ornek.com",
        subject: "order",
        body: "Siparişim nerede kaldı?",
      })
    ).resolves.toEqual({ ok: true, error: null, challenge: null })
    expect(sent().body).toEqual({
      name: "Ayşe Yılmaz",
      email: "ayse@ornek.com",
      subject: "order",
      body: "Siparişim nerede kaldı?",
    })
  })

  it("sends a demo request with the box ticked, blanks left out", async () => {
    await expect(send(lead)).resolves.toMatchObject({ ok: true })
    expect(sent().body).toEqual({
      name: "Ayşe Yılmaz",
      email: "ayse@ornek.com",
      subject: "demo",
      company: "Ornek Bıçak",
      monthly_orders: "100-1000",
      consent: true,
    })
  })

  it("sends a quote's service, website and platform", async () => {
    await send({
      ...lead,
      subject: "quote",
      website: "ornek.com",
      current_platform: "shopify",
      service: "Kurulum",
      body: "Teklif rica ederim.",
    })
    expect(sent().body).toMatchObject({
      subject: "quote",
      website: "ornek.com",
      current_platform: "shopify",
      service: "Kurulum",
      body: "Teklif rica ederim.",
    })
  })

  it.each([
    ["no consent", { consent: "" }],
    ["no company", { company: "" }],
    ["a size off the list", { monthly_orders: "5" }],
    ["a platform off the list", { current_platform: "magento" }],
  ])("refuses a lead with %s and never calls the backend", async (_name, change) => {
    await expect(send({ ...lead, ...change })).resolves.toEqual({
      ok: false,
      error: "contact.lead_invalid",
      challenge: null,
    })
    expect(store.storeCall).not.toHaveBeenCalled()
  })

  it("names the website the backend refused", async () => {
    store.storeCall.mockRejectedValue(
      new StoreApiError(400, "contact_messages.website_invalid", null)
    )
    await expect(send({ ...lead, website: "x" })).resolves.toMatchObject({
      error: "contact.website_invalid",
    })
  })
})
