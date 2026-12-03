import type { MedusaContainer } from "@medusajs/framework/types"
import type { ActionContext } from "../../../../lib/ai/chat/actions/types"
import { STALE } from "../../../../lib/ai/chat/actions/types"
import type { MenuInput } from "../../../../lib/storefront/menus"
import { AUDIT_LOG_MODULE } from "../../../../modules/audit-log"
import { CONTENT_MODULE } from "../../../../modules/content"
import { existingRecords } from "../../../storefront/menu-links"
import { saveStorefrontMenuWorkflow } from "../../../storefront/menus"
import { adminMenus } from "../../../storefront/menus-read"
import { nameOf } from "../ambiguity"
import { editMenuAction } from "../kinds/menu"
import type { AdminLinkLike } from "../kinds/menu-ops"
import { mayRun } from "../registry"

/**
 * adr/0093 Ek 2026-12-06 `menus.edit`: steps applied on a copy, links and
 * records found never guessed (two of one label: choices), the panel's
 * menu rules held, refused when the menu was saved since, and undo
 * putting the menu back only as it left it.
 */

jest.mock("../../../../links/product-brand", () => ({
  __esModule: true,
  default: { entryPoint: "product_brand" },
}))
jest.mock("../../../storefront/menus-read", () => ({ adminMenus: jest.fn() }))
jest.mock("../../../storefront/menus", () => ({ saveStorefrontMenuWorkflow: jest.fn() }))
jest.mock("../../../storefront/menu-links", () => ({
  ...jest.requireActual<object>("../../../storefront/menu-links"),
  existingRecords: jest.fn(),
}))
jest.mock("../ambiguity", () => ({
  ...jest.requireActual<object>("../ambiguity"),
  nameOf: jest.fn(),
}))

interface Menu {
  id: string
  title: string
  location: "main" | "top" | "footer"
  rank: number
  items: AdminLinkLike[]
}

let seq = 0
const link = (fields: Partial<AdminLinkLike> & Pick<AdminLinkLike, "kind">): AdminLinkLike => {
  seq += 1
  return {
    id: `smitem_${String(seq).padStart(12, "0")}`,
    target: null,
    url: null,
    label: null,
    name: null,
    children: [],
    ...fields,
  }
}

let menus: Menu[] = []
const saveRun = jest.fn()
const audit = { record: jest.fn(() => Promise.resolve()) }
const entries = {
  listContentEntries: jest.fn(() =>
    Promise.resolve([{ id: "cnt_01JPAGEAAAAAAAAAAAAAAAAAA", title: "Hakkımızda" }])
  ),
}
const container = {
  resolve: (key: string) =>
    key === AUDIT_LOG_MODULE ? audit : key === CONTENT_MODULE ? entries : {},
} as unknown as MedusaContainer

const context: ActionContext = {
  container,
  role: "admin",
  locale: "tr",
  user_id: "user_1",
  action_id: "aiact_1",
  progress: jest.fn(() => Promise.resolve()),
}

/** The menu written as the panel's save would leave it: every link anew. */
function saved(input: MenuInput & { id: string }): void {
  const asLink = (each: MenuInput["items"][number]["link"]): AdminLinkLike =>
    link({
      kind: each.kind,
      target: "target" in each ? each.target : null,
      url: "url" in each ? each.url : null,
      label: each.label,
      name: each.label,
    })
  menus = menus.map((menu) =>
    menu.id === input.id
      ? {
          ...menu,
          items: input.items.map((item) => ({
            ...asLink(item.link),
            children: item.children.map(asLink),
          })),
        }
      : menu
  )
}

beforeEach(() => {
  jest.clearAllMocks()
  seq = 0
  menus = [
    {
      id: "smenu_01JMAINAAAAAAAAAAAAAAAAAAA",
      title: "Ana menü",
      location: "main",
      rank: 0,
      items: [
        link({ kind: "system", target: "home", name: null }),
        link({
          kind: "category",
          target: "pcat_1",
          name: "Bıçaklar",
          children: [link({ kind: "category", target: "pcat_2", name: "Çakılar" })],
        }),
        link({ kind: "url", url: "/kampanya", label: "Kampanya" }),
        link({ kind: "url", url: "/kampanya-2", label: "Kampanya" }),
      ],
    },
    {
      id: "smenu_01JFOOTAAAAAAAAAAAAAAAAAAA",
      title: "Kurumsal",
      location: "footer",
      rank: 0,
      items: [],
    },
  ]
  ;(adminMenus as jest.Mock).mockImplementation(() => Promise.resolve(structuredClone(menus)))
  ;(saveStorefrontMenuWorkflow as unknown as jest.Mock).mockReturnValue({ run: saveRun })
  saveRun.mockImplementation(({ input }: { input: MenuInput & { id: string } }) => {
    saved(input)
    return Promise.resolve({ result: { id: input.id } })
  })
  ;(existingRecords as jest.Mock).mockImplementation(
    (_c: unknown, links: { kind: string; target: string }[]) =>
      Promise.resolve(new Set(links.map((each) => `${each.kind}:${each.target}`)))
  )
  ;(nameOf as jest.Mock).mockResolvedValue({ ok: true, named: { id: "pcat_9", label: "Mutfak" } })
})

const propose = (params: Record<string, unknown>) =>
  editMenuAction.propose(context, editMenuAction.params.parse(params))

describe("menus.edit propose", () => {
  it("adds, renames, moves and removes on a copy, with a row each and the menu after", async () => {
    const made = await propose({
      menu: "main",
      ops: [
        { op: "add", link: { kind: "category", name: "mutfak" }, position: 2 },
        { op: "rename", item: "Bıçaklar", label: "Tüm bıçaklar" },
        { op: "remove", item: "Çakılar" },
        { op: "move", item: "Tüm bıçaklar", position: 1 },
      ],
    })
    if (!made.ok) throw new Error(made.error)
    expect(made.proposal.preview.table?.rows.map((row) => row["state"])).toEqual([
      "Eklenecek",
      "Yeniden adlandırılacak",
      "Kaldırılacak",
      "Taşınacak",
    ])
    expect(made.proposal.preview.body?.split("\n").slice(0, 3)).toEqual([
      "1. Tüm bıçaklar",
      "2. home",
      "3. Mutfak",
    ])
    expect(made.proposal.preview.warnings.map((each) => each.code)).toEqual(["live_now"])
    expect(saveRun).not.toHaveBeenCalled()
  })

  it("asks when two links show one label, and never guesses a record", async () => {
    const two = await propose({ menu: "main", ops: [{ op: "remove", item: "Kampanya" }] })
    expect(two).toMatchObject({ ok: false, error: "ambiguous" })
    if (two.ok) throw new Error("picked")
    expect(two.choices?.map((choice) => choice.type)).toEqual(["menu_item", "menu_item"])
    ;(nameOf as jest.Mock).mockResolvedValueOnce({
      ok: false,
      error: "category_not_found",
      hint: "none",
    })
    expect(
      await propose({ menu: "main", ops: [{ op: "add", link: { kind: "category", name: "Yok" } }] })
    ).toMatchObject({ ok: false, error: "category_not_found" })
  })

  it("holds the panel's rules: no sub-links outside the main menu, gated labels", async () => {
    expect(
      await propose({
        menu: "Kurumsal",
        ops: [
          { op: "add", link: { kind: "page", name: "Hakkımızda" } },
          { op: "add", link: { kind: "system", target: "blog" }, parent: "Hakkımızda" },
        ],
      })
    ).toMatchObject({ ok: false, error: "menu_invalid" })
    expect(
      await propose({
        menu: "main",
        ops: [{ op: "rename", item: "Bıçaklar", label: "www.ornek.com" }],
      })
    ).toMatchObject({ ok: false, error: "text_refused" })
  })

  it("is the menu writers'", () => {
    expect(mayRun("owner", editMenuAction)).toBe(true)
    expect(mayRun("readonly", editMenuAction)).toBe(false)
  })
})

describe("menus.edit run and undo", () => {
  it("writes the menu, is stale once saved since, and puts it back only as it left it", async () => {
    const made = await propose({
      menu: "main",
      ops: [{ op: "rename", item: "Bıçaklar", label: "Tüm bıçaklar" }],
    })
    if (!made.ok) throw new Error(made.error)
    const done = await editMenuAction.execute(context, made.proposal.payload)
    if ("stale" in done || done.undo === null) throw new Error("no undo")
    expect(menus[0]?.items[1]?.label).toBe("Tüm bıçaklar")
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ resource_type: "storefront_menu" })
    )
    // The same card again: the menu is no longer as it was read
    expect(await editMenuAction.execute(context, made.proposal.payload)).toBe(STALE)
    const undone = await editMenuAction.undo?.(context, {}, done.undo)
    expect(undone).toMatchObject({ changed: 1 })
    expect(menus[0]?.items[1]?.label).toBeNull()
    // Saved by hand after: the undo leaves it
    const again = await editMenuAction.execute(
      context,
      await propose({ menu: "main", ops: [{ op: "remove", item: "home" }] }).then((r) =>
        r.ok ? r.proposal.payload : {}
      )
    )
    if ("stale" in again || again.undo === null) throw new Error("no undo")
    const first = menus[0]?.items[0]
    if (first) first.label = "Elle"
    expect(await editMenuAction.undo?.(context, {}, again.undo)).toMatchObject({
      changed: 0,
      failed: 1,
    })
  })
})
