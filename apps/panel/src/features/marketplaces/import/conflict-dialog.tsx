import { useQuery } from "@tanstack/react-query"
import { CircleAlert } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { FormDialog } from "@qticaret/admin-ui/patterns/form-dialog"
import { SearchPicker } from "@qticaret/admin-ui/patterns/search-picker"
import type { PickerOption } from "@qticaret/admin-ui/patterns/search-picker"
import { Button } from "@qticaret/admin-ui/ui/button"
import { DialogBody } from "@qticaret/admin-ui/ui/dialog"
import type { MarketplaceChannel } from "@/features/marketplaces/channels"
import { ChoiceList } from "@/features/marketplaces/import/choice-list"
import { useDecideItems } from "@/features/marketplaces/import/import-api"
import type { ImportAction, ImportItem } from "@/features/marketplaces/import/import-api"

import { matchedProducts, reasonKey } from "@/features/marketplaces/import/import-model"
import { productNamesQuery, searchProducts } from "@/features/promotions/api/scope-options"
import { errorText } from "@/lib/errors"

const M = "marketplaces.import.conflict"

/**
 * "Çöz": a conflict's reason in plain words and the three ways out: link
 * it to one of our products (those its variants matched offered first,
 * any other found by search), open it as a new product anyway, or skip
 * it. One item at a time; the server matches the variants.
 */
export function ConflictDialog({
  channel,
  runId,
  item,
  onClose,
}: {
  channel: MarketplaceChannel
  runId: string
  item: ImportItem | null
  onClose: () => void
}) {
  const { t } = useTranslation()
  const decide = useDecideItems(channel, runId)
  const matched = item ? matchedProducts(item) : []
  const known = item?.target_product_id ? [item.target_product_id, ...matched] : matched
  const names = useQuery(productNamesQuery([...new Set(known)]))
  const [choice, setChoice] = useState<ImportAction>(
    item?.action ?? (matched.length > 0 ? "link" : "create")
  )
  const [picked, setPickedState] = useState<PickerOption | null>(null)
  // Saving is live once a choice was made here
  const [touched, setTouched] = useState(false)
  const choose = (next: ImportAction) => {
    setChoice(next)
    setTouched(true)
  }
  const setPicked = (next: PickerOption | null) => {
    setPickedState(next)
    setTouched(true)
  }
  const current = item?.target_product_id
    ? names.data?.find((product) => product.id === item.target_product_id)
    : undefined
  const target = picked ?? (current ? { id: current.id, label: current.title } : null)
  const suggestions = (names.data ?? []).filter((product) => matched.includes(product.id))

  const submit = () => {
    if (!item || (choice === "link" && !target)) {
      return
    }
    decide.mutate(
      {
        ids: [item.id],
        action: choice,
        ...(choice === "link" && target ? { target_product_id: target.id } : {}),
      },
      {
        onSuccess: () => {
          toast.success(t(`${M}.saved.${choice}`))
          onClose()
        },
      }
    )
  }

  return (
    <FormDialog
      open={item !== null}
      onOpenChange={(open) => {
        if (!open) {
          onClose()
        }
      }}
      title={t(`${M}.title`)}
      description={item?.title ?? ""}
      // An undecided conflict's preselected choice is a proposal the shop may save as it is
      dirty={touched || item?.action === null}
      saving={decide.isPending}
      canSubmit={choice !== "link" || target !== null}
      submitLabel={t(`${M}.submit`)}
      onSubmit={submit}
    >
      {item ? (
        <DialogBody>
          <p
            className="flex items-start gap-2 rounded-md bg-warning-soft px-3 py-2 text-sm text-warning-text"
            data-testid="conflict-reason"
          >
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            {t(reasonKey(item.reason_code))}
          </p>
          <ChoiceList
            label={t(`${M}.choiceLabel`)}
            value={choice}
            onChange={choose}
            choices={[
              {
                value: "link",
                label: t(`${M}.link`),
                hint: t(`${M}.linkHint`),
                extra: (
                  <div className="flex flex-col gap-2">
                    {suggestions.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs text-muted-foreground">{t(`${M}.suggested`)}</span>
                        {suggestions.map((product) => (
                          <Button
                            key={product.id}
                            type="button"
                            size="sm"
                            variant={target?.id === product.id ? "default" : "outline"}
                            onClick={() => {
                              setPicked({ id: product.id, label: product.title })
                            }}
                          >
                            {product.title}
                          </Button>
                        ))}
                      </div>
                    ) : null}
                    <SearchPicker
                      id="import-conflict-target"
                      label={t(`${M}.target`)}
                      value={target}
                      onChange={setPicked}
                      search={searchProducts}
                      queryKey={["marketplaces", "import", "product-search"]}
                      placeholder={t(`${M}.targetPlaceholder`)}
                      empty={t(`${M}.noProducts`)}
                      className="w-full max-w-none"
                    />
                  </div>
                ),
              },
              { value: "create", label: t(`${M}.create`), hint: t(`${M}.createHint`) },
              { value: "skip", label: t(`${M}.skip`), hint: t(`${M}.skipHint`) },
            ]}
          />
          {decide.isError ? (
            <p className="text-sm text-destructive-text" role="alert">
              {errorText(t, decide.error)}
            </p>
          ) : null}
        </DialogBody>
      ) : null}
    </FormDialog>
  )
}
