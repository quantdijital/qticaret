import type { TFunction } from "i18next"
import { useTranslation } from "react-i18next"
import type { AuditEntry } from "@/features/settings/api/audit"
import type { Line } from "./facts"
import { CARD_PROVIDER } from "./readers"

const H = "extensions.sheet.historyActions"

/** A line's words (its key under `extensions.`). */
export function useLineText(): (line: Line | string | undefined) => string {
  const { t } = useTranslation()
  return (line) =>
    line === undefined
      ? ""
      : typeof line === "string"
        ? line
        : t(`extensions.${line.key}`, line.values ?? {})
}

/** An entry's needed one in words: "Önce Dijital ve hizmet ürünleri açılmalı". */
export function useRequiresText(): (requires: string | undefined) => string | null {
  const { t } = useTranslation()
  return (requires) =>
    !requires
      ? null
      : requires === CARD_PROVIDER
        ? t("extensions.requiresCard")
        : t("extensions.requires", { name: t(`extensions.items.${requires}.name`) })
}

/** An audit entry's action in words: saved, removed, tested, on, off, changed. */
export function historyAction(entry: AuditEntry, t: TFunction): string {
  const enabled = (entry.changes?.["enabled"] as { after?: unknown } | undefined)?.after
  const key = entry.action.startsWith("DELETE")
    ? "removed"
    : entry.action.endsWith("/check")
      ? "checked"
      : entry.resource_type === "integration_credentials"
        ? "saved"
        : enabled === true
          ? "turnedOn"
          : enabled === false
            ? "turnedOff"
            : "changed"
  const action = t(`${H}.${key}`)
  return entry.outcome !== null && entry.outcome >= 400 ? t(`${H}.refused`, { action }) : action
}
