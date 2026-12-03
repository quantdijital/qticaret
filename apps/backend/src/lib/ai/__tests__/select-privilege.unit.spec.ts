import { featureDefinition } from "../../../modules/platform-settings/features"
import { AI_OWN_KEYS, AI_PLATFORM_CREDITS } from "../../../modules/platform-settings/features"
import { FAKE_SERVICE, aiServices } from "../registry/services"
import type { AiService } from "../registry/services"
import { findAiTask } from "../registry/tasks"
import { chooseService, usableServices } from "../select"
import type { AiConnection } from "../select"

/**
 * adr/0085 Ek 2026-12-03: AI runs on the platform's credits by default;
 * the shop's own key is a privilege the platform grants (`ai.own_keys`).
 * Every way the two flags and a stored key meet.
 */

const services = aiServices("test")
const PLATFORM: AiService = {
  ...FAKE_SERVICE,
  id: "platform",
  credentialProvider: "platform",
  funding: "platform_credit",
}
const task = findAiTask("seo_title", "test")
if (!task) {
  throw new Error("no seo_title task")
}
const key: AiConnection[] = [{ provider: "deepseek", status: "connected" }]

describe("the platform's credits by default, the own key a privilege", () => {
  it("the shop's registry: credits on, own keys off unless the platform says otherwise", () => {
    expect(featureDefinition(AI_PLATFORM_CREDITS)).toMatchObject({
      default: true,
      owner: "platform",
    })
    expect(featureDefinition(AI_OWN_KEYS)).toMatchObject({ default: false, owner: "platform" })
  })

  it.each([
    // credits, own keys, a key stored → what can run
    [true, true, true, ["deepseek", "platform"]],
    [true, true, false, ["platform"]],
    [true, false, true, ["platform"]],
    [true, false, false, ["platform"]],
    [false, true, true, ["deepseek"]],
    [false, true, false, []],
    [false, false, true, []],
    [false, false, false, []],
  ])("credits %s, own keys %s, key stored %s: %j", (platformCredits, ownKeys, stored, expected) => {
    const usable = usableServices(
      task,
      stored ? key : [],
      { ownKeys, platformCredits },
      // The platform is passed in only while its credits are connected (`aiServicesFor`)
      platformCredits ? [...services, PLATFORM] : services
    )
    expect(usable.map((each) => each.id)).toEqual(expected)
  })

  it("own keys taken away: a request for the stored key is refused, never paid with credits", () => {
    const usable = usableServices(task, key, { ownKeys: false, platformCredits: true }, [
      ...services,
      PLATFORM,
    ])
    expect(chooseService({ task, usable, requested: "deepseek" })).toEqual({
      ok: false,
      error: "ai.service_unavailable",
      alternatives: ["platform"],
    })
    // Nothing asked: the credits, the default way
    expect(chooseService({ task, usable })).toMatchObject({ ok: true, service: { id: "platform" } })
  })

  it("neither way open: no service, whatever is stored", () => {
    const usable = usableServices(task, key, { ownKeys: false, platformCredits: false }, services)
    expect(chooseService({ task, usable })).toEqual({
      ok: false,
      error: "ai.no_service",
      alternatives: [],
    })
  })
})
