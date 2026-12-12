import { useState } from "react"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { ConfirmDialog } from "@qticaret/admin-ui/patterns/confirm-dialog"
import { COLLECTIONS_FLAG } from "@/features/collections/paths"
import { useToggleAutomation } from "@/features/settings/api/automations"
import { useSetFeature } from "@/features/settings/api/features"
import { useFeedAction } from "@/features/settings/api/marketing-feeds"
import { useSaveSection } from "@/features/settings/api/sections"
import type { BankTransferSettings, PaymentSettings } from "@/features/settings/api/sections"
import {
  AI_STOREFRONT_SEARCH_FLAG,
  AiStorefrontSearchConfirm,
} from "@/features/settings/components/ai-storefront-search-confirm"
import { CollectionsOffConfirm } from "@/features/settings/components/collections-off-confirm"
import { errorText } from "@/lib/errors"
import type { ExtensionFacts } from "./facts"
import type { ExtensionToggle } from "./registry"

type Asking =
  { kind: "collections_off" } | { kind: "storefront_search_on" } | { kind: "feeds_off" } | null

export interface Toggler {
  /** Turns an entry on or off by what its switch calls, asking first where its screen asks. */
  run: (toggle: ExtensionToggle, enabled: boolean, name: string) => void
  /** Whether that switch's call is on its way. */
  pending: (toggle: ExtensionToggle) => boolean
  /** The question asked before some switches (render it once). */
  confirm: ReactNode
}

const sameToggle = (a: ExtensionToggle, b: ExtensionToggle | undefined) =>
  b !== undefined && JSON.stringify(a) === JSON.stringify(b)

/**
 * The switches of Eklentiler call the same mutations as their settings
 * screens, and ask the same questions first: collections off (their pages
 * go offline), the AI search on (shoppers' words go out, KVKK), the feeds
 * off (their address stops).
 */
export function useToggle(facts: ExtensionFacts): Toggler {
  const { t } = useTranslation()
  const flag = useSetFeature()
  const payments = useSaveSection<PaymentSettings>("payments")
  const bank = useSaveSection<BankTransferSettings>("bank_transfer")
  const feeds = useFeedAction()
  const automation = useToggleAutomation()
  const [asking, setAsking] = useState<Asking>(null)
  const [last, setLast] = useState<ExtensionToggle | undefined>(undefined)

  const done = (name: string, enabled: boolean) => ({
    onSuccess: () =>
      toast.success(t(enabled ? "extensions.toggled.on" : "extensions.toggled.off", { name })),
    onError: (failure: unknown) => toast.error(errorText(t, failure)),
  })

  const call = (toggle: ExtensionToggle, enabled: boolean, name: string) => {
    setLast(toggle)
    switch (toggle.type) {
      case "flag":
        flag.mutate({ key: toggle.key, enabled }, done(name, enabled))
        return
      case "installments":
        payments.mutate({ installments_enabled: enabled }, done(name, enabled))
        return
      case "bank_transfer":
        bank.mutate({ enabled }, done(name, enabled))
        return
      case "feeds":
        feeds.mutate(enabled ? "issue" : "off", done(name, enabled))
        return
      case "automation": {
        const view = facts.automations?.find((each) => each.key === toggle.key)
        if (view) {
          automation.mutate({ automation: view, enabled }, done(name, enabled))
        }
        return
      }
    }
  }

  const [held, setHeld] = useState<{ toggle: ExtensionToggle; name: string } | null>(null)
  const ask = (next: Asking, toggle: ExtensionToggle, name: string) => {
    setHeld({ toggle, name })
    setAsking(next)
  }

  const run = (toggle: ExtensionToggle, enabled: boolean, name: string) => {
    if (toggle.type === "flag" && toggle.key === COLLECTIONS_FLAG && !enabled) {
      ask({ kind: "collections_off" }, toggle, name)
    } else if (toggle.type === "flag" && toggle.key === AI_STOREFRONT_SEARCH_FLAG && enabled) {
      ask({ kind: "storefront_search_on" }, toggle, name)
    } else if (toggle.type === "feeds" && !enabled) {
      ask({ kind: "feeds_off" }, toggle, name)
    } else {
      call(toggle, enabled, name)
    }
  }

  const close = () => {
    setAsking(null)
    setHeld(null)
  }
  // Each question turns its switch the one way it asks about
  const answer = (enabled: boolean) => {
    if (held) {
      call(held.toggle, enabled, held.name)
    }
    close()
  }

  const busy =
    flag.isPending ||
    payments.isPending ||
    bank.isPending ||
    feeds.isPending ||
    automation.isPending

  const F = "settings.marketing.feeds.confirm.off"
  const confirm =
    asking?.kind === "collections_off" ? (
      <CollectionsOffConfirm
        onConfirm={() => {
          answer(false)
        }}
        onCancel={close}
      />
    ) : asking?.kind === "storefront_search_on" ? (
      <AiStorefrontSearchConfirm
        onConfirm={() => {
          answer(true)
        }}
        onCancel={close}
      />
    ) : asking?.kind === "feeds_off" ? (
      <ConfirmDialog
        open
        onOpenChange={(open) => {
          if (!open) {
            close()
          }
        }}
        title={t(`${F}.title`)}
        description={t(`${F}.description`)}
        confirmLabel={t(`${F}.action`)}
        destructive
        onConfirm={() => {
          answer(false)
        }}
      />
    ) : null

  return { run, pending: (toggle) => busy && sameToggle(toggle, last), confirm }
}
