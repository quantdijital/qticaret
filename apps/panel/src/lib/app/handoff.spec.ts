import { afterEach, describe, expect, it } from "vitest"
import { stashHandoff, takeHandoff } from "./handoff"

const HANDOFF = `qth1.${"a".repeat(43)}`

describe("app sign-in handoff", () => {
  afterEach(() => {
    window.sessionStorage.clear()
  })

  it("hands the stashed handoff to the same shop, once", () => {
    stashHandoff("demo", HANDOFF, true, 1_000)
    expect(takeHandoff("demo", 2_000)).toEqual({ handoff: HANDOFF, mfaRequired: true })
    expect(takeHandoff("demo", 2_000)).toBeNull()
  })

  it("never hands it to another shop, and drops it all the same", () => {
    stashHandoff("demo", HANDOFF, false, 1_000)
    expect(takeHandoff("other", 2_000)).toBeNull()
    expect(takeHandoff("demo", 2_000)).toBeNull()
  })

  it("drops it after its minute", () => {
    stashHandoff("demo", HANDOFF, false, 1_000)
    expect(takeHandoff("demo", 61_000)).toBeNull()
    stashHandoff("demo", HANDOFF, false, 1_000)
    expect(takeHandoff("demo", 60_999)).toEqual({ handoff: HANDOFF, mfaRequired: false })
  })

  it("keeps only the handoff, never anything else typed", () => {
    stashHandoff("demo", HANDOFF, false, 1_000)
    const stored = JSON.parse(
      window.sessionStorage.getItem("qticaret.app.handoff.v1") ?? "{}"
    ) as Record<string, unknown>
    expect(Object.keys(stored).sort()).toEqual(["at", "code", "handoff", "mfaRequired"])
  })

  it("reads nothing from a broken entry", () => {
    window.sessionStorage.setItem("qticaret.app.handoff.v1", "{")
    expect(takeHandoff("demo")).toBeNull()
    expect(window.sessionStorage.getItem("qticaret.app.handoff.v1")).toBeNull()
  })
})
