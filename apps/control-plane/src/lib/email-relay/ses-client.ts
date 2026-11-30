import {
  CreateEmailIdentityCommand,
  CreateTenantCommand,
  CreateTenantResourceAssociationCommand,
  DeleteEmailIdentityCommand,
  DeleteTenantCommand,
  DeleteTenantResourceAssociationCommand,
  GetEmailIdentityCommand,
  PutEmailIdentityMailFromAttributesCommand,
  SESv2Client,
  SendEmailCommand,
} from "@aws-sdk/client-sesv2"
import type { SesApi } from "./ses-api"

/**
 * The real SES (AWS SDK v3, `@aws-sdk/client-sesv2`), checked against the
 * SDK's own types (3.1169) and https://docs.aws.amazon.com/ses/latest/dg/tenants.html:
 * `CreateTenant` with `SuppressionAttributes.SuppressionScope=TENANT`,
 * `CreateTenantResourceAssociation` by ARN, `SendEmail` with `TenantName`,
 * `ConfigurationSetName` and `EmailTags`. The keys come from the control
 * plane's environment only (`ses-env.ts`) and never leave this process.
 */

export interface SesClientOptions {
  region: string
  accessKeyId: string
  secretAccessKey: string
}

const UTF8 = "UTF-8"

export function createSesClient(options: SesClientOptions): SesApi {
  const client = new SESv2Client({
    region: options.region,
    credentials: { accessKeyId: options.accessKeyId, secretAccessKey: options.secretAccessKey },
    maxAttempts: 2,
  })
  return {
    createTenant: async (tenantName) => {
      await client.send(
        new CreateTenantCommand({
          TenantName: tenantName,
          SuppressionAttributes: {
            SuppressionScope: "TENANT",
            SuppressedReasons: ["BOUNCE", "COMPLAINT"],
          },
        })
      )
    },
    deleteTenant: async (tenantName) => {
      await client.send(new DeleteTenantCommand({ TenantName: tenantName }))
    },
    createDomainIdentity: async (domain) => {
      const answer = await client.send(new CreateEmailIdentityCommand({ EmailIdentity: domain }))
      return { dkimTokens: answer.DkimAttributes?.Tokens ?? [] }
    },
    deleteIdentity: async (domain) => {
      await client.send(new DeleteEmailIdentityCommand({ EmailIdentity: domain }))
    },
    setMailFrom: async (domain, mailFromDomain) => {
      await client.send(
        new PutEmailIdentityMailFromAttributesCommand({
          EmailIdentity: domain,
          MailFromDomain: mailFromDomain,
          BehaviorOnMxFailure: "USE_DEFAULT_VALUE",
        })
      )
    },
    associate: async (tenantName, resourceArn) => {
      await client.send(
        new CreateTenantResourceAssociationCommand({
          TenantName: tenantName,
          ResourceArn: resourceArn,
        })
      )
    },
    disassociate: async (tenantName, resourceArn) => {
      await client.send(
        new DeleteTenantResourceAssociationCommand({
          TenantName: tenantName,
          ResourceArn: resourceArn,
        })
      )
    },
    identityVerified: async (domain) => {
      const answer = await client.send(new GetEmailIdentityCommand({ EmailIdentity: domain }))
      return answer.VerifiedForSendingStatus === true
    },
    send: async (input) => {
      const answer = await client.send(
        new SendEmailCommand({
          TenantName: input.tenantName,
          ConfigurationSetName: input.configurationSet,
          FromEmailAddress: input.from,
          Destination: { ToAddresses: [input.to] },
          ...(input.replyTo ? { ReplyToAddresses: [input.replyTo] } : {}),
          Content: {
            Simple: {
              Subject: { Data: input.subject, Charset: UTF8 },
              Body: {
                Html: { Data: input.html, Charset: UTF8 },
                ...(input.text === "" ? {} : { Text: { Data: input.text, Charset: UTF8 } }),
              },
              ...(input.headers.length > 0
                ? {
                    Headers: input.headers.map(({ name, value }) => ({ Name: name, Value: value })),
                  }
                : {}),
            },
          },
          EmailTags: Object.entries(input.tags).map(([Name, Value]) => ({ Name, Value })),
        })
      )
      if (!answer.MessageId) {
        throw new Error("ses: no message id")
      }
      return { messageId: answer.MessageId }
    },
  }
}
