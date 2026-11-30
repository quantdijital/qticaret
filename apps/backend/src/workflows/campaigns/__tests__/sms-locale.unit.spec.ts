import type { MedusaContainer } from "@medusajs/framework/types"
import { contentIn, contentLocaleFor } from "../../../lib/campaigns/languages"
import type { Brand } from "../../../lib/messaging/templates"
import { withMessageLocale } from "../../../lib/messaging/locale"
import { PLATFORM_SETTINGS_MODULE } from "../../../modules/platform-settings"
import { checkContent } from "../content"
import { sendLocaleOf } from "../languages"
import { optOutLineIn, personalise, prepareCampaign } from "../prepare"
import { SMS_MAX_PARTS } from "../../../lib/campaigns/sms"
import { assertCampaignSmsFits, longestSmsOf, smsPartsOf, smsVariantsOf } from "../sms-length"

const brand: Brand = {
  shopName: "Örnek Mağaza",
  logoUrl: null,
  color: "#111827",
  contactEmail: "destek@magaza.example",
  contactPhone: null,
  storefrontUrl: "https://magaza.example",
}

jest.mock("../../messaging/brand", () => ({ brandOf: jest.fn(() => Promise.resolve(brand)) }))
jest.mock("../../shop/info-values", () => ({ shopInfoValues: jest.fn(() => Promise.resolve({})) }))

const OPT_OUT = "Ret için RET yazıp 4600'e gönderin."
const OPT_OUT_EN = "To opt out, text STOP to 4600."
const UTM = "kis-indirimi-a1b2c3"

const containerWith = (english: string | null) =>
  ({
    resolve: (key: string) => {
      if (key !== PLATFORM_SETTINGS_MODULE) {
        throw new Error(`unexpected ${key}`)
      }
      return {
        getSection: (name: string) =>
          Promise.resolve(
            name === "marketing"
              ? { sms_opt_out_text: OPT_OUT, sms_opt_out_translations: { en: english } }
              : {}
          ),
      }
    },
  }) as unknown as MedusaContainer

const campaign = (more: Record<string, unknown> = {}) => ({
  channel: "sms" as const,
  subject: null,
  preheader: null,
  body: null,
  sms_text: "{ad}, kış indirimi başladı",
  utm_campaign: UTM,
  translations: { en: { subject: null, preheader: null, body: null, sms: "{ad}, winter sale" } },
  untranslated: "skip",
  ...more,
})

const textIn = async (container: MedusaContainer, locale: "tr" | "en", c = campaign()) => {
  const prepared = await withMessageLocale(locale, () =>
    prepareCampaign(container, contentIn(c, locale))
  )
  return personalise(prepared, null).sms
}

describe("a bulk text in its recipient's language (docs/27 M3)", () => {
  it("picks the language's own opt-out line, else the Turkish one", () => {
    const marketing = { sms_opt_out_text: OPT_OUT, sms_opt_out_translations: { en: OPT_OUT_EN } }
    expect(optOutLineIn(marketing, "en")).toBe(OPT_OUT_EN)
    expect(optOutLineIn(marketing, "tr")).toBe(OPT_OUT)
    expect(optOutLineIn({ ...marketing, sms_opt_out_translations: { en: null } }, "en")).toBe(
      OPT_OUT
    )
  })

  it("writes the English text with the English greeting and opt-out line", async () => {
    expect(await textIn(containerWith(OPT_OUT_EN), "en")).toBe(
      `Dear customer, winter sale. Örnek Mağaza. ${OPT_OUT_EN}`
    )
    expect(await textIn(containerWith(OPT_OUT_EN), "tr")).toBe(
      `Değerli müşterimiz, kış indirimi başladı. Örnek Mağaza. ${OPT_OUT}`
    )
  })

  it("never sends a text without a way out: no English line, the Turkish one", async () => {
    expect(await textIn(containerWith(null), "en")).toBe(
      `Dear customer, winter sale. Örnek Mağaza. ${OPT_OUT}`
    )
  })

  it("follows the campaign's rule for a recipient whose language it lacks", () => {
    const none = campaign({ translations: null })
    expect(sendLocaleOf(none, { locale: "en" })).toBe("en")
    expect(contentLocaleFor(none, "en")).toBeNull()
    expect(contentLocaleFor({ ...none, untranslated: "source" }, "en")).toBe("tr")
    expect(contentLocaleFor(campaign(), "en")).toBe("en")
    // An e-mail's English does not make a text's
    const mailOnly = campaign({
      translations: { en: { subject: "Sale", preheader: null, body: null, sms: null } },
    })
    expect(contentLocaleFor(mailOnly, "en")).toBeNull()
  })

  it("refuses an English text too long with its own line, at its own field", async () => {
    const long = `{ad} ${"a".repeat(420)}`
    const draft = {
      name: "Kış indirimi",
      channel: "sms" as const,
      audience: [],
      subject: null,
      preheader: null,
      body: null,
      sms_text: "Kısa",
      translations: { en: { subject: null, preheader: null, body: null, sms: long } },
    }
    await expect(checkContent(containerWith(OPT_OUT_EN), draft, UTM)).rejects.toMatchObject({
      safeMessage: "campaigns.sms_too_long",
      field: "translations.en.sms",
    })
    await expect(
      checkContent(
        containerWith(OPT_OUT_EN),
        { ...draft, translations: { en: { ...draft.translations.en, sms: "{ad}, sale" } } },
        UTM
      )
    ).resolves.toBeUndefined()
  })
})

describe("every text a recipient gets is held to three parts (docs/27 M3)", () => {
  // An English line far longer than the Turkish one
  const LONG_EN = `To opt out of these messages, text STOP to 4600 at no cost ${"x".repeat(20)}`
  const container = () => containerWith(LONG_EN)

  /** A Turkish text at three parts with its own line, past them with the long English one. */
  const edgeText = async (): Promise<string> => {
    for (let n = 300; n < 470; n += 1) {
      const text = `{ad} ${"a".repeat(n)}`
      const source = { sms_text: text, utm_campaign: UTM }
      if (
        (await smsPartsOf(container(), source, "tr")) <= SMS_MAX_PARTS &&
        (await smsPartsOf(container(), source, "en")) > SMS_MAX_PARTS
      ) {
        return text
      }
    }
    throw new Error("no edge text")
  }

  it("counts the Turkish sent to an English reader with the English line and greeting", async () => {
    const sms_text = await edgeText()
    const skip = { sms_text, utm_campaign: UTM, translations: null, untranslated: "skip" }
    expect(smsVariantsOf(skip).map((variant) => variant.locale)).toEqual(["tr"])
    await expect(assertCampaignSmsFits(container(), skip)).resolves.toBeUndefined()

    const source = { ...skip, untranslated: "source" }
    expect(smsVariantsOf(source)).toEqual([
      { locale: "tr", sms_text, field: "sms_text" },
      { locale: "en", sms_text, field: "sms_text" },
    ])
    await expect(assertCampaignSmsFits(container(), source)).rejects.toMatchObject({
      safeMessage: "campaigns.sms_too_long",
      field: "sms_text",
    })
    expect((await longestSmsOf(container(), source))?.parts).toBeGreaterThan(SMS_MAX_PARTS)
    expect((await longestSmsOf(container(), skip))?.parts).toBeLessThanOrEqual(SMS_MAX_PARTS)
  })

  it("refuses it on save too, when the campaign sends the Turkish to English readers", async () => {
    const draft = {
      name: "Kış indirimi",
      channel: "sms" as const,
      audience: [],
      subject: null,
      preheader: null,
      body: null,
      sms_text: await edgeText(),
      translations: null,
    }
    await expect(
      checkContent(container(), { ...draft, untranslated: "skip" }, UTM)
    ).resolves.toBeUndefined()
    await expect(
      checkContent(container(), { ...draft, untranslated: "source" }, UTM)
    ).rejects.toMatchObject({ safeMessage: "campaigns.sms_too_long", field: "sms_text" })
  })

  it("measures an English text with the English line as it is now, not as it was saved", async () => {
    const english = await edgeText()
    const campaign = {
      sms_text: "Kısa",
      utm_campaign: UTM,
      translations: { en: { subject: null, preheader: null, body: null, sms: english } },
      untranslated: "skip",
    }
    // Fits with the short English line it was written against ...
    await expect(
      assertCampaignSmsFits(containerWith(OPT_OUT_EN), campaign)
    ).resolves.toBeUndefined()
    // ... and is refused once the line grows
    await expect(assertCampaignSmsFits(container(), campaign)).rejects.toMatchObject({
      safeMessage: "campaigns.sms_too_long",
      field: "translations.en.sms",
    })
    const longest = await longestSmsOf(container(), campaign)
    expect(longest).toMatchObject({ field: "translations.en.sms" })
    expect(longest?.parts).toBeGreaterThan(SMS_MAX_PARTS)
  })
})
