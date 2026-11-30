import { Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { fakeSecret } from "@qticaret/testing"
import { resetAiBreakers } from "../../src/lib/ai/breaker"
import { fakeTextConnector } from "../../src/lib/ai/connectors/fake"
import type { TextRequest } from "../../src/lib/ai/connectors/types"
import { starterDesign } from "../../src/lib/email-design/transactional"
import { MESSAGE_TEMPLATES } from "../../src/lib/messaging/templates"
import { createAdminUser } from "../helpers/admin"
import { connectFake, pushPlan, storedRunsWith } from "../helpers/ai"
import { managedForThisFile } from "../helpers/control-plane"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"

jest.setTimeout(180 * 1000)

// A customer a real send would reach: none of it may go to the service
const CUSTOMER = {
  first_name: "Zeynep",
  last_name: "Gizlisoy",
  email: "zeynep.gizlisoy@example.com",
  phone: "+905321112233",
}

interface Answer {
  suggestion?: { id: string; text: string; candidates: string[] }
  message?: string
}

const TEMPLATE = "order.delivered"
const LIST = "/admin/messaging/customer-messages"

/**
 * docs/27 M3c: an order e-mail block's words on the fake service. The data
 * block is the message's subject and the block's saved words; no order,
 * customer or sample value goes. Owner and admin ask; no flag is needed;
 * a security e-mail (no block layout) is no record to ask for; the heading
 * picked is the accepted index, the server's whole text coming back.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let owner: Awaited<ReturnType<typeof createAdminUser>>
    const key = `test-key-${fakeSecret()}`
    const ask = (headers: Record<string, string>, body: Record<string, unknown>) =>
      settle(http.post<Answer>("/admin/ai/suggestions", body, { headers }))
    const names = MESSAGE_TEMPLATES[TEMPLATE].body?.names ?? []
    const starter = starterDesign(names)
    const layout = {
      ...starter,
      blocks: [
        { kind: "heading", id: "own1", text: "Paketiniz teslim edildi" },
        {
          kind: "text",
          id: "own2",
          doc: {
            type: "doc",
            content: [
              {
                type: "paragraph",
                content: [{ type: "text", text: "Ürününüzü 14 gün içinde iade edebilirsiniz." }],
              },
            ],
          },
        },
        ...starter.blocks,
      ],
    }
    const body = (block: string, locale = "tr") => ({
      task: "transactional_email_text",
      entity_type: "message_template",
      entity_id: `msgt_${locale}_${block}_${TEMPLATE}`,
    })

    managedForThisFile()

    beforeEach(async () => {
      resetAiBreakers()
      await pushPlan(http, true)
      owner = await createAdminUser(http, getContainer())
      await connectFake(http, owner.headers, key)
      await getContainer().resolve(Modules.CUSTOMER).createCustomers(CUSTOMER)
      const saved = await settle(
        http.post(`${LIST}/${TEMPLATE}/body`, { body: layout }, { headers: owner.headers })
      )
      expect(saved.status).toBe(200)
    })

    afterEach(() => {
      jest.restoreAllMocks()
    })

    /** The fake service's own answers, each request kept. */
    function watching(): TextRequest[] {
      const seen: TextRequest[] = []
      const complete = fakeTextConnector.complete.bind(fakeTextConnector)
      jest.spyOn(fakeTextConnector, "complete").mockImplementation((request) => {
        seen.push(request)
        return complete(request)
      })
      return seen
    }

    it("writes from the message and the block's saved words, nothing of an order or a person", async () => {
      const seen = watching()
      const answered = await ask(owner.headers, body("own2"))
      expect(answered.status).toBe(201)
      const words = JSON.parse(answered.data.suggestion?.text ?? "{}") as { headings?: string[] }
      expect(words.headings).toHaveLength(3)

      const request = seen[0]
      expect(request?.json).toBe(true)
      expect(request?.system).toContain("reklam değildir")
      expect(request?.data).toContain("Ürününüzü 14 gün içinde iade edebilirsiniz.")
      expect(request?.data).toContain('"language":"Türkçe"')
      // The preview's made-up order (its number, customer, carrier, tracking) never goes
      const sample: Record<string, unknown> = { ...MESSAGE_TEMPLATES[TEMPLATE].sample }
      for (const value of Object.values(sample)) {
        if (typeof value === "string" && value.length >= 4) {
          expect(request?.data).not.toContain(value)
        }
      }
      for (const leak of [...Object.values(CUSTOMER), owner.email]) {
        expect(request?.data).not.toContain(leak)
        expect(request?.system).not.toContain(leak)
      }
      for (const leak of Object.values(CUSTOMER)) {
        expect(await storedRunsWith(getContainer(), leak)).toBe(0)
      }

      // The heading picked is its place among the three; the whole JSON comes back
      const takeAt = (candidate_index: number) =>
        settle(
          http.post<{ suggestion: { text: string; candidate_index: number }; message?: string }>(
            `/admin/ai/suggestions/${answered.data.suggestion?.id ?? ""}/accept`,
            { candidate_index },
            { headers: owner.headers }
          )
        )
      const unknown = await takeAt(3)
      expect([unknown.status, unknown.data.message]).toEqual([400, "ai.candidate_unknown"])
      const taken = await takeAt(1)
      expect(taken.status).toBe(200)
      expect(taken.data.suggestion.text).toBe(answered.data.suggestion?.text)
    })

    it("lets only owner and admin ask, for a laid-out message's block only", async () => {
      const admin = await createAdminUser(http, getContainer(), "admin")
      const operations = await createAdminUser(http, getContainer(), "operations")
      const readonly = await createAdminUser(http, getContainer(), "readonly")

      expect((await ask(admin.headers, body("own1"))).status).toBe(201)
      expect((await ask(operations.headers, body("own1"))).status).toBe(403)
      expect((await ask(readonly.headers, body("own1"))).status).toBe(403)

      // A block not saved yet: asked all the same, with no words of its own
      expect((await ask(owner.headers, body("fresh123", "en"))).status).toBe(201)
      // A security e-mail has no block layout: no record to ask for
      const locked = await ask(owner.headers, {
        ...body("own1"),
        entity_id: "msgt_tr_own1_account.password_reset",
      })
      expect([locked.status, locked.data.message]).toEqual([400, "ai.unknown_entity"])
      // The task is asked for an order e-mail's block only, and the block's id only so
      const campaign = await ask(owner.headers, { ...body("own1"), entity_type: "campaign" })
      expect(campaign.status).toBe(400)
      const shape = await ask(owner.headers, { ...body("own1"), entity_id: "msgt_tr_x_order" })
      expect(shape.status).toBe(400)
    })
  },
})
