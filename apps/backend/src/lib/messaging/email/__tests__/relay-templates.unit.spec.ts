import { EMAIL_MARKETING_TEMPLATES } from "@qticaret/types/control-plane"
import { MESSAGE_TEMPLATES } from "../../templates"
import { relayTagOf } from "../relay"

/**
 * The relay refuses a known commercial template on the transactional
 * stream (security review B2): the list it knows must hold every
 * commercial template the shop sends, as its tag.
 */
describe("the relay's marketing templates", () => {
  it("lists every commercial template and only those", () => {
    const commercial = Object.values(MESSAGE_TEMPLATES)
      .filter((template) => template.kind === "commercial")
      .map((template) => relayTagOf(template.name))
      .sort()
    expect(commercial).toEqual([...EMAIL_MARKETING_TEMPLATES].sort())
  })
})
