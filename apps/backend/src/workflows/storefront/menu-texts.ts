import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
} from "@medusajs/framework/workflows-sdk"
import { acquireLockStep, releaseLockStep } from "@medusajs/medusa/core-flows"
import { prunedMenuTexts } from "../../lib/storefront/menu-texts"
import type { MenuLinkTexts, MenuTextsInput, TextedLink } from "../../lib/storefront/menu-texts"
import { requireActor, statusAfterWrite } from "../../lib/translations/status"
import type { TranslationActor, TranslationStatus } from "../../lib/translations/status"
import { STOREFRONT_MENUS_MODULE } from "../../modules/storefront-menus"
import type StorefrontMenusModuleService from "../../modules/storefront-menus/service"
import { MENUS_LOCK } from "./menus"
import { refreshStorefrontStep } from "./steps/refresh-storefront"

type Container = Pick<MedusaContainer, "resolve">

const menus = (container: Container) =>
  container.resolve<StorefrontMenusModuleService>(STOREFRONT_MENUS_MODULE)

export interface SaveMenuTextsInput {
  menu_id: string
  locale: string
  texts: MenuTextsInput
  /** A person in the panel or the AI (adr/0089 §4): never defaulted. */
  actor: TranslationActor
  user_id: string | null
}

interface Before {
  made: string | null
  row: {
    id: string
    title: string | null
    links: MenuLinkTexts
    translation_status: TranslationStatus
    updated_by: string | null
  } | null
}

/** A menu's links as a tree, its own fields only. */
async function treeOf(
  service: StorefrontMenusModuleService,
  menuId: string
): Promise<TextedLink[]> {
  const items = await service.listStorefrontMenuItems(
    { menu_id: menuId },
    { select: ["id", "parent_id", "rank", "kind", "target", "url", "label"] }
  )
  const sorted = [...items].sort((a, b) => a.rank - b.rank)
  const under = (parent: string | null): TextedLink[] =>
    sorted
      .filter((item) => item.parent_id === parent)
      .map((item) => ({
        kind: item.kind,
        target: item.target,
        url: item.url,
        label: item.label,
        children: under(item.id),
      }))
  return under(null)
}

/**
 * Writes a menu's words in a language, kept to the links the menu has and
 * the words each takes; undone, the row is as it was. Live at once, as
 * the menu's own save is.
 */
const writeMenuTextsStep = createStep(
  "storefront-menu-write-texts",
  async (input: SaveMenuTextsInput, { container }) => {
    const actor = requireActor(input.actor)
    const service = menus(container)
    const [menu] = await service.listStorefrontMenus({ id: input.menu_id }, { select: ["id"] })
    if (!menu) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, "storefront_menus.unknown")
    }
    const links = prunedMenuTexts(await treeOf(service, menu.id), input.texts.links)
    const fields = {
      title: input.texts.title?.trim() ? input.texts.title.trim() : null,
      links: links as Record<string, unknown>,
      translation_status: statusAfterWrite(actor, input.texts.translation_status),
      updated_by: input.user_id,
    }
    const [current] = await service.listStorefrontMenuTexts(
      { menu_id: menu.id, locale: input.locale },
      { take: 1 }
    )
    const before: Before = {
      made: null,
      row: current
        ? {
            id: current.id,
            title: current.title,
            links: current.links as MenuLinkTexts,
            translation_status: current.translation_status,
            updated_by: current.updated_by,
          }
        : null,
    }
    if (current) {
      await service.updateStorefrontMenuTexts({ id: current.id, ...fields })
    } else {
      const made = await service.createStorefrontMenuTexts({
        menu_id: menu.id,
        locale: input.locale,
        ...fields,
      })
      before.made = made.id
    }
    return new StepResponse({ id: menu.id }, before)
  },
  async (before, { container }) => {
    if (!before) return
    const service = menus(container)
    if (before.made) {
      await service.deleteStorefrontMenuTexts(before.made)
    } else if (before.row) {
      await service.updateStorefrontMenuTexts(before.row)
    }
  }
)

/**
 * Saves a menu's words in another storefront language (adr/0089 Ek C5,
 * menus) under the menus' lock; a person's save is approved unless kept a
 * draft (K14). The storefront is told at once.
 */
export const saveMenuTextsWorkflow = createWorkflow(
  "storefront-menu-save-texts",
  (input: SaveMenuTextsInput) => {
    acquireLockStep(MENUS_LOCK)
    const saved = writeMenuTextsStep(input)
    releaseLockStep({ key: MENUS_LOCK.key })
    refreshStorefrontStep(["menus"])
    return new WorkflowResponse(saved)
  }
)
