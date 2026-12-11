import { selectShop } from "./shops"

/**
 * Where the app starts over (a seam for the tests). The SDK and the
 * connection read the chosen shop once at start (`lib/connection.ts`),
 * so another shop means a fresh start, not a navigation.
 */
export const appRestart = {
  go: () => {
    window.location.replace("/")
  },
}

/** Opens the app on another shop; null shows the entry screens (to add one). */
export function switchShop(code: string | null): void {
  selectShop(code)
  appRestart.go()
}
