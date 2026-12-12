import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { codeSummary } from "@qticaret/server-kit"
import { syncEdgeMapsLocked } from "../lib/domains/edge-maps-sync"

/**
 * The platform nginx's own-domain maps kept in step with the records
 * (lib/domains/edge-maps-sync.ts): every minute, so a change the request
 * did not carry through (a shop closed, Docker not answering) follows
 * within one. Writes and reloads only when the maps changed.
 */
export default async function edgeMapsJob(container: MedusaContainer): Promise<void> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const result = await syncEdgeMapsLocked(container)
    if (result.state === "written") {
      logger.info(`cp.edge_maps ${JSON.stringify(result)}`)
    }
  } catch (error) {
    logger.warn(`cp.edge_maps_failed ${JSON.stringify({ err: codeSummary(error) })}`)
  }
}

export const config = {
  name: "cp-edge-maps",
  schedule: "* * * * *",
}
