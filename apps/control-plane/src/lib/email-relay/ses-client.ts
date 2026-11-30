import {
  CreateEmailIdentityCommand,
  CreateTenantCommand,
  CreateTenantResourceAssociationCommand,
  DeleteEmailIdentityCommand,
  DeleteTenantCommand,
  DeleteTenantResourceAssociationCommand,
  GetEmailIdentityCommand,
  PutEmailIdentityMailFromAttributesCommand,
  PutTenantSuppressionAttributesCommand,
  SESv2Client,
  SendEmailCommand,
} from "@aws-sdk/client-sesv2"
import { ignoreExisting, ignoreMissing } from "./retire"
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

/** A connection SES does not take within this is given up. */
export const SES_CONNECT_TIMEOUT_MS = 5_000
/** A socket idle this long is given up (each of the two attempts). */
export const SES_REQUEST_TIMEOUT_MS = 20_000
/** One call, both attempts and their wait, at most: far below the relay's stale claim (10 min). */
export const SES_CALL_TIMEOUT_MS = 60_000

/**
 * The client's settings: two attempts, each with its own connect and idle
 * timeout, so a hung SES never holds a relay claim past `STALE_CLAIM_MS`
 * (which would let the shop's retry send a second e-mail).
 */
export function sesClientConfig(options: SesClientOptions) {
  return {
    region: options.region,
    credentials: { accessKeyId: options.accessKeyId, secretAccessKey: options.secretAccessKey },
    maxAttempts: 2,
    requestHandler: {
      connectionTimeout: SES_CONNECT_TIMEOUT_MS,
      requestTimeout: SES_REQUEST_TIMEOUT_MS,
    },
  }
}

export function createSesClient(options: SesClientOptions): SesApi {
  const client = new SESv2Client(sesClientConfig(options))
  const bounded = () => ({ abortSignal: AbortSignal.timeout(SES_CALL_TIMEOUT_MS) })
  return {
    createTenant: async (tenantName) => {
      await client.send(
        new CreateTenantCommand({
          TenantName: tenantName,
          SuppressionAttributes: {
            SuppressionScope: "TENANT",
            SuppressedReasons: ["BOUNCE", "COMPLAINT"],
          },
        }),
        bounded()
      )
    },
    deleteTenant: async (tenantName) => {
      await ignoreMissing(() =>
        client.send(new DeleteTenantCommand({ TenantName: tenantName }), bounded())
      )
    },
    createDomainIdentity: async (domain) => {
      const answer = await client.send(
        new CreateEmailIdentityCommand({ EmailIdentity: domain }),
        bounded()
      )
      return { dkimTokens: answer.DkimAttributes?.Tokens ?? [] }
    },
    deleteIdentity: async (domain) => {
      await ignoreMissing(() =>
        client.send(new DeleteEmailIdentityCommand({ EmailIdentity: domain }), bounded())
      )
    },
    setMailFrom: async (domain, mailFromDomain) => {
      await client.send(
        new PutEmailIdentityMailFromAttributesCommand({
          EmailIdentity: domain,
          MailFromDomain: mailFromDomain,
          BehaviorOnMxFailure: "USE_DEFAULT_VALUE",
        }),
        bounded()
      )
    },
    associate: async (tenantName, resourceArn) => {
      await client.send(
        new CreateTenantResourceAssociationCommand({
          TenantName: tenantName,
          ResourceArn: resourceArn,
        }),
        bounded()
      )
    },
    disassociate: async (tenantName, resourceArn) => {
      await ignoreMissing(() =>
        client.send(
          new DeleteTenantResourceAssociationCommand({
            TenantName: tenantName,
            ResourceArn: resourceArn,
          }),
          bounded()
        )
      )
    },
    ensureTenant: async (tenantName) => {
      // Review O-1: no reason SES suppresses for; the stops are ours, per shop and target
      const existed = await ignoreExisting(() =>
        client.send(
          new CreateTenantCommand({
            TenantName: tenantName,
            SuppressionAttributes: { SuppressionScope: "TENANT", SuppressedReasons: [] },
          }),
          bounded()
        )
      )
      if (existed) {
        await client.send(
          new PutTenantSuppressionAttributesCommand({
            TenantName: tenantName,
            SuppressionScope: "TENANT",
            SuppressedReasons: [],
          }),
          bounded()
        )
      }
    },
    ensureAssociated: async (tenantName, resourceArn) =>
      !(await ignoreExisting(() =>
        client.send(
          new CreateTenantResourceAssociationCommand({
            TenantName: tenantName,
            ResourceArn: resourceArn,
          }),
          bounded()
        )
      )),
    identityVerified: async (domain) => {
      const answer = await client.send(
        new GetEmailIdentityCommand({ EmailIdentity: domain }),
        bounded()
      )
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
        }),
        bounded()
      )
      if (!answer.MessageId) {
        throw new Error("ses: no message id")
      }
      return { messageId: answer.MessageId }
    },
    // docs/27 M6: a forward, its MIME as rewritten (`lib/email-forwarding/rewrite.ts`)
    sendRaw: async (input) => {
      const answer = await client.send(
        new SendEmailCommand({
          TenantName: input.tenantName,
          ConfigurationSetName: input.configurationSet,
          // Review D-1: SES checks the tenant may use this address's identity
          FromEmailAddress: input.from,
          Destination: { ToAddresses: [input.to] },
          // A Buffer is a Uint8Array: no third copy of a forward (review D1)
          Content: { Raw: { Data: input.raw } },
          EmailTags: Object.entries(input.tags).map(([Name, Value]) => ({ Name, Value })),
        }),
        bounded()
      )
      if (!answer.MessageId) {
        throw new Error("ses: no message id")
      }
      return { messageId: answer.MessageId }
    },
  }
}
