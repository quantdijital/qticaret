import { goToPanelEntry } from "@/lib/panel-entry"

// Read per request: the entry's address and the shop's number are not built in
export const dynamic = "force-dynamic"

/** The panel shortcut (owner decision 2026-11-29): on to the platform's panel entry, else a 404. */
export default async function PanelShortcut(): Promise<never> {
  return await goToPanelEntry()
}
