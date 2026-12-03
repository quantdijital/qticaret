import { goToPanelEntry } from "@/lib/panel-entry"

// Read per request: the panel's address is the server's setting, not built in
export const dynamic = "force-dynamic"

/** The panel shortcut (adr/0091 addendum 2026-12-02): on to the shop's own panel, else a 404. */
export default function PanelShortcut(): never {
  return goToPanelEntry()
}
