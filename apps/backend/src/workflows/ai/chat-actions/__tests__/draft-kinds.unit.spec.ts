import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { STALE } from "../../../../lib/ai/chat/actions/types"
import type { ActionContext } from "../../../../lib/ai/chat/actions/types"
import { AUDIT_LOG_MODULE } from "../../../../modules/audit-log"
import { CAMPAIGNS_MODULE } from "../../../../modules/campaigns"
import { CONTENT_MODULE } from "../../../../modules/content"
import { CUSTOMER_SEGMENTS_MODULE } from "../../../../modules/customer-segments"
import { PLATFORM_SETTINGS_MODULE } from "../../../../modules/platform-settings"
import { checkContent } from "../../../campaigns/content"
import { createCampaignWorkflow, deleteCampaignWorkflow } from "../../../campaigns/save"
import { saveContentWorkflow } from "../../../content/workflows"
import { createCampaignDraftAction } from "../kinds/campaign"
import { createDraftAction } from "../kinds/content-note"
import { updateDraftAction } from "../kinds/page-draft"
import { kindFlagOn, mayRun } from "../registry"

/**
 * adr/0093 Ek 2026-12-06: a campaign made as a draft only (never sent,
 * its audience a saved one by id or exact name, or none; undo only while
 * untouched), and a draft page's text (never a published one, its address
 * kept, refused when it changed since).
 */

jest.mock("../../../campaigns/content", () => ({
  checkContent: jest.fn(() => Promise.resolve()),
  utmCodeOf: jest.fn(() => "kampanya-abc"),
}))
jest.mock("../../../campaigns/save", () => ({
  createCampaignWorkflow: jest.fn(),
  deleteCampaignWorkflow: jest.fn(),
}))
jest.mock("../../../content/workflows", () => ({ saveContentWorkflow: jest.fn() }))

const T0 = new Date("2026-12-06T10:00:00Z")
const T1 = new Date("2026-12-06T10:05:00Z")

const audit = { record: jest.fn(() => Promise.resolve()) }
const segments = {
  listCustomerSegments: jest.fn(() =>
    Promise.resolve([
      {
        id: "cseg_01JAAAAAAAAAAAAAAAAAAAAAAA",
        name: "Sadık müşteriler",
        customer_group_id: "cusgroup_01JSEG",
      },
    ])
  ),
}
const customers = {
  listCustomerGroups: jest.fn(() =>
    Promise.resolve([
      { id: "cusgroup_01JSEG", name: "Sadık müşteriler" },
      { id: "cusgroup_01JBBBBBBBBBBBBBBBBBBBBBBB", name: "Toptancılar" },
      { id: "cusgroup_01JCCCCCCCCCCCCCCCCCCCCCCC", name: "Toptancılar" },
    ])
  ),
}
const bulk = { retrieveBulkMessage: jest.fn(), listBulkMessages: jest.fn() }
const entries = { listContentEntries: jest.fn() }
const settings = { isFeatureEnabled: jest.fn(() => Promise.resolve(true)) }

const container = {
  resolve: (key: string) =>
    ({
      [AUDIT_LOG_MODULE]: audit,
      [CUSTOMER_SEGMENTS_MODULE]: segments,
      [Modules.CUSTOMER]: customers,
      [CAMPAIGNS_MODULE]: bulk,
      [CONTENT_MODULE]: entries,
      [PLATFORM_SETTINGS_MODULE]: settings,
    })[key],
} as unknown as MedusaContainer

const context: ActionContext = {
  container,
  role: "owner",
  locale: "tr",
  user_id: "user_1",
  action_id: "aiact_1",
  progress: jest.fn(() => Promise.resolve()),
}

const createRun = jest.fn()
const deleteRun = jest.fn()
const saveRun = jest.fn()

beforeEach(() => {
  jest.clearAllMocks()
  ;(createCampaignWorkflow as unknown as jest.Mock).mockReturnValue({ run: createRun })
  ;(deleteCampaignWorkflow as unknown as jest.Mock).mockReturnValue({ run: deleteRun })
  ;(saveContentWorkflow as unknown as jest.Mock).mockReturnValue({ run: saveRun })
  createRun.mockResolvedValue({ result: { id: "camp_1" } })
  bulk.retrieveBulkMessage.mockResolvedValue({ id: "camp_1", updated_at: T0 })
})

const email = {
  channel: "email",
  name: "Kış indirimi",
  subject: "Kışa özel fırsatlar",
  paragraphs: ["Kış koleksiyonumuz mağazada."],
}

const proposeCampaign = (params: Record<string, unknown>) =>
  createCampaignDraftAction.propose(context, createCampaignDraftAction.params.parse(params))

describe("campaigns.create_draft", () => {
  it("prepares a draft card that is never sent, with no audience when none is named", async () => {
    const made = await proposeCampaign(email)
    if (!made.ok) throw new Error(made.error)
    expect(made.proposal.payload["audience"]).toBeNull()
    expect(made.proposal.preview.warnings.map((each) => each.code)).toEqual([
      "never_sent",
      "no_audience",
    ])
    expect(made.proposal.preview.screen).toBe("bulkMessages")
    expect(checkContent).toHaveBeenCalled()
  })

  it("takes a saved audience by its name, and offers choices when two fit", async () => {
    const made = await proposeCampaign({ ...email, audience: "sadık müşteriler" })
    if (!made.ok) throw new Error(made.error)
    expect(made.proposal.payload["audience"]).toEqual({
      kind: "segment",
      id: "cseg_01JAAAAAAAAAAAAAAAAAAAAAAA",
      name: "Sadık müşteriler",
    })
    const two = await proposeCampaign({ ...email, audience: "Toptancılar" })
    expect(two).toMatchObject({ ok: false, error: "ambiguous" })
    if (two.ok) throw new Error("picked")
    expect(two.choices?.map((choice) => choice.type)).toEqual(["customer_group", "customer_group"])
    expect(
      await proposeCampaign({ ...email, audience: "cseg_01JZZZZZZZZZZZZZZZZZZZZZZZ" })
    ).toMatchObject({
      ok: false,
      error: "segment_not_found",
    })
  })

  it("refuses words the gate refuses and an incomplete channel", async () => {
    expect(
      await proposeCampaign({ ...email, subject: "Bize yazın: satis@ornek.com" })
    ).toMatchObject({
      ok: false,
      error: "text_refused",
    })
    expect(await proposeCampaign({ channel: "sms", name: "Kış" })).toMatchObject({
      ok: false,
      error: "content_missing",
    })
  })

  it("creates the draft as its person and undoes it only while untouched", async () => {
    const made = await proposeCampaign(email)
    if (!made.ok) throw new Error(made.error)
    const done = await createCampaignDraftAction.execute(context, made.proposal.payload)
    if ("stale" in done || done.undo === null) throw new Error("no undo")
    expect(createRun).toHaveBeenCalledWith({
      input: expect.objectContaining({
        channel: "email",
        audience: [],
        created_by: "user_1",
        sms_text: null,
      }) as unknown,
    })
    expect(done.target).toEqual({ type: "campaign", id: "camp_1" })
    bulk.listBulkMessages.mockResolvedValue([{ id: "camp_1", status: "draft", updated_at: T1 }])
    expect(await createCampaignDraftAction.undo?.(context, {}, done.undo)).toMatchObject({
      changed: 0,
      failed: 1,
    })
    bulk.listBulkMessages.mockResolvedValue([{ id: "camp_1", status: "scheduled", updated_at: T0 }])
    expect(await createCampaignDraftAction.undo?.(context, {}, done.undo)).toMatchObject({
      changed: 0,
    })
    bulk.listBulkMessages.mockResolvedValue([{ id: "camp_1", status: "draft", updated_at: T0 }])
    expect(await createCampaignDraftAction.undo?.(context, {}, done.undo)).toMatchObject({
      changed: 1,
    })
    expect(deleteRun).toHaveBeenCalledTimes(1)
  })

  it("is the campaign writers' and behind the campaigns flag", async () => {
    expect(mayRun("owner", createCampaignDraftAction)).toBe(true)
    expect(mayRun("readonly", createCampaignDraftAction)).toBe(false)
    settings.isFeatureEnabled.mockResolvedValueOnce(false)
    expect(await kindFlagOn(container, createCampaignDraftAction)).toBe(false)
    expect(await kindFlagOn(container, updateDraftAction)).toBe(true)
  })
})

const draftEntry = {
  id: "cnt_01JDRAFTAAAAAAAAAAAAAAAAAA",
  kind: "post",
  title: "Hakkımızda",
  handle: "hakkimizda",
  status: "draft",
  excerpt: null,
  body: {
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text: "Eski metin" }] }],
  },
  updated_at: T0,
}

const proposeDraft = (params: Record<string, unknown>) =>
  updateDraftAction.propose(context, updateDraftAction.params.parse(params))

describe("content.update_draft", () => {
  beforeEach(() => {
    entries.listContentEntries.mockImplementation((filters: { id?: string }) =>
      Promise.resolve(
        filters.id === undefined
          ? [
              { id: draftEntry.id, title: "Hakkımızda", status: "draft" },
              {
                id: "cnt_01JLIVEAAAAAAAAAAAAAAAAAAA",
                title: "İade koşulları",
                status: "published",
              },
            ]
          : filters.id === draftEntry.id
            ? [draftEntry]
            : [{ ...draftEntry, id: filters.id, status: "published" }]
      )
    )
  })

  it("shows before and after, keeps the address, and never takes a published page", async () => {
    const made = await proposeDraft({
      kind: "post",
      entry: "hakkımızda",
      paragraphs: ["Yeni metin."],
    })
    if (!made.ok) throw new Error(made.error)
    expect(made.proposal.preview.warnings.map((each) => each.code)).toEqual([
      "draft_only",
      "address_kept",
    ])
    expect(made.proposal.preview.table?.rows.at(-1)).toMatchObject({
      before: "Eski metin",
      after: "Yeni metin.",
    })
    expect(
      await proposeDraft({ kind: "post", entry: "İade koşulları", paragraphs: ["x y"] })
    ).toMatchObject({
      ok: false,
      error: "entry_published",
    })
  })

  it("saves with no handle against the time it read, stale when changed since", async () => {
    const made = await proposeDraft({
      kind: "post",
      entry: draftEntry.id,
      paragraphs: ["Yeni metin."],
    })
    if (!made.ok) throw new Error(made.error)
    const done = await updateDraftAction.execute(context, made.proposal.payload)
    if ("stale" in done) throw new Error("stale")
    const input = (
      saveRun.mock.calls[0] as [
        { input: { values: Record<string, unknown>; expected_updated_at: string } },
      ]
    )[0].input
    expect(input.values).not.toHaveProperty("handle")
    expect(input.values).not.toHaveProperty("status")
    expect(input.expected_updated_at).toBe(T0.toISOString())
    saveRun.mockRejectedValueOnce({ message: "content.changed_meanwhile" })
    expect(await updateDraftAction.execute(context, made.proposal.payload)).toBe(STALE)
  })

  it("never offers a page's text: it is its sections' in the theme editor", async () => {
    const pageWithText = await proposeDraft({
      kind: "page",
      entry: draftEntry.id,
      paragraphs: ["Yeni metin."],
    })
    const created = await createDraftAction.propose(
      context,
      createDraftAction.params.parse({ kind: "page", title: "Hakkımızda", paragraphs: ["Metin."] })
    )
    const postWithout = await createDraftAction.propose(
      context,
      createDraftAction.params.parse({ kind: "post", title: "Bıçak bakımı" })
    )

    expect(pageWithText).toMatchObject({ ok: false, error: "page_text_in_editor" })
    expect(created).toMatchObject({ ok: false, error: "page_text_in_editor" })
    expect(postWithout).toMatchObject({ ok: false, error: "paragraphs_required" })
    expect(await proposeDraft({ kind: "page", entry: draftEntry.id })).toMatchObject({
      ok: false,
      error: "nothing_to_change",
    })
  })

  it("renames a draft page without its body, and its undo writes no body either", async () => {
    const made = await proposeDraft({
      kind: "page",
      entry: draftEntry.id,
      title: "Hakkımızda: Atölyemiz",
      excerpt: "Atölyemizi tanıyın.",
    })
    if (!made.ok) throw new Error(made.error)
    const done = await updateDraftAction.execute(context, made.proposal.payload)
    if ("stale" in done || done.undo === null) throw new Error("no undo")
    await updateDraftAction.undo?.(context, made.proposal.payload, done.undo)

    const values = (saveRun.mock.calls as unknown as [{ input: { values: object } }][]).map(
      ([call]) => call.input.values
    )
    expect(values[0]).toMatchObject({ title: "Hakkımızda: Atölyemiz" })
    expect(values.every((each) => !("body" in each))).toBe(true)
    expect(made.proposal.preview.body).toBeNull()
  })

  it("puts the old text back only while nobody changed it after", async () => {
    const made = await proposeDraft({
      kind: "post",
      entry: draftEntry.id,
      paragraphs: ["Yeni metin."],
    })
    if (!made.ok) throw new Error(made.error)
    const done = await updateDraftAction.execute(context, made.proposal.payload)
    if ("stale" in done || done.undo === null) throw new Error("no undo")
    // The read after the save gave T0 (the fake does not move it): an undo now finds it as left
    expect(await updateDraftAction.undo?.(context, {}, done.undo)).toMatchObject({ changed: 1 })
    expect(
      await updateDraftAction.undo?.(context, {}, { ...done.undo, updated_at: T1.toISOString() })
    ).toMatchObject({
      changed: 0,
      failed: 1,
    })
  })
})
