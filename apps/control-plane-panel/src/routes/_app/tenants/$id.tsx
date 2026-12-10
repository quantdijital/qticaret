import { createFileRoute } from "@tanstack/react-router"
import { z } from "zod"
import { TenantPage } from "@/features/tenants/pages/tenant-page"

const key = z.string().max(80).optional().catch(undefined)

/**
 * One shop; its open tab in the address (`?part=`), and the row open in
 * place on it (docs/18 §7): a charge (`?charge=`), a limit (`?limit=`) or
 * a platform flag (`?flag=`).
 */
export const Route = createFileRoute("/_app/tenants/$id")({
  validateSearch: z.object({
    part: z.string().max(20).optional().catch(undefined),
    charge: key,
    limit: key,
    flag: key,
  }),
  component: TenantPage,
})
