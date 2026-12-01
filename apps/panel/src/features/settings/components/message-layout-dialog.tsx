import { useQuery } from "@tanstack/react-query"
import { Info, LayoutTemplate, RotateCcw, TriangleAlert } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { FormDialog } from "@qticaret/admin-ui/patterns/form-dialog"
import { Alert, AlertDescription } from "@qticaret/admin-ui/ui/alert"
import { Button } from "@qticaret/admin-ui/ui/button"
import { DialogBody } from "@qticaret/admin-ui/ui/dialog"
import { DesignEditor } from "@/features/bulk-messages/design/design-editor"
import { messageBlockAi } from "@/features/bulk-messages/design/block-ai-target"
import {
  designReady,
  liveState,
  previewDesign,
  useRestingContent,
} from "@/features/bulk-messages/design/use-live-render"
import type { LiveRenderState } from "@/features/bulk-messages/design/use-live-render"
import type { EmailDesign } from "@/features/bulk-messages/design/model"
import { useCan } from "@/features/auth/api/staff"
import { bodyRenderQuery, useSaveMessageBody } from "@/features/settings/api/customer-messages"
import type { CustomerMessage, MessageLocale } from "@/features/settings/api/customer-messages"
import {
  TRANSACTIONAL_ADDABLE,
  layoutTokens,
  starterLayout,
} from "@/features/settings/message-layout"
import { errorText } from "@/lib/errors"
import { CustomerMessagePreview } from "./customer-message-preview"

const C = "settings.notifications.customer.layout"
const NAMES = "settings.notifications.templates.names"

/** The layout as the server draws it, as typed: the canvas's drawing (docs/27 M3). */
function useLayoutRender(
  message: CustomerMessage,
  design: EmailDesign | null,
  locale: MessageLocale
): LiveRenderState {
  const content = design
    ? JSON.stringify({ body: previewDesign(design), ...(locale ? { locale } : {}) })
    : null
  const asked = useRestingContent(content)
  const query = useQuery({
    ...bodyRenderQuery(message.name, asked ?? ""),
    enabled: design !== null && asked !== null,
  })
  return liveState(design !== null, content, asked, query)
}

/**
 * An order e-mail's layout in blocks (docs/27 M3, işlem gövdeleri), in a
 * language: the campaign's editor, the message's own parts (the order's
 * lines, the tracking) as system blocks that move but never go, nothing
 * commercial to add. Until the shop starts, the e-mail keeps its classic
 * layout; "Varsayılana dön" brings it back. Its words stay in the
 * message's own dialog.
 */
export function MessageLayoutDialog({
  message,
  locale = null,
  onClose,
}: {
  message: CustomerMessage & { body: NonNullable<CustomerMessage["body"]> }
  locale?: MessageLocale
  onClose: () => void
}) {
  const { t } = useTranslation()
  const editable = useCan("settings")
  const save = useSaveMessageBody(message.name, locale)
  const saved = message.body.design
  const [design, setDesign] = useState<EmailDesign | null>(saved)
  const dirty = JSON.stringify(design) !== JSON.stringify(saved)
  const live = useLayoutRender(message, design, locale)
  const submit = () => {
    save.mutate(design, {
      onSuccess: ({ warnings }) => {
        toast.success(t(`${C}.saved`))
        // Kept all the same: words like "indirim" are a hint, not proof of an advert
        if (warnings?.includes("commercial_words")) {
          toast.warning(t(`${C}.commercialWords`))
        }
        // PR #584 (D1): a link away from the shop in an e-mail its domain signs
        if (warnings?.includes("external_link")) {
          toast.warning(t(`${C}.externalLink`))
        }
        onClose()
      },
    })
  }
  const canSubmit = editable && (design === null || designReady(design))
  return (
    <FormDialog
      open
      onOpenChange={(open) => {
        if (!open) {
          onClose()
        }
      }}
      size="xl"
      pane="fixed"
      title={`${t(`${NAMES}.${message.name}`)} · ${t(`${C}.title`)}`}
      description={t(`${C}.description`)}
      dirty={dirty}
      saving={save.isPending}
      canSubmit={canSubmit}
      onSubmit={submit}
      footerStart={
        editable ? (
          <Button
            type="button"
            variant="ghost"
            disabled={design === null || save.isPending}
            onClick={() => {
              setDesign(null)
            }}
          >
            <RotateCcw />
            {t(`${C}.reset`)}
          </Button>
        ) : null
      }
    >
      <DialogBody>
        <div className="flex flex-col gap-4">
          {save.isError ? (
            <Alert variant="destructive">
              <AlertDescription>{errorText(t, save.error)}</AlertDescription>
            </Alert>
          ) : null}
          <Alert>
            <TriangleAlert aria-hidden="true" />
            <AlertDescription>{t(`${C}.noAds`)}</AlertDescription>
          </Alert>
          {design === null ? (
            <div className="grid min-w-0 gap-6 lg:grid-cols-2">
              <div className="flex flex-col items-start gap-3">
                <Alert>
                  <Info aria-hidden="true" />
                  <AlertDescription>{t(`${C}.classic`)}</AlertDescription>
                </Alert>
                {editable ? (
                  <Button
                    type="button"
                    onClick={() => {
                      setDesign(starterLayout(message.body.parts))
                    }}
                  >
                    <LayoutTemplate />
                    {t(`${C}.start`)}
                  </Button>
                ) : null}
              </div>
              {saved === null ? (
                <CustomerMessagePreview
                  message={message}
                  draft={{}}
                  editable={false}
                  valid
                  channel="email"
                  locale={locale}
                />
              ) : (
                <p className="text-[13px] text-muted-foreground">{t(`${C}.resetPending`)}</p>
              )}
            </div>
          ) : (
            <div className="min-w-0">
              <DesignEditor
                value={design}
                onChange={setDesign}
                addable={TRANSACTIONAL_ADDABLE}
                tokens={layoutTokens(message)}
                shopDetails={false}
                transactional
                ai={editable ? messageBlockAi(message.name, locale, dirty) : null}
                live={live}
                onSave={editable && canSubmit ? submit : undefined}
                saving={save.isPending}
              />
            </div>
          )}
        </div>
      </DialogBody>
    </FormDialog>
  )
}
