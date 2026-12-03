import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ValidationError } from "../../../../../lib/errors"
import { PLATFORM_SETTINGS_MODULE } from "../../../../../modules/platform-settings"
import type { NotificationSettings } from "../../../../../modules/platform-settings/sections"
import type PlatformSettingsModuleService from "../../../../../modules/platform-settings/service"
import {
  mySummaryPref,
  saveSummaryPrefWorkflow,
} from "../../../../../workflows/messaging/summary/prefs"
import { staffRoleOf } from "../../../../http/staff-guard"
import type { AdminPostMySummaryEmailType } from "./validators"

async function answer(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const role = await staffRoleOf(req)
  if (!role) {
    throw new ValidationError("staff.no_role")
  }
  const settings = (await req.scope
    .resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
    .getSection("notifications")) as unknown as NotificationSettings
  res.json({
    summary: await mySummaryPref(req.scope, req.auth_context.actor_id, role),
    // When the shop sends it: what the member's switch means; nothing else of the section
    shop: {
      mode: settings.summary_mode,
      hour: settings.summary_hour,
      weekday: settings.summary_weekday,
    },
  })
}

/**
 * GET /admin/staff/me/summary-email: the signed-in member's own summary
 * e-mail (Özet e-postası): whether they get it, their word, its language,
 * and when the shop sends it. Any role, about themselves.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await answer(req, res)
}

/** POST /admin/staff/me/summary-email: their own switch and language; nobody else's. */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminPostMySummaryEmailType>,
  res: MedusaResponse
): Promise<void> {
  await saveSummaryPrefWorkflow(req.scope).run({
    input: {
      user_id: req.auth_context.actor_id,
      ...(req.validatedBody.subscribed === undefined
        ? {}
        : { subscribed: req.validatedBody.subscribed }),
      ...(req.validatedBody.locale === undefined ? {} : { locale: req.validatedBody.locale }),
    },
  })
  await answer(req, res)
}
