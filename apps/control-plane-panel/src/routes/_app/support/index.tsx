import { createFileRoute } from "@tanstack/react-router"
import { z } from "zod"
import { SUPPORT_CATEGORIES } from "@qticaret/types/control-plane"
import { SUPPORT_FILTER_STATES, SUPPORT_PAGE_MAX } from "@/features/support/api"
import { SupportPage } from "@/features/support/pages/support-page"

// The list's filters and page in the address (docs/18 §7): a link, a reload or the back button keeps them
const search = z.object({
  state: z.enum(SUPPORT_FILTER_STATES).catch("open").default("open"),
  tenant: z
    .string()
    .regex(/^[A-Za-z0-9_]{1,64}$/)
    .optional()
    .catch(undefined),
  category: z.enum(SUPPORT_CATEGORIES).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(SUPPORT_PAGE_MAX).catch(1).default(1),
})

/** Destek talepleri (adr/0061 Ek "Destek talepleri"): every shop's requests, every role reads them. */
export const Route = createFileRoute("/_app/support/")({
  validateSearch: search,
  component: SupportPage,
})
