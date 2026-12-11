import { generateKeyPairSync } from "node:crypto"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { signDocument, signerFromPrivateKey } from "@qticaret/server-kit"
import type { Ed25519Signer } from "@qticaret/server-kit"
import { RESEND_REPORT_PATH, RESEND_REPORT_PURPOSE } from "@qticaret/types/control-plane"
import type { ResendReportDocument } from "@qticaret/types/control-plane"
import { TENANT_ID } from "@qticaret/types/control-plane/testing"
import { MESSAGING_MODULE } from "../../src/modules/messaging"
import type MessagingModuleService from "../../src/modules/messaging/service"
import { cp, managedForThisFile } from "../helpers/control-plane"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"

jest.setTimeout(240 * 1000)

let next = 0

const report = (changes: Partial<ResendReportDocument> = {}): ResendReportDocument => {
  next += 1
  return {
    version: 1,
    tenant_id: TENANT_ID,
    event_id: `msg_cpreport${String(next)}${String(Date.now())}`,
    event_type: "email.bounced",
    reason: "bounce",
    detail: "General",
    recipients: [`geri-donen-${String(next)}@example.com`],
    issued_at: Math.floor(Date.now() / 1000),
    ...changes,
  }
}

const signed = (document: ResendReportDocument, signer: Ed25519Signer = cp) => ({
  document,
  ...signDocument(RESEND_REPORT_PURPOSE, document, signer),
})

/**
 * adr/0036 Ek 2026-12-11: the control plane hands the shop a Resend report
 * about its own send (the shared account's one webhook is the control
 * plane's). Signed with the control plane's key, this shop's, fresh; the
 * addresses are suppressed once per Resend event id, as `/hooks/resend`
 * does. The shop is managed only inside this file.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    const push = (body: unknown) =>
      settle(
        http.post<{ ok?: boolean; duplicate?: boolean; message?: string }>(RESEND_REPORT_PATH, body)
      )
    const listed = (address: string) =>
      getContainer()
        .resolve<MessagingModuleService>(MESSAGING_MODULE)
        .isSuppressed("email", address)

    describe("unmanaged", () => {
      it("answers 404 and lists nothing", async () => {
        const document = report()
        const answer = await push(signed(document))

        expect([answer.status, answer.data.message]).toEqual([404, "control_plane.unmanaged"])
        expect(await listed(document.recipients[0] ?? "")).toBe(false)
      })
    })

    describe("managed", () => {
      managedForThisFile()

      it("suppresses a hard bounce's address once, a complaint's too", async () => {
        const bounce = report()
        const first = await push(signed(bounce))
        const again = await push(signed(bounce))
        const complaint = report({
          event_type: "email.complained",
          reason: "complaint",
          detail: null,
        })
        const complained = await push(signed(complaint))

        expect([first.status, first.data]).toEqual([200, { ok: true, duplicate: false }])
        expect([again.status, again.data]).toEqual([200, { ok: true, duplicate: true }])
        expect(complained.status).toBe(200)
        expect(await listed(bounce.recipients[0] ?? "")).toBe(true)
        expect(await listed(complaint.recipients[0] ?? "")).toBe(true)
      })

      it("refuses another key, another shop's report, an old one and an unknown field", async () => {
        const stranger = signerFromPrivateKey(generateKeyPairSync("ed25519").privateKey)
        const cases: [unknown, number, string][] = [
          [signed(report(), stranger), 401, "signature.unknown_key"],
          [{ ...signed(report(), stranger), kid: cp.kid }, 401, "signature.invalid"],
          [
            signed(report({ tenant_id: "ten_01JOTHERSHOP000000000000" })),
            403,
            "control_plane.wrong_tenant",
          ],
          [
            signed(report({ issued_at: Math.floor(Date.now() / 1000) - 10 * 60 })),
            409,
            "control_plane.document_stale",
          ],
        ]
        for (const [body, status, message] of cases) {
          const answer = await push(body)
          expect([answer.status, answer.data.message]).toEqual([status, message])
        }
        const extra = await push({ ...signed(report()), note: "x" })
        expect(extra.status).toBe(400)
        // A plan document's signature never passes as a report
        const document = report()
        const plan = await push({ document, ...signDocument("plan", document, cp) })
        expect([plan.status, plan.data.message]).toEqual([401, "signature.invalid"])
        expect(await listed(document.recipients[0] ?? "")).toBe(false)
      })
    })
  },
})
