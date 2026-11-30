import { z } from "@medusajs/framework/zod"

/** `GET /store/carts/:id/export-limit` takes no query: the cart id is all it reads (docs/24 D2-5). */
export const StoreGetExportLimit = z.object({}).strict()
