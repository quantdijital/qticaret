"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { isStoreApiError } from "@/lib/store-api/errors"
import { storePost } from "@/lib/store-api/server"
import { pathTo, routeTo } from "@qticaret/ui/routes"
import { requestLocale } from "@/lib/i18n/request"

/**
 * The signed-in customer's KVKK request (adr/0041 §6): a copy of their
 * data, or its erasure; the shop answers from the panel within 30 days.
 */
export async function requestPrivacy(form: FormData): Promise<void> {
  const locale = await requestLocale()
  const kind = form.get("kind")
  if (kind !== "export" && kind !== "erasure") {
    redirect(routeTo("accountProfile", locale))
  }
  let note = "kvkk"
  try {
    await storePost("/store/customers/me/privacy-requests", { kind })
  } catch (error) {
    if (!isStoreApiError(error)) {
      throw error
    }
    note = "kvkk-olmadi"
  }
  revalidatePath(pathTo("accountProfile"))
  redirect(`${routeTo("accountProfile", locale)}?durum=${note}`)
}
