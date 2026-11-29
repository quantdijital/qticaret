import { useQuery, useQueryClient } from "@tanstack/react-query"
import { getRouteApi } from "@tanstack/react-router"
import { Eye, FileText, Loader2, Send } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { ConfirmDialog } from "@qticaret/admin-ui/patterns/confirm-dialog"
import { PageColumn, PageGrid } from "@qticaret/admin-ui/patterns/page-grid"
import { PageHeader } from "@qticaret/admin-ui/patterns/page-header"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { ErrorState, LoadingRows } from "@qticaret/admin-ui/patterns/states"
import { Button } from "@qticaret/admin-ui/ui/button"
import { ToggleGroup, ToggleGroupItem } from "@qticaret/admin-ui/ui/toggle-group"
import { useCan } from "@/features/auth/api/staff"
import {
  legalKindQuery,
  legalStarterQuery,
  usePreviewLegal,
  usePublishLegal,
  useResetLegalDraft,
  useSaveLegalDraft,
} from "@/features/legal/api"
import type { LegalDetail, LegalKind, LegalLocale } from "@/features/legal/api"
import { LegalEditorCard } from "@/features/legal/components/legal-editor-card"
import { LegalPreviewDialog } from "@/features/legal/components/legal-preview-dialog"
import { TokensCard, VersionsCard } from "@/features/legal/components/legal-side-cards"
import { LegalStateCard } from "@/features/legal/components/legal-state-card"
import { LegalTranslationTab } from "@/features/legal/components/legal-translation-tab"
import { errorText } from "@/lib/errors"

const L = "settings.legal"
const route = getRouteApi("/_auth/settings/legal/$kind")

/** A kind with no text yet: start from the platform's starter, or from nothing. */
function StartCard({ kind }: { kind: LegalKind }) {
  const { t } = useTranslation()
  const can = useCan("legalTexts")
  const client = useQueryClient()
  const reset = useResetLegalDraft(kind)
  const save = useSaveLegalDraft(kind)
  const busy = reset.isPending || save.isPending
  const onError = (failure: unknown) => toast.error(errorText(t, failure))
  return (
    <SectionCard title={t(`${L}.start.title`)} description={t(`${L}.start.text`)}>
      {can ? (
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={busy}
            onClick={() => {
              reset.mutate("starter", { onError })
            }}
          >
            {reset.isPending ? <Loader2 className="animate-spin" /> : <FileText />}
            {t(`${L}.start.starter`)}
          </Button>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => {
              // The starter's title, the text left to write
              void client.query(legalStarterQuery(kind)).then(({ starter }) => {
                save.mutate(
                  { title: starter.title, body: { type: "doc", content: [{ type: "paragraph" }] } },
                  { onError }
                )
              }, onError)
            }}
          >
            {t(`${L}.start.blank`)}
          </Button>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t(`${L}.start.readOnly`)}</p>
      )}
    </SectionCard>
  )
}

/** The page's own actions: see the text as customers will, and publish the draft. */
function Actions({ detail }: { detail: LegalDetail }) {
  const { t } = useTranslation()
  const can = useCan("legalTexts")
  const publish = usePublishLegal(detail.kind)
  const preview = usePreviewLegal(detail.kind)
  const [asking, setAsking] = useState(false)
  const shown = detail.draft ?? detail.published
  if (!shown || !can) {
    return null
  }
  return (
    <>
      <Button
        variant="outline"
        disabled={preview.isPending}
        onClick={() => {
          preview.mutate(shown.body, { onError: (failure) => toast.error(errorText(t, failure)) })
        }}
      >
        {preview.isPending ? <Loader2 className="animate-spin" /> : <Eye />}
        {t(`${L}.actions.preview`)}
      </Button>
      {detail.draft ? (
        <Button
          disabled={publish.isPending}
          onClick={() => {
            setAsking(true)
          }}
        >
          {publish.isPending ? <Loader2 className="animate-spin" /> : <Send />}
          {t(`${L}.actions.publish`)}
        </Button>
      ) : null}
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={t(`${L}.publish.title`, { version: detail.draft?.version ?? 0 })}
        description={t(`${L}.publish.text`)}
        confirmLabel={t(`${L}.actions.publish`)}
        onConfirm={() => {
          setAsking(false)
          publish.mutate(undefined, {
            onSuccess: () => toast.success(t(`${L}.publish.done`)),
            onError: (failure) => toast.error(errorText(t, failure)),
          })
        }}
      />
      {preview.data ? (
        <LegalPreviewDialog
          title={shown.title}
          html={preview.data}
          onClose={() => {
            preview.reset()
          }}
        />
      ) : null}
    </>
  )
}

/** "Türkçe | English": the Turkish text in force, or its English translation (docs/24 E1). */
function LanguageSwitch({
  locale,
  disabled,
  onChange,
}: {
  locale: LegalLocale | null
  /** The Turkish editor holds unsaved changes, which switching would drop. */
  disabled: boolean
  onChange: (locale: LegalLocale | null) => void
}) {
  const { t } = useTranslation()
  return (
    <ToggleGroup
      type="single"
      size="sm"
      variant="outline"
      className="self-start"
      disabled={disabled}
      aria-label={t(`${L}.translation.tabs.label`)}
      value={locale ?? "tr"}
      onValueChange={(next) => {
        if (next) {
          onChange(next === "en" ? "en" : null)
        }
      }}
    >
      {(["tr", "en"] as const).map((code) => (
        <ToggleGroupItem
          key={code}
          value={code}
          className="px-3 text-xs data-[state=on]:bg-accent data-[state=on]:text-accent-foreground"
        >
          {t(`${L}.translation.tabs.${code}`)}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

/**
 * One legal text (F13.1): which version is in force and whether a draft
 * waits, the draft or published text in the editor, the tokens it may
 * use, every version published. Publishing makes the draft the text in
 * force; it is never changed again (adr/0041 §1). "Türkçe | English"
 * switches to the text in English (docs/24 E1), which translates the
 * Turkish version in force.
 */
export function LegalKindPage() {
  const { t } = useTranslation()
  const { kind } = route.useParams()
  const query = useQuery(legalKindQuery(kind as LegalKind))
  // The editor's unsaved changes, which dropping or restarting the draft would lose
  const [dirty, setDirty] = useState(false)
  const [locale, setLocale] = useState<LegalLocale | null>(null)
  const back = { to: "/settings/legal", label: t(`${L}.title`) }
  const detail = query.data
  if (query.isError) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t(`${L}.kinds.${kind}.name`)} back={back} />
        <ErrorState text={errorText(t, query.error)} onRetry={() => void query.refetch()} />
      </div>
    )
  }
  const shown = detail?.draft ?? detail?.published ?? null
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t(`${L}.kinds.${kind}.name`)}
        description={t(`${L}.kinds.${kind}.description`)}
        back={back}
        action={detail && !locale ? <Actions detail={detail} /> : undefined}
      />
      <LanguageSwitch locale={locale} disabled={dirty} onChange={setLocale} />
      {locale ? (
        <PageGrid>
          <PageColumn span={8}>
            <LegalTranslationTab kind={kind as LegalKind} locale={locale} />
          </PageColumn>
          <PageColumn span={4}>
            <TokensCard kind={kind as LegalKind} />
          </PageColumn>
        </PageGrid>
      ) : !detail ? (
        <LoadingRows rows={4} />
      ) : !shown ? (
        // Nothing to edit yet: tokens and versions come with the first draft
        <StartCard kind={detail.kind} />
      ) : (
        <>
          <LegalStateCard detail={detail} dirty={dirty} />
          <PageGrid>
            <PageColumn span={8}>
              <LegalEditorCard
                key={`${shown.id}-${shown.updated_at}`}
                kind={detail.kind}
                stored={shown}
                isDraft={detail.draft !== null}
                onDirtyChange={setDirty}
              />
            </PageColumn>
            <PageColumn span={4}>
              <TokensCard kind={detail.kind} />
              <VersionsCard history={detail.history} />
            </PageColumn>
          </PageGrid>
        </>
      )}
    </div>
  )
}
