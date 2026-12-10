/** The day's end in Istanbul, as the control plane takes a moment. */
export const endOfDay = (day: string): string => new Date(`${day}T23:59:59+03:00`).toISOString()

/** A moment's day in Istanbul, `YYYY-MM-DD`. */
export const dayOf = (iso: string): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date(iso))

export const today = (): string => dayOf(new Date().toISOString())
