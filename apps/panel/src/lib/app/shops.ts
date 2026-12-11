/**
 * The shops the app knows (adr/0094 Ek 2026-12-11 §1.3, §5): the list the
 * control plane gave for the person's e-mail, and the one in use. Nothing
 * secret: a shop's code, name and panel address. The tokens live in the
 * secure store (`tokens.ts`), never here.
 */

export interface AppShop {
  code: string
  name: string
  /** The shop's panel, served from its backend's own host (adr/0022 §4). */
  panel_url: string
}

const SHOPS_KEY = "qticaret.app.shops.v1"
const SELECTED_KEY = "qticaret.app.shop.v1"

const read = (key: string): string | null => {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

const write = (key: string, value: string | null): void => {
  try {
    if (value === null) {
      window.localStorage.removeItem(key)
    } else {
      window.localStorage.setItem(key, value)
    }
  } catch {
    // A full or blocked store: the app asks for the shop again next time
  }
}

/**
 * A panel address the app may talk to: https, or http on this machine
 * while developing. Anything else is dropped, whatever the list said.
 */
export function shopOrigin(panelUrl: string, allowLocalHttp = import.meta.env.DEV): string | null {
  try {
    const url = new URL(panelUrl)
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1"
    if (url.protocol === "https:" || (allowLocalHttp && local && url.protocol === "http:")) {
      return url.origin
    }
    return null
  } catch {
    return null
  }
}

const isShop = (value: unknown): value is AppShop => {
  const shop = value as Partial<AppShop> | null
  return (
    typeof shop?.code === "string" &&
    shop.code !== "" &&
    typeof shop.name === "string" &&
    typeof shop.panel_url === "string" &&
    shopOrigin(shop.panel_url) !== null
  )
}

export function rememberedShops(): AppShop[] {
  try {
    const list: unknown = JSON.parse(read(SHOPS_KEY) ?? "[]")
    return Array.isArray(list) ? list.filter(isShop) : []
  } catch {
    return []
  }
}

/** Adds the control plane's list to what is known; a known code takes the newer name and address. */
export function rememberShops(shops: readonly AppShop[]): AppShop[] {
  const merged = new Map(rememberedShops().map((shop) => [shop.code, shop]))
  for (const shop of shops.filter(isShop)) {
    merged.set(shop.code, { code: shop.code, name: shop.name, panel_url: shop.panel_url })
  }
  const list = [...merged.values()]
  write(SHOPS_KEY, JSON.stringify(list))
  return list
}

export function forgetShop(code: string): void {
  write(SHOPS_KEY, JSON.stringify(rememberedShops().filter((shop) => shop.code !== code)))
  if (read(SELECTED_KEY) === code) {
    write(SELECTED_KEY, null)
  }
}

export function selectedShop(): AppShop | null {
  const code = read(SELECTED_KEY)
  return rememberedShops().find((shop) => shop.code === code) ?? null
}

export function selectShop(code: string | null): void {
  write(SELECTED_KEY, code)
}
