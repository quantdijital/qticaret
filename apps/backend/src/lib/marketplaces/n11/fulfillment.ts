import { z } from "@medusajs/framework/zod"
import type { PackageRef } from "../adapter"
import type { N11Api } from "./client"
import type { N11Credentials } from "./credentials"

/**
 * N11's package status over REST (developer.n11.com, siparis-kalemlerini-
 * guncelleme-servisi): `PUT /rest/order/v1/update` `{ lines: [{ lineId }],
 * status: "Picking" }`, the only status the endpoint takes today ("others
 * to follow"). The rest of an agreed-carrier parcel is N11's: its carrier
 * reports it shipped and delivered, read back by the order poll. No invoice
 * status, no own-carrier tracking number and no label over REST
 * (capabilities `packageInvoiced: false`, `ownCarrier: "none"`); the answer
 * body is ignored, to be confirmed on a real account (F16).
 */

const anything = z.unknown()

export function n11Fulfillment(api: N11Api, credentials: N11Credentials) {
  async function acknowledge(pkg: PackageRef): Promise<void> {
    if (pkg.lines.length === 0) {
      throw new Error("n11: a package status needs its shipping lines")
    }
    await api.request(credentials, "package_write", {
      method: "PUT",
      path: ["rest", "order", "v1", "update"],
      json: {
        lines: pkg.lines.map((line) => ({
          lineId: /^\d+$/.test(line.remoteLineId) ? Number(line.remoteLineId) : line.remoteLineId,
        })),
        status: "Picking",
      },
      schema: anything,
    })
  }

  return { acknowledge }
}
