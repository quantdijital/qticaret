import { describe, expect, it } from "vitest"
import { isLongPress, lockAxis, settleOffset, swipeOffset } from "./row-gesture"

describe("a phone row's finger rules", () => {
  it("decides nothing inside the slop", () => {
    expect(lockAxis(4, 5)).toBeNull()
  })

  it("is a swipe only when clearly sideways; a slanted drag stays a scroll", () => {
    expect(lockAxis(-30, 4)).toBe("x")
    expect(lockAxis(-20, 18)).toBe("y")
    expect(lockAxis(2, 40)).toBe("y")
  })

  it("follows the finger leftwards only, with rubber past the actions", () => {
    expect(swipeOffset(0, 30, 152)).toBe(0)
    expect(swipeOffset(0, -60, 152)).toBe(-60)
    expect(swipeOffset(0, -252, 152)).toBe(-177)
    expect(swipeOffset(-152, 40, 152)).toBe(-112)
  })

  it("opens past half the actions, else shuts", () => {
    expect(settleOffset(-80, 152)).toBe(-152)
    expect(settleOffset(-70, 152)).toBe(0)
    expect(settleOffset(-80, 0)).toBe(0)
  })

  it("holds a long press only when still for half a second", () => {
    expect(isLongPress(500, 3)).toBe(true)
    expect(isLongPress(450, 0)).toBe(false)
    expect(isLongPress(600, 12)).toBe(false)
  })
})
