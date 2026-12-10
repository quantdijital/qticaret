/**
 * The shops a staff member looked at last, on this browser only, for the
 * command palette's "Son bakılanlar": no personal data (the name, Mağaza
 * No and address the list already shows), at most eight, newest first.
 */
export interface RecentShop {
  id: string
  name: string
  shop_no: string
  address: string
}

const KEY = "cp.recent-shops"
const MAX = 8

function read(): RecentShop[] {
  try {
    const raw = window.localStorage.getItem(KEY)
    const value: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(value)
      ? value.filter(
          (each): each is RecentShop =>
            typeof each === "object" &&
            each !== null &&
            typeof (each as RecentShop).id === "string" &&
            typeof (each as RecentShop).name === "string"
        )
      : []
  } catch {
    return []
  }
}

export const recentShops = (): RecentShop[] => read()

export function rememberShop(shop: RecentShop): void {
  const next = [shop, ...read().filter((each) => each.id !== shop.id)].slice(0, MAX)
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // A full or closed storage: the palette only shows fewer recent shops
  }
}

/** Turkish-aware, accent-blind: "isik" finds "Işık". */
export const fold = (text: string): string =>
  text.toLocaleLowerCase("tr").normalize("NFD").replace(/\p{M}/gu, "").replace(/ı/g, "i")

export const matches = (query: string, ...texts: (string | null | undefined)[]): boolean => {
  const asked = fold(query.trim())
  return (
    asked === "" ||
    texts.some((text) => text !== null && text !== undefined && fold(text).includes(asked))
  )
}
