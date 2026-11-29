import type { InferTypeOf } from "@medusajs/framework/types"
import { MedusaService } from "@medusajs/framework/utils"
import { listSourceRowsOnly } from "../../lib/translations/source-rows"
import { Brand } from "./models/brand"

export type BrandRecord = InferTypeOf<typeof Brand>

/**
 * Brands (F3.11). The rules (one name per shop, slug handles, own logo
 * files, the page's path) live in the workflows that write here.
 */
class BrandsModuleService extends MedusaService({ Brand }) {
  // Every argument Medusa hands the module (container, options, declaration) goes on
  constructor(...args: unknown[]) {
    super(...args)
    // A brand's other languages are rows of their own (adr/0089); lists see the source
    listSourceRowsOnly(this, [["Brands", "Brand"]])
  }
}

export default BrandsModuleService
