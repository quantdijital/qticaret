/**
 * The shop page's tabs (stage two: six, in order of use) and the eleven
 * it had before, each sent to the tab that holds it now, so an old link
 * (`?part=usage`, a bookmark, a toast's) lands where its card is.
 */
export const SHOP_PARTS = ["general", "plan", "setup", "support", "people", "notes"] as const
export type ShopPart = (typeof SHOP_PARTS)[number]

const MOVED: Record<string, ShopPart> = {
  usage: "general",
  subscription: "plan",
  "ai-credits": "plan",
  version: "setup",
  contacts: "people",
  domains: "people",
  activity: "notes",
}

/** The tab an asked `?part=` stands for now; undefined when it names none. */
export function partOf(asked: string | undefined): ShopPart | undefined {
  if (!asked) {
    return undefined
  }
  return (SHOP_PARTS as readonly string[]).includes(asked) ? (asked as ShopPart) : MOVED[asked]
}
