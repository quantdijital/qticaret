import type { MedusaContainer } from "@medusajs/framework/types"
import { emailDnsRecordSchema } from "@qticaret/types/control-plane"
import type { EmailSenderView } from "@qticaret/types/control-plane"
import { emailSendingIn } from "../../workflows/modules"

/**
 * A shop's sender as its panel and the staff see it (docs/27 M1): the
 * domain, its status and the DNS records to add. Nothing of SES's own
 * (tenant name, ARNs) and no key.
 */
export async function emailSenderView(
  container: Pick<MedusaContainer, "resolve">,
  tenantId: string
): Promise<EmailSenderView> {
  const [row] = await emailSendingIn(container).listEmailSenders(
    { tenant_id: tenantId },
    { take: 1 }
  )
  if (!row) {
    return { sender: null }
  }
  const records = emailDnsRecordSchema.array().safeParse(row.dns_records)
  return {
    sender: {
      domain: row.domain,
      status: row.status,
      records: records.success ? records.data : [],
    },
  }
}
