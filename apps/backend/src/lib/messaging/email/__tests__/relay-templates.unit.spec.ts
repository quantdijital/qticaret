import {
  EMAIL_MARKETING_TEMPLATES,
  EMAIL_TRANSACTIONAL_TEMPLATES,
} from "@qticaret/types/control-plane"
import { MESSAGE_TEMPLATES } from "../../templates"
import { relayTagOf } from "../relay"

/**
 * The relay refuses a known commercial template on the transactional
 * stream (security review B2) and sends on it only the transactional
 * templates it knows (security review DÜŞÜK-1): its two lists must hold
 * every template the shop sends, as its tag, each on its own side.
 */
const tagsOf = (kind: "commercial" | "transactional"): string[] =>
  Object.values(MESSAGE_TEMPLATES)
    .filter((template) => (template.kind === "commercial") === (kind === "commercial"))
    .map((template) => relayTagOf(template.name))
    .sort()

describe("the relay's template lists", () => {
  it("lists every commercial template and only those", () => {
    expect(tagsOf("commercial")).toEqual([...EMAIL_MARKETING_TEMPLATES].sort())
  })

  it("lists every transactional template and only those", () => {
    expect(tagsOf("transactional")).toEqual([...EMAIL_TRANSACTIONAL_TEMPLATES].sort())
  })
})
