import { createApiKeysWorkflow } from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { fakeSecret } from "@qticaret/testing"
import { resetAiBreakers } from "../../src/lib/ai/breaker"
import { fakeTextConnector } from "../../src/lib/ai/connectors/fake"
import type { TextRequest } from "../../src/lib/ai/connectors/types"
import { createAdminUser } from "../helpers/admin"
import { connectFake, pushPlan } from "../helpers/ai"
import { managedForThisFile } from "../helpers/control-plane"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { createStorefront } from "../helpers/storefront"
import type { Storefront } from "../helpers/storefront"

jest.setTimeout(180 * 1000)

const doc = (text: string) => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
})

/** The fake's English for each Turkish text the post holds. */
const ENGLISH: Record<string, string> = {
  "Bıçak bakımı": "Knife care",
  "Kısa özet": "A short summary",
  "Bıçağınızı kuru tutun.": "Keep your knife dry.",
}

interface Translation {
  entity_type: string
  entity_id: string
  locale: string
  status: "pending_review" | "refused" | "failed"
  proposal_id: string | null
}

interface TranslationView {
  locale: string
  translation: Record<string, unknown>
  translation_status: string | null
}

interface Slugs {
  slugs: Record<string, { slug: string } | null>
}

interface Approved {
  locale: string
  results: { entity_type: string; entity_id: string; status: string; error?: string }[]
}

/** The segments sent (`t1`, `t2`, …) with their Turkish, read from the data block. */
function segmentsOf(request: TextRequest | undefined): { label: string; value: string }[] {
  const block = JSON.parse(request?.data ?? "{}") as {
    data?: { segments?: { label: string; value: string }[] }
  }
  return block.data?.segments ?? []
}

/**
 * docs/24 C7, K14: "Yapay zekâyla çevir" on the fake service. The AI's
 * translation waits as `pending_review`: the store does not serve it and
 * its slug is not written until a person approves it, each record named.
 * An answer the gate refuses writes nothing; a role without the task, an
 * API key and a repeated record are refused.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let owner: { headers: Record<string, string> }
    let store: Storefront
    const key = `test-key-${fakeSecret()}`

    const post = <T>(url: string, body: unknown, headers = owner.headers) =>
      settle(http.post<T & { message?: string }>(url, body, { headers }))
    const adminGet = <T>(url: string) => settle(http.get<T>(url, { headers: owner.headers }))
    const storeGet = <T>(url: string) =>
      settle(http.get<T & { message?: string }>(url, { headers: store.headers }))
    const translate = (id: string, headers = owner.headers) =>
      post<{ translation: Translation }>(
        "/admin/translations/ai",
        { entity_type: "post", ids: [id], locale: "en" },
        headers
      )
    const approve = (ids: string[], headers = owner.headers) =>
      post<Approved>(
        "/admin/translations/approve",
        { locale: "en", records: ids.map((id) => ({ entity_type: "post", entity_id: id })) },
        headers
      )

    const createPost = async () => {
      const created = await post<{ entry: { id: string } }>("/admin/content", {
        kind: "post",
        title: "Bıçak bakımı",
        status: "published",
        excerpt: "Kısa özet",
        body: doc("Bıçağınızı kuru tutun."),
      })
      expect(created.status).toBe(201)
      return created.data.entry.id
    }

    /** The fake answers every segment through `english`; what was sent is kept. */
    function answering(english: (turkish: string) => string): TextRequest[] {
      const seen: TextRequest[] = []
      jest.spyOn(fakeTextConnector, "complete").mockImplementation((request) => {
        seen.push(request)
        const segments = Object.fromEntries(
          segmentsOf(request).map((each) => [each.label, english(each.value)])
        )
        return Promise.resolve({
          text: JSON.stringify({ segments }),
          usage: { inputTokens: 10, outputTokens: 10 },
        })
      })
      return seen
    }

    managedForThisFile()

    beforeEach(async () => {
      resetAiBreakers()
      await pushPlan(http, true)
      owner = await createAdminUser(http, getContainer())
      store = await createStorefront(getContainer())
      await connectFake(http, owner.headers, key)
    })

    afterEach(() => {
      jest.restoreAllMocks()
    })

    it("waits for a person: not served and no slug until approved, then both", async () => {
      const id = await createPost()
      const seen = answering((turkish) => ENGLISH[turkish] ?? "Knife care")

      const asked = await translate(id)

      expect(asked.status).toBe(200)
      expect(asked.data.translation).toMatchObject({
        entity_type: "post",
        entity_id: id,
        locale: "en",
        status: "pending_review",
      })
      expect(seen).toHaveLength(1)
      // Only the post's own texts are sent, never anything else of the store
      const sent = segmentsOf(seen[0]).map((each) => each.value)
      expect(sent).toEqual(expect.arrayContaining(["Bıçak bakımı", "Bıçağınızı kuru tutun."]))

      const view = await adminGet<TranslationView>(`/admin/content/${id}?locale=en`)
      expect(view.data.translation_status).toBe("pending_review")
      expect(view.data.translation["title"]).toBe("Knife care")
      expect((await storeGet(`/store/content/${id}?locale=en`)).status).toBe(404)
      const before = await adminGet<Slugs>(`/admin/seo/post/${id}/slugs`)
      expect(before.data.slugs["en"]).toBeNull()

      const approved = await approve([id])

      expect(approved.status).toBe(200)
      expect(approved.data.results).toEqual([
        expect.objectContaining({ entity_type: "post", entity_id: id, status: "approved" }),
      ])
      const english = await storeGet<{ entry: { title: string; html?: string } }>(
        `/store/content/${id}?locale=en`
      )
      expect(english.status).toBe(200)
      expect(english.data.entry.title).toBe("Knife care")
      expect(english.data.entry.html).toContain("Keep your knife dry.")
      const after = await adminGet<Slugs>(`/admin/seo/post/${id}/slugs`)
      expect(after.data.slugs["en"]?.slug).toBe("knife-care")

      // Nothing waits any more: a second approval has nothing to publish
      const again = await approve([id])
      expect(again.data.results[0]?.status).toBe("failed")
    })

    it("writes nothing for an answer that adds a link the source did not have", async () => {
      const id = await createPost()
      answering((turkish) =>
        turkish === "Bıçak bakımı" ? '<a href="https://example.com">Knife care</a>' : "Knife care"
      )

      const asked = await translate(id)

      expect(asked.status).toBe(200)
      expect(asked.data.translation.status).toBe("refused")
      expect(asked.data.translation.proposal_id).toBeNull()
      const view = await adminGet<TranslationView>(`/admin/content/${id}?locale=en`)
      expect(view.data.translation_status).toBeNull()
      expect((await approve([id])).data.results[0]?.status).toBe("failed")
    })

    it("never applies a suggestion over an address a person set after it", async () => {
      const id = await createPost()
      answering((turkish) => ENGLISH[turkish] ?? "Knife care")
      const asked = await post<{ translation: Translation }>("/admin/translations/ai", {
        entity_type: "post",
        ids: [id],
        locale: "en",
        overwrite: true,
      })
      expect(asked.data.translation.status).toBe("pending_review")
      const set = await settle(
        http.put(`/admin/seo/post/${id}/slugs/en`, { slug: "my-knife" }, { headers: owner.headers })
      )
      expect(set.status).toBe(200)

      const approved = await approve([id])

      expect(approved.data.results).toEqual([
        expect.objectContaining({ status: "failed", error: "translation.approve_stale" }),
      ])
      const slugs = await adminGet<Slugs>(`/admin/seo/post/${id}/slugs`)
      expect(slugs.data.slugs["en"]?.slug).toBe("my-knife")
      // Nothing of it was published either
      expect((await storeGet(`/store/content/${id}?locale=en`)).status).toBe(404)
    })

    it("refuses a role without the task, an API key and a record named twice", async () => {
      const id = await createPost()
      const seen = answering((turkish) => ENGLISH[turkish] ?? "Knife care")
      const operations = await createAdminUser(http, getContainer(), "operations")

      expect((await translate(id, operations.headers)).status).toBe(403)
      expect(seen).toHaveLength(0)

      expect((await translate(id)).data.translation.status).toBe("pending_review")
      const { result } = await createApiKeysWorkflow(getContainer()).run({
        input: { api_keys: [{ title: "integration", type: "secret", created_by: "user_test" }] },
      })
      const basic = Buffer.from(`${result[0]?.token ?? ""}:`).toString("base64")
      const byKey = await approve([id], { authorization: `Basic ${basic}` })
      expect(byKey.status).toBe(403)
      expect((await translate(id, { authorization: `Basic ${basic}` })).status).toBe(403)

      const repeated = await approve([id, id])
      expect(repeated.status).toBe(400)
      // Still waiting: neither refusal approved anything
      expect((await storeGet(`/store/content/${id}?locale=en`)).status).toBe(404)
    })
  },
})
