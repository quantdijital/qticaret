// A phone's control holds this many views at most, and about this many letters on a 360 px
// screen at 13 px before a name is cut; past either the last place opens the rest
const PHONE_SEGMENTS = 4
const PHONE_LETTERS = 32

/** How many views stand in the control; the rest go behind "Diğer" (counted in the letters). */
export function inlineCount(labels: string[], more: string): number {
  const fits = (count: number) =>
    labels.slice(0, count).join("").length + (count < labels.length ? more.length : 0) <=
    PHONE_LETTERS
  if (labels.length <= PHONE_SEGMENTS && fits(labels.length)) {
    return labels.length
  }
  let count = Math.min(labels.length, PHONE_SEGMENTS) - 1
  while (count > 1 && !fits(count)) {
    count -= 1
  }
  return count
}
