import { zodResolver } from "@hookform/resolvers/zod"
import { Controller, useForm, useWatch } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { Field, FormSection } from "@qticaret/admin-ui/patterns/form-section"
import { LeaveGuard } from "@qticaret/admin-ui/patterns/leave-guard"
import { Input } from "@qticaret/admin-ui/ui/input"
import { Switch } from "@qticaret/admin-ui/ui/switch"
import { useAccountActions } from "@/features/settings/account-actions"
import {
  AccountAlert,
  AccountFooter,
  SecretField,
} from "@/features/settings/components/account-form"
import {
  trendyolFormSchema,
  trendyolFormValues,
  trendyolSaveBody,
  trendyolSecretsRequired,
} from "@/features/marketplaces/account"
import type { TrendyolAccount, TrendyolFormValues } from "@/features/marketplaces/account"

const NS = "marketplaces"
const A = `${NS}.trendyol.account`

/**
 * The shop's own Trendyol account (adr/0092 §6), as Trendyol's Satıcı
 * Paneli > Hesap Bilgilerim > Entegrasyon Bilgileri shows it: the seller
 * number, the API key and the secret. Trendyol is asked with them before
 * anything is saved; the secrets are never shown again.
 */
export function TrendyolAccountForm({
  account,
  keyConfigured,
}: {
  account: TrendyolAccount | undefined
  keyConfigured: boolean
}) {
  const { t } = useTranslation()
  const name = "Trendyol"
  const actions = useAccountActions("trendyol", name, NS)
  const form = useForm<TrendyolFormValues>({
    resolver: zodResolver(trendyolFormSchema(account)),
    defaultValues: trendyolFormValues(account),
  })
  const { errors, isDirty } = form.formState
  const state = account?.state ?? "not_configured"
  const locked = !keyConfigured || actions.busy
  const message = (key: string | undefined) => (key ? t(key, { name }) : undefined)
  const [sellerId, testMode] = useWatch({ control: form.control, name: ["seller_id", "test_mode"] })
  const required = trendyolSecretsRequired(account, { seller_id: sellerId, test_mode: testMode })

  return (
    <form
      noValidate
      className="flex flex-col gap-8"
      onSubmit={(event) => {
        event.preventDefault()
        void form.handleSubmit((values) => actions.submit(trendyolSaveBody(values)))()
      }}
    >
      <LeaveGuard when={isDirty && !actions.save.isPending} />
      <AccountAlert provider="trendyol" state={state} keyConfigured={keyConfigured} ns={NS} />
      <FormSection title={t(`${A}.title`)} description={t(`${A}.description`)}>
        <fieldset disabled={locked} className="grid min-w-0 gap-5 sm:grid-cols-2">
          <Field
            label={t(`${A}.sellerId`)}
            htmlFor="trendyol-seller-id"
            hint={t(`${A}.sellerIdHint`)}
            error={message(errors.seller_id?.message)}
            className="sm:col-span-2"
          >
            <Input
              id="trendyol-seller-id"
              autoComplete="off"
              inputMode="numeric"
              maxLength={15}
              placeholder={t(`${A}.sellerIdPlaceholder`)}
              {...form.register("seller_id")}
            />
          </Field>
          <SecretField
            id="trendyol-api-key"
            label={t(`${A}.apiKey`)}
            name={name}
            kept={account?.secrets["api_key"] === true && !required}
            error={message(errors.api_key?.message)}
            registration={form.register("api_key")}
          />
          <SecretField
            id="trendyol-api-secret"
            label={t(`${A}.apiSecret`)}
            name={name}
            kept={account?.secrets["api_secret"] === true && !required}
            error={message(errors.api_secret?.message)}
            registration={form.register("api_secret")}
          />
        </fieldset>
        <fieldset disabled={locked} className="mt-5 flex min-w-0 items-start justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-0.5">
            <label htmlFor="trendyol-test-mode" className="text-sm font-medium">
              {t(`${A}.testMode`)}
            </label>
            <span id="trendyol-test-mode-hint" className="text-[13px] text-muted-foreground">
              {t(`${A}.testModeHint`)}
            </span>
          </div>
          <Controller
            control={form.control}
            name="test_mode"
            render={({ field }) => (
              <Switch
                id="trendyol-test-mode"
                aria-describedby="trendyol-test-mode-hint"
                checked={field.value}
                onCheckedChange={field.onChange}
              />
            )}
          />
        </fieldset>
      </FormSection>
      <AccountFooter
        actions={actions}
        name={name}
        state={state}
        dirty={isDirty}
        keyConfigured={keyConfigured}
      />
    </form>
  )
}
