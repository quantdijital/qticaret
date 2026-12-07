import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query"
import { z } from "zod"
import { mailboxViewReadSchema } from "@qticaret/types/control-plane"
import type { MailboxView } from "@qticaret/types/control-plane"
import { withStrictReauth } from "@/lib/reauth"
import { sdk } from "@/lib/sdk"

/**
 * The shop's mailboxes on its own domain (docs/27 M7) as the backend
 * answers them (`GET|POST /admin/messaging/mailboxes`): the control
 * plane's view (domain, MX, DNS records, rights, mailboxes and their
 * use). `{ available: false }`: the control plane is silent; `mailboxes`
 * null: not offered here, the card draws nothing. A change asks the owner
 * to prove it again (428, `withReauth`) and answers the new view and, when
 * the platform made the password, that password once: it is shown in one
 * dialog and kept nowhere (the mutation keeps nothing once done).
 */

export const mailboxesAnswerSchema = z.discriminatedUnion("available", [
  z.object({ available: z.literal(false) }),
  z.object({
    available: z.literal(true),
    mailboxes: mailboxViewReadSchema.nullable(),
    password_once: z.string().nullable().optional(),
  }),
])
export type MailboxesAnswer = z.infer<typeof mailboxesAnswerSchema>
export type { MailboxView }

export const MAILBOXES_KEY = ["messaging", "mailboxes"] as const

/** Who reads them (owner, admin: `permission-rules.ts`); others never ask. */
export const mayReadMailboxes = (role: string | null | undefined): boolean =>
  role === "owner" || role === "admin"

export const mailboxesQuery = () =>
  queryOptions({
    queryKey: MAILBOXES_KEY,
    queryFn: async () =>
      mailboxesAnswerSchema.parse(await sdk.client.fetch("/admin/messaging/mailboxes")),
    staleTime: 30_000,
  })

/** One change as the panel sends it; the requester of more mailboxes is the session's. */
export type MailboxChange =
  | { action: "enable" | "check" | "disable" }
  | { action: "create"; local_part: string; name: string; password: string | null }
  | { action: "reset_password"; mailbox_id: string; password: string | null }
  | { action: "delete"; mailbox_id: string }
  | { action: "order"; count: number }

/** A change; answers the password the platform made (null when it made none). */
export function useMailboxChange() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (change: MailboxChange): Promise<string | null> => {
      const answer = await withStrictReauth((extra) =>
        sdk.client.fetch<unknown>("/admin/messaging/mailboxes", {
          method: "POST",
          body: change,
          ...extra,
        })
      )
      const parsed = mailboxesAnswerSchema.parse(answer)
      if (parsed.available) {
        client.setQueryData(MAILBOXES_KEY, { available: true, mailboxes: parsed.mailboxes })
        return parsed.password_once ?? null
      }
      return null
    },
    // A password never stays in the query cache
    gcTime: 0,
    onError: () => client.invalidateQueries({ queryKey: MAILBOXES_KEY }),
  })
}

/** Megabytes as people read them: "1,2 GB" from 1024 up. */
export function formatMegabytes(mb: number, locale: string): string {
  if (mb >= 1024) {
    return `${(mb / 1024).toLocaleString(locale, { maximumFractionDigits: 1 })} GB`
  }
  return `${mb.toLocaleString(locale)} MB`
}
