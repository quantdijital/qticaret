import { asValue } from "@medusajs/framework/awilix"
import { createMedusaContainer } from "@medusajs/framework/utils"
import type * as WorkflowsSdk from "@medusajs/framework/workflows-sdk"
import { AI_MODULE } from "../../../../modules/ai"
import { CONTENT_DRAFTS_MODULE } from "../../../../modules/content-drafts"
import type { TranslationPlan } from "../plan"
import { translateRecordWorkflow } from "../translate-record"

/**
 * docs/24 C7 with the AI core's own quota steps and a fake service: the
 * day's place is claimed before the call and given back only when the
 * service never took it; the usage row stays once paid; whatever the AI
 * writes is `actor: "ai"` with no state asked (so `pending_review`, never
 * approved, K14); a later failure undoes the writes, never the usage row.
 */

type Sdk = typeof WorkflowsSdk
function mockSdk(): Sdk {
  return jest.requireActual<Sdk>("@medusajs/framework/workflows-sdk")
}

const mockCalls = {
  call: jest.fn(),
  modelWrite: jest.fn(),
  modelUndo: jest.fn(),
  seoWrite: jest.fn(),
  seoUndo: jest.fn(),
}

jest.mock("../../../../lib/env", () => ({
  ...jest.requireActual<object>("../../../../lib/env"),
  parseEnv: () => ({}),
}))
jest.mock("../../../../lib/plan-limits", () => ({
  draftQuotaOf: () => Promise.resolve({ quota: 100, plan: 100 }),
  forgetUsage: jest.fn(),
}))
jest.mock("../../../ai/steps/authorize-task", () => ({
  authorizeTaskStep: mockSdk().createStep(
    "test-tr-authorize",
    () => new (mockSdk().StepResponse)({ task: "translation", capability: "text" })
  ),
}))
jest.mock("../../../ai/steps/select-service", () => ({
  selectServiceStep: mockSdk().createStep(
    "test-tr-select",
    () =>
      new (mockSdk().StepResponse)({
        service: "fake",
        funding: "platform_credit",
        alternatives: [],
        remember: false,
        capability: "text",
        image_file_id: null,
        operation: "op_1",
      })
  ),
}))
jest.mock("../../../ai/steps/call-service", () => ({
  callServiceStep: mockSdk().createStep("test-tr-call", async (input: unknown) => {
    const outcome: unknown = await mockCalls.call(input)
    return new (mockSdk().StepResponse)(outcome)
  }),
}))
jest.mock("../plan", () => ({ readTranslationPlan: () => Promise.resolve(mockPlan()) }))

function mockWriter(name: string, write: keyof typeof mockCalls, undo: keyof typeof mockCalls) {
  const step = mockSdk().createStep(
    `${name}-step`,
    async (input: Record<string, unknown>) => {
      await mockCalls[write](input)
      return new (mockSdk().StepResponse)({ id: "row_1" }, input)
    },
    async (input: Record<string, unknown> | undefined) => {
      await mockCalls[undo](input)
    }
  )
  return mockSdk().createWorkflow(
    name,
    (input: Record<string, unknown>) => new (mockSdk().WorkflowResponse)(step(input))
  )
}
jest.mock("../../save-translation", () => ({
  saveTranslationWorkflow: mockWriter("test-tr-save", "modelWrite", "modelUndo"),
}))
jest.mock("../../../seo/upsert-seo-meta", () => ({
  upsertSeoMetaWorkflow: mockWriter("test-tr-seo", "seoWrite", "seoUndo"),
}))

const DOC = {
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text: "Bıçağı kuru tutun." }] }],
}

function mockPlan(): TranslationPlan {
  return {
    entity_type: "post",
    entity_id: "cnt_1",
    locale: "en",
    overwrite: false,
    model: { model: "content_entry", source_id: "cnt_1" },
    sources: { core: {}, model: { title: "Bıçak bakımı", body: DOC }, seo: { seo_title: "Bakım" } },
    segments: [
      { part: "model", field: "title", slot: null },
      { part: "model", field: "body", slot: 0 },
      { part: "seo", field: "seo_title", slot: null },
    ],
    texts: ["Bıçak bakımı", "Bıçağı kuru tutun.", "Bakım"],
    slug: true,
    skipped: [],
  }
}

const ai = {
  claimDaily: jest.fn(),
  releaseDaily: jest.fn(),
  recordUsage: jest.fn(),
  rememberChoice: jest.fn(),
  updateAiUsages: jest.fn(),
}
const drafts = {
  claimQuota: jest.fn(),
  releaseQuota: jest.fn(),
  usedThisMonth: jest.fn(),
  listContentDrafts: jest.fn(),
  createContentDrafts: jest.fn(),
  updateContentDrafts: jest.fn(),
  deleteContentDrafts: jest.fn(),
}

const OUTCOME = {
  status: "succeeded",
  model: "",
  text: JSON.stringify({ t1: "Knife care", t2: "Keep the knife dry.", t3: "Care" }),
  candidates: [],
  correction: null,
  problems: [],
  input_tokens: 40,
  output_tokens: 20,
  images: null,
  duration_ms: 9,
  error_key: null,
  error_code: null,
  retry_after_ms: null,
  credits: 3,
}

const run = () => {
  const container = createMedusaContainer()
  container.register({ [AI_MODULE]: asValue(ai), [CONTENT_DRAFTS_MODULE]: asValue(drafts) })
  return translateRecordWorkflow(container)
    .run({
      input: { entity_type: "post", entity_id: "cnt_1", locale: "en", user_id: "user_1" },
      throwOnError: true,
    })
    .then(
      ({ result }) => ({ result, error: null }),
      (error: unknown) => ({ result: null, error })
    )
}

beforeEach(() => {
  jest.clearAllMocks()
  mockCalls.call.mockResolvedValue(OUTCOME)
  mockCalls.modelWrite.mockResolvedValue(undefined)
  mockCalls.seoWrite.mockResolvedValue(undefined)
  ai.claimDaily.mockResolvedValue("2026-11-29")
  ai.recordUsage.mockResolvedValue("aiusage_1")
  drafts.listContentDrafts.mockResolvedValue([])
  drafts.createContentDrafts.mockResolvedValue({ id: "cdraft_1" })
})

describe("an AI translation of one record", () => {
  it("claims the day's place, writes as the AI and keeps the slug as a proposal only", async () => {
    const { result, error } = await run()
    expect(error).toBeNull()
    expect(ai.claimDaily).toHaveBeenCalledTimes(1)
    expect(ai.releaseDaily).not.toHaveBeenCalled()
    // The segments the server holds are the gate's: sent with the call
    expect(mockCalls.call).toHaveBeenCalledWith(
      expect.objectContaining({
        task: "translation",
        allowed: {
          kind: "translation",
          segments: { t1: "Bıçak bakımı", t2: "Bıçağı kuru tutun.", t3: "Bakım" },
        },
      })
    )
    const [modelWrite] = mockCalls.modelWrite.mock.calls[0] as [Record<string, unknown>]
    expect(modelWrite).toMatchObject({ model: "content_entry", locale: "en", actor: "ai" })
    // No state asked: the AI's write is `pending_review` (statusAfterWrite), never approved
    expect(modelWrite).not.toHaveProperty("translation_status")
    expect((modelWrite["values"] as { title: string }).title).toBe("Knife care")
    expect(mockCalls.seoWrite).toHaveBeenCalledWith(
      expect.objectContaining({ entity_type: "post", locale: "en", actor: "ai" })
    )
    expect(result).toMatchObject({ status: "pending_review", slug: "knife-care" })
    // The slug is a proposal's, nothing in the URL registry
    const [proposal] = drafts.createContentDrafts.mock.calls[0] as [{ text: string; kind: string }]
    expect(proposal.kind).toBe("translation")
    expect(JSON.parse(proposal.text)).toMatchObject({ locale: "en", slug: "knife-care" })
    expect(ai.recordUsage).toHaveBeenCalledWith(
      expect.objectContaining({ task: "translation", status: "succeeded", credits: 3 })
    )
    expect(ai.updateAiUsages).toHaveBeenCalledWith({ id: "aiusage_1", suggestion_id: "cdraft_1" })
  })

  it("gives the place back and writes nothing when the service never took the call", async () => {
    mockCalls.call.mockResolvedValue({
      ...OUTCOME,
      status: "failed",
      text: null,
      credits: null,
      error_key: "ai.credits_exhausted",
      error_code: "gateway_credits_exhausted",
    })
    const { error } = await run()
    expect(error).toMatchObject({ safeMessage: "ai.credits_exhausted" })
    expect(ai.releaseDaily).toHaveBeenCalledTimes(1)
    expect(mockCalls.modelWrite).not.toHaveBeenCalled()
    expect(mockCalls.seoWrite).not.toHaveBeenCalled()
    expect(drafts.createContentDrafts).not.toHaveBeenCalled()
    expect(ai.recordUsage).toHaveBeenCalledWith(expect.objectContaining({ status: "failed" }))
  })

  it("writes nothing for an answer the gate refused, and keeps the paid call counted", async () => {
    mockCalls.call.mockResolvedValue({
      ...OUTCOME,
      status: "refused",
      text: null,
      problems: ["t2.link"],
    })
    const { result, error } = await run()
    expect(error).toBeNull()
    expect(result).toMatchObject({ status: "refused", problems: ["t2.link"] })
    expect(ai.releaseDaily).not.toHaveBeenCalled()
    expect(mockCalls.modelWrite).not.toHaveBeenCalled()
    expect(drafts.createContentDrafts).not.toHaveBeenCalled()
  })

  it("refuses values a person's schema would refuse, and writes nothing", async () => {
    mockCalls.call.mockResolvedValue({
      ...OUTCOME,
      text: JSON.stringify({ t1: "x".repeat(1200), t2: "Keep it dry.", t3: "Care" }),
    })
    const { result } = await run()
    expect(result).toMatchObject({ status: "refused" })
    expect(mockCalls.modelWrite).not.toHaveBeenCalled()
  })

  it("undoes its writes when a later step fails, never the usage row", async () => {
    drafts.createContentDrafts.mockRejectedValue(new Error("database gone"))
    const { error } = await run()
    expect(error).not.toBeNull()
    expect(mockCalls.modelUndo).toHaveBeenCalledTimes(1)
    expect(mockCalls.seoUndo).toHaveBeenCalledTimes(1)
    expect(ai.recordUsage).toHaveBeenCalledTimes(1)
    expect(ai.releaseDaily).not.toHaveBeenCalled()
  })
})
