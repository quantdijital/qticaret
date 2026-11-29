import type { Context } from "@medusajs/framework/types"
import { InjectTransactionManager, MedusaContext, MedusaService } from "@medusajs/framework/utils"
import { MENU_LOCATIONS, StorefrontMenu } from "./models/storefront-menu"
import { MENU_LINK_KINDS, StorefrontMenuItem } from "./models/storefront-menu-item"
import { StorefrontMenuText } from "./models/storefront-menu-text"

export { MENU_LINK_KINDS, MENU_LOCATIONS }
export type MenuLocation = (typeof MENU_LOCATIONS)[number]
export type MenuLinkKind = (typeof MENU_LINK_KINDS)[number]

/** A link as stored: its target or its address, and its own wording. */
export interface StoredMenuLink {
  kind: MenuLinkKind
  target: string | null
  url: string | null
  label: string | null
}

/** A menu to write whole: its links in order, each with its children beside it. */
export interface NewMenu {
  title: string
  location: MenuLocation
  rank: number
  items: { link: StoredMenuLink; children: StoredMenuLink[] }[]
}

/** A menu's words in another language as stored (adr/0089 Ek C5). */
export interface MenuTextRecord {
  locale: string
  title: string | null
  links: Record<string, unknown>
  translation_status: "draft" | "pending_review" | "approved"
  updated_by: string | null
}

/** A menu as it was, ids kept: put back as it stood. */
export interface MenuRecord {
  menu: { id: string; title: string; location: MenuLocation; rank: number }
  /** Its words in the other languages; none: it had none. */
  texts?: MenuTextRecord[]
  items: (StoredMenuLink & {
    id: string
    menu_id: string
    parent_id: string | null
    rank: number
  })[]
}

/** A stored words row as a record to write again (its own fields only). */
export const textRecordOf = (row: {
  locale: string
  title: string | null
  links: unknown
  translation_status: MenuTextRecord["translation_status"]
  updated_by: string | null
}): MenuTextRecord => ({
  locale: row.locale,
  title: row.title,
  links:
    row.links && typeof row.links === "object" && !Array.isArray(row.links)
      ? (row.links as Record<string, unknown>)
      : {},
  translation_status: row.translation_status,
  updated_by: row.updated_by,
})

/** The storefront's menus (adr/0049): menus and their links. */
class StorefrontMenusModuleService extends MedusaService({
  StorefrontMenu,
  StorefrontMenuItem,
  StorefrontMenuText,
}) {
  /**
   * Every menu of the shop replaced by these (adr/0063 §3), in one
   * transaction: a write failing part-way leaves the menus as they were.
   */
  @InjectTransactionManager()
  async replaceAllMenus(
    menus: readonly NewMenu[],
    @MedusaContext() sharedContext: Context = {}
  ): Promise<void> {
    // Each place's words in the other languages stay with the place (adr/0089 Ek C5):
    // a link they name that the new menu lacks is simply not read
    const kept = await this.textsByPlace(sharedContext)
    await this.removeAll(sharedContext)
    for (const menu of menus) {
      const made = await this.createStorefrontMenus(
        { title: menu.title, location: menu.location, rank: menu.rank },
        sharedContext
      )
      await this.writeTexts(
        made.id,
        kept.get(`${menu.location}|${String(menu.rank)}`),
        sharedContext
      )
      const parents = await this.createStorefrontMenuItems(
        menu.items.map((each, rank) => ({ menu_id: made.id, rank, ...each.link })),
        sharedContext
      )
      const children = menu.items.flatMap((each, index) =>
        each.children.map((child, rank) => ({
          menu_id: made.id,
          parent_id: parents[index]?.id ?? null,
          rank,
          ...child,
        }))
      )
      if (children.length > 0) {
        await this.createStorefrontMenuItems(children, sharedContext)
      }
    }
  }

  /** The menus back as they were, ids and all, in one transaction (a replacement undone). */
  @InjectTransactionManager()
  async restoreAllMenus(
    records: readonly MenuRecord[],
    @MedusaContext() sharedContext: Context = {}
  ): Promise<void> {
    await this.removeAll(sharedContext)
    for (const record of records) {
      await this.createStorefrontMenus(record.menu, sharedContext)
      await this.writeTexts(record.menu.id, record.texts, sharedContext)
      // Children after their parents: a restored child points at a restored parent
      const items = [...record.items].sort(
        (a, b) => Number(a.parent_id !== null) - Number(b.parent_id !== null)
      )
      if (items.length > 0) {
        await this.createStorefrontMenuItems(items, sharedContext)
      }
    }
  }

  /** Every menu's words in the other languages, by the menu's place (location and rank). */
  private async textsByPlace(sharedContext: Context): Promise<Map<string, MenuTextRecord[]>> {
    const rows = await this.listStorefrontMenuTexts({}, { relations: ["menu"] }, sharedContext)
    const byPlace = new Map<string, MenuTextRecord[]>()
    for (const row of rows) {
      const key = `${row.menu.location}|${String(row.menu.rank)}`
      byPlace.set(key, [...(byPlace.get(key) ?? []), textRecordOf(row)])
    }
    return byPlace
  }

  private async writeTexts(
    menuId: string,
    texts: readonly MenuTextRecord[] | undefined,
    sharedContext: Context
  ): Promise<void> {
    if (texts && texts.length > 0) {
      await this.createStorefrontMenuTexts(
        texts.map((text) => ({ ...text, menu_id: menuId })),
        sharedContext
      )
    }
  }

  // Each menu's links and words go with it (the model's cascade)
  private async removeAll(sharedContext: Context): Promise<void> {
    const current = await this.listStorefrontMenus({}, { select: ["id"] }, sharedContext)
    if (current.length > 0) {
      await this.deleteStorefrontMenus(
        current.map((row) => row.id),
        sharedContext
      )
    }
  }
}

export default StorefrontMenusModuleService
