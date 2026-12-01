import { zodResolver } from "@hookform/resolvers/zod"
import { useQuery } from "@tanstack/react-query"
import { useForm, useWatch } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { FormDialog } from "@qticaret/admin-ui/patterns/form-dialog"
import { Field } from "@qticaret/admin-ui/patterns/form-section"
import { SearchPicker } from "@qticaret/admin-ui/patterns/search-picker"
import { ErrorState, LoadingRows } from "@qticaret/admin-ui/patterns/states"
import { DialogBody } from "@qticaret/admin-ui/ui/dialog"
import { templatesQuery } from "@/features/attributes/api"
import { categoryTreeQuery } from "@/features/categories/api/categories"
import { matchingCategories } from "@/features/categories/tree"
import { searchCategories, attributesQuery, useSaveMapping } from "@/features/marketplaces/api"
import type { MarketplaceChannel, MarketplaceMapping } from "@/features/marketplaces/api"
import { AttributeBindingRow } from "@/features/marketplaces/components/attribute-binding-row"
import {
  attributeMapOf,
  bindingKey,
  bindingsOf,
  emptyBinding,
  mappingFormSchema,
  missingRequired,
  ourAttributesOf,
} from "@/features/marketplaces/mapping"
import type { MappingForm } from "@/features/marketplaces/mapping"
import { errorText } from "@/lib/errors"

/**
 * One of our categories mapped to a Trendyol leaf (docs/entegrasyonlar/
 * pazaryeri.md §10 step 2): ours on the left, Trendyol's searched by
 * path, then its attributes, required ones first, each bound to one of
 * our attributes or a fixed value. A required one left unbound shows red;
 * saving is still allowed, the list says what is missing.
 */
export function MappingDialog({
  channel,
  mapping,
  taken,
  onClose,
}: {
  /** The mapping edited; null for a new one. */
  channel: MarketplaceChannel
  mapping: MarketplaceMapping | null
  /** Our categories mapped already: not offered again. */
  taken: ReadonlySet<string>
  onClose: () => void
}) {
  const { t } = useTranslation()
  const M = `marketplaces.${channel}.mapping`
  const save = useSaveMapping(channel)
  const tree = useQuery(categoryTreeQuery())
  const templates = useQuery(templatesQuery())
  const form = useForm<MappingForm>({
    resolver: zodResolver(mappingFormSchema),
    defaultValues: {
      category_id: mapping?.category_id ?? "",
      remote_id: mapping?.remote_category_id ?? null,
      remote_path: mapping?.remote_category?.path ?? "",
      bindings: bindingsOf(mapping?.attribute_map ?? {}),
    },
  })
  const [categoryId, remoteId, remotePath, bindings] = useWatch({
    control: form.control,
    name: ["category_id", "remote_id", "remote_path", "bindings"],
  })
  const attributes = useQuery(attributesQuery(channel, remoteId))
  const ours = ourAttributesOf(templates.data ?? [])
  const sorted = [...(attributes.data ?? [])].sort(
    (a, b) => Number(b.required) - Number(a.required)
  )
  const missing = new Set(missingRequired(sorted, bindings))
  const { errors, isDirty } = form.formState
  const categories = tree.data ?? []
  const ourName = categories.find((category) => category.id === categoryId)?.name ?? ""

  const submit = form.handleSubmit(async (values) => {
    if (values.remote_id === null) {
      return
    }
    try {
      await save.mutateAsync({
        categoryId: values.category_id,
        body: {
          remote_category_id: values.remote_id,
          attribute_map: attributeMapOf(values.bindings),
        },
      })
      toast.success(t(`${M}.saved`))
      onClose()
    } catch (error) {
      toast.error(errorText(t, error))
    }
  })

  return (
    <FormDialog
      open
      onOpenChange={(open) => {
        if (!open) {
          onClose()
        }
      }}
      title={t(mapping ? `${M}.editTitle` : `${M}.addTitle`)}
      description={t(`${M}.description`)}
      size="lg"
      pane="fixed"
      dirty={isDirty}
      saving={save.isPending}
      onSubmit={() => void submit()}
    >
      <DialogBody className="flex flex-col gap-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label={t(`${M}.ours`)}
            htmlFor="mapping-ours"
            error={errors.category_id?.message ? t(errors.category_id.message) : undefined}
          >
            <SearchPicker
              id="mapping-ours"
              value={categoryId ? { id: categoryId, label: ourName || categoryId } : null}
              disabled={mapping !== null}
              onChange={(choice) => {
                form.setValue("category_id", choice?.id ?? "", { shouldDirty: true })
              }}
              search={(q) =>
                Promise.resolve(
                  (q.trim() ? matchingCategories(categories, q) : categories)
                    .filter((category) => !taken.has(category.id))
                    .slice(0, 30)
                    .map((category) => ({ id: category.id, label: category.name }))
                )
              }
              queryKey={["marketplaces", channel, "our-categories", categories.length]}
              placeholder={t(`${M}.oursPick`)}
              empty={t(`${M}.oursNone`)}
              className="w-full sm:max-w-none"
            />
          </Field>
          <Field
            label={t(`${M}.remote`)}
            htmlFor="mapping-remote"
            hint={t(`${M}.remoteHint`)}
            // The form schema names Trendyol's texts; every channel has the same keys
            error={
              errors.remote_id?.message
                ? t(
                    errors.remote_id.message.replace(
                      "marketplaces.trendyol.",
                      `marketplaces.${channel}.`
                    )
                  )
                : undefined
            }
          >
            <SearchPicker
              id="mapping-remote"
              value={remoteId !== null ? { id: remoteId, label: remotePath } : null}
              onChange={(choice) => {
                form.setValue("remote_id", choice ? choice.id : null, { shouldDirty: true })
                form.setValue("remote_path", choice?.label ?? "")
                // Another category has other attributes: the bindings start over
                form.setValue("bindings", {}, { shouldDirty: true })
              }}
              search={async (q) =>
                (await searchCategories(channel, q)).map((category) => ({
                  id: category.remote_id,
                  label: category.path,
                }))
              }
              queryKey={["marketplaces", channel, "remote-categories"]}
              placeholder={t(`${M}.remotePick`)}
              empty={t(`${M}.remoteNone`)}
              className="w-full sm:max-w-none"
            />
          </Field>
        </div>
        {remoteId === null ? (
          <p className="text-sm text-muted-foreground">{t(`${M}.pickFirst`)}</p>
        ) : attributes.isError ? (
          <ErrorState
            text={errorText(t, attributes.error)}
            onRetry={() => void attributes.refetch()}
          />
        ) : !attributes.data ? (
          <LoadingRows rows={4} />
        ) : sorted.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t(`${M}.noAttributes`)}</p>
        ) : (
          <section className="flex flex-col gap-3" aria-labelledby="mapping-attributes">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 id="mapping-attributes" className="text-sm font-semibold">
                {t(`${M}.attributes`)}
              </h3>
              <span
                className={
                  missing.size > 0
                    ? "text-[13px] text-destructive-text"
                    : "text-[13px] text-muted-foreground"
                }
              >
                {missing.size > 0
                  ? t(`${M}.missing`, { count: missing.size })
                  : t(`${M}.allRequired`)}
              </span>
            </div>
            <ul className="flex flex-col gap-3">
              {sorted.map((attribute) => {
                const key = bindingKey(attribute.id)
                return (
                  <AttributeBindingRow
                    key={attribute.id}
                    channel={channel}
                    attribute={attribute}
                    binding={bindings[key] ?? emptyBinding()}
                    ours={ours}
                    missing={missing.has(attribute.id)}
                    onChange={(next) => {
                      form.setValue(`bindings.${key}`, next, { shouldDirty: true })
                    }}
                  />
                )
              })}
            </ul>
          </section>
        )}
      </DialogBody>
    </FormDialog>
  )
}
