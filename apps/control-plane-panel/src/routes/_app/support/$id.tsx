import { createFileRoute, redirect } from "@tanstack/react-router"
import { z } from "zod"
import { RequestPage } from "@/features/support/pages/request-page"

const ID = /^[A-Za-z0-9_]{1,64}$/

/**
 * One support request as a conversation of its own (adr/0061 Ek "Destek
 * talepleri"). `?shop=`: opened from that shop's "Destek" tab, which the
 * back link returns to; otherwise it returns to the inbox.
 */
export const Route = createFileRoute("/_app/support/$id")({
  validateSearch: z.object({ shop: z.string().regex(ID).optional().catch(undefined) }),
  beforeLoad: ({ params }) => {
    if (!ID.test(params.id)) {
      throw redirect({ to: "/support" })
    }
  },
  component: RequestPage,
})
