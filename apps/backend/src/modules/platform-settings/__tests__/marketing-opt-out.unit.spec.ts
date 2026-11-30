import { mergePatch } from "../sections/define"
import { marketingSection, optOutNumbersMatch } from "../sections/marketing"

const { full, defaults } = marketingSection

const saved = (body: Record<string, unknown>) => full.safeParse(mergePatch(defaults, body))

const TR = "Ret için RET yazıp 4609'a gönderin."

describe("marketing section: the English opt-out line (docs/27 M3)", () => {
  it("takes an English line that leads to the Turkish line's number", () => {
    const parsed = saved({
      sms_opt_out_text: TR,
      sms_opt_out_translations: { en: "To opt out, text STOP to 4609." },
    })
    expect(parsed.success).toBe(true)
  })

  it("refuses an English line with another number, or none, at its own field", () => {
    for (const en of ["To opt out, text STOP to 4600.", "To opt out, reply STOP."]) {
      const parsed = saved({ sms_opt_out_text: TR, sms_opt_out_translations: { en } })
      expect(parsed.success).toBe(false)
      expect(parsed.error?.issues[0]).toMatchObject({
        message: "platform_settings.opt_out_number_mismatch",
        path: ["sms_opt_out_translations", "en"],
      })
    }
  })

  it("has nothing to match without either line, or numbers shorter than four digits", () => {
    expect(saved({ sms_opt_out_text: TR, sms_opt_out_translations: { en: "" } }).success).toBe(true)
    expect(
      saved({ sms_opt_out_text: null, sms_opt_out_translations: { en: "Text STOP to 1" } }).success
    ).toBe(true)
    expect(optOutNumbersMatch("RET yazıp 123'e gönderin", "Text STOP")).toBe(true)
  })

  it("wants every long number of the Turkish line, as a whole number", () => {
    const turkish = "RET yazıp 4609'a gönderin ya da 08501234567'yi arayın"
    expect(optOutNumbersMatch(turkish, "Text STOP to 4609 or call 08501234567")).toBe(true)
    expect(optOutNumbersMatch(turkish, "Text STOP to 4609")).toBe(false)
    expect(optOutNumbersMatch("RET 4609", "Text STOP to 46090")).toBe(false)
  })
})
