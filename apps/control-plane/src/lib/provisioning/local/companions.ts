import { existsSync } from "node:fs"
import { ProvisioningError } from "../provisioner"
import type { ShopLayout } from "./layout"
import { ownedProcessPid, panelEnv, panelProcess, startProcess, stopProcess } from "./process"
import type { ShopProcess } from "./process"
import { prepareStorefront, storefrontEnv, storefrontProcess } from "./storefront"

/**
 * What runs beside a local shop's backend on a developer's machine: its
 * panel (adr/0061 Ek 2026-11-28, Karar 8) and its storefront (Ek
 * 2026-11-29). Conveniences: one already running, a port taken (one opened
 * by hand) or the app not installed leaves the shop's start as it is.
 */

async function startCompanion(
  proc: ShopProcess,
  program: string,
  env: () => Record<string, string>,
  prepare: () => Promise<void> = () => Promise.resolve()
): Promise<void> {
  if (!existsSync(program) || (await ownedProcessPid(proc)) !== null) {
    return
  }
  try {
    await prepare()
    await startProcess(proc, env())
  } catch (error) {
    if (!(error instanceof ProvisioningError)) {
      throw error
    }
  }
}

/** The shop's panel (Vite, port + 1000) and storefront (`next dev`, port + 2000). */
export async function startCompanions(
  layout: ShopLayout,
  port: number,
  shopEnv: Readonly<Record<string, string>>
): Promise<void> {
  await startCompanion(panelProcess(layout, port), layout.panelVite, () => panelEnv(port))
  await startCompanion(
    storefrontProcess(layout, port),
    layout.storefrontNext,
    () => storefrontEnv(layout, port, shopEnv),
    () => prepareStorefront(layout)
  )
}

/** Both stopped; only a pid whose command line is this shop's is acted on. */
export async function stopCompanions(layout: ShopLayout, port: number): Promise<void> {
  await stopProcess(storefrontProcess(layout, port))
  await stopProcess(panelProcess(layout, port))
}
