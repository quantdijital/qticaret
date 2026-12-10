import { IMPORT_SCAN_MAX_AGE_MS, scanIsStale } from "../types"

/** PR #690 review O2: no import starts from a scan older than a day. */

const now = new Date("2026-12-04T12:00:00Z")

it("takes a scan up to a day old", () => {
  expect(scanIsStale(new Date(now.getTime() - IMPORT_SCAN_MAX_AGE_MS), now)).toBe(false)
  expect(scanIsStale(new Date(now.getTime() - 60_000), now)).toBe(false)
})

it("refuses one past a day, or one with no scan time", () => {
  expect(scanIsStale(new Date(now.getTime() - IMPORT_SCAN_MAX_AGE_MS - 1), now)).toBe(true)
  expect(scanIsStale(null, now)).toBe(true)
})
