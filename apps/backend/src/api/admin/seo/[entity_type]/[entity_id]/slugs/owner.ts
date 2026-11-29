import type { AuthenticatedMedusaRequest } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import type { UrlOwner } from "../../../../../../modules/url-registry/validation"
import { isSeoEntityType } from "../../../../../../workflows/seo/entities"
import { registryOwner } from "../../../../../../workflows/seo/locale-slugs/records"

/** The record the route names, as the URL registry knows it; an unknown type or record is a 404. */
export async function slugOwner(req: AuthenticatedMedusaRequest): Promise<UrlOwner> {
  const type = req.params["entity_type"] ?? ""
  if (!isSeoEntityType(type)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "seo.entity_type_unknown")
  }
  return registryOwner(req.scope, type, req.params["entity_id"] ?? "")
}
