import { zodResolver } from "@hookform/resolvers/zod"
import { useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { Field, FormSection } from "@qticaret/admin-ui/patterns/form-section"
import { LeaveGuard } from "@qticaret/admin-ui/patterns/leave-guard"
import { Input } from "@qticaret/admin-ui/ui/input"
import { useAccountActions } from "@/features/settings/account-actions"
import {
  AccountAlert,
  AccountFooter,
  SecretField,
} from "@/features/settings/components/account-form"
import {
  n11FormSchema,
  n11FormValues,
  n11SaveBody,
  n11SecretsRequired,
} from "@/features/marketplaces/account-n11"
import type { N11Account, N11FormValues } from "@/features/marketplaces/account-n11"

const NS = "marketplaces"
const A = `${NS}.n11.account`

/**
 * The shop's own N11 account, as n11 Satıcı Paneli > Hesabım > API
 * Hesapları shows it: the app key and the app secret. N11 is asked with
 * them before anything is saved; neither is shown again. With them, what
 * every listing takes: the shipment template's name and the days to ship.
 */
export function N11AccountForm({
  account,
  keyConfigured,
}: {
  account: N11Account | undefined
  keyConfigured: boolean
}) {
  const { t } = useTranslation()
  const name = "N11"
  const actions = useAccountActions("n11", name, NS)
  const form = useForm<N11FormValues>({
    resolver: zodResolver(n11FormSchema(account)),
    defaultValues: n11FormValues(account),
  })
  const { errors, isDirty } = form.formState
  const state = account?.state ?? "not_configured"
  const locked = !keyConfigured || actions.busy
  const message = (key: string | undefined) => (key ? t(key, { name }) : undefined)
  const required = n11SecretsRequired(account)

  return (
    <form
      noValidate
      className="flex flex-col gap-8"
      onSubmit={(event) => {
        event.preventDefault()
        void form.handleSubmit((values) => actions.submit(n11SaveBody(values)))()
      }}
    >
      <LeaveGuard when={isDirty && !actions.save.isPending} />
      <AccountAlert provider="n11" state={state} keyConfigured={keyConfigured} ns={NS} />
      <FormSection title={t(`${A}.title`)} description={t(`${A}.description`)}>
        <fieldset disabled={locked} className="grid min-w-0 gap-5 sm:grid-cols-2">
          <SecretField
            id="n11-app-key"
            label={t(`${A}.appKey`)}
            name={name}
            kept={account?.secrets["app_key"] === true && !required}
            error={message(errors.app_key?.message)}
            registration={form.register("app_key")}
          />
          <SecretField
            id="n11-app-secret"
            label={t(`${A}.appSecret`)}
            name={name}
            kept={account?.secrets["app_secret"] === true && !required}
            error={message(errors.app_secret?.message)}
            registration={form.register("app_secret")}
          />
          <Field
            label={t(`${A}.shipmentTemplate`)}
            htmlFor="n11-shipment-template"
            hint={t(`${A}.shipmentTemplateHint`)}
            error={message(errors.shipment_template?.message)}
          >
            <Input
              id="n11-shipment-template"
              autoComplete="off"
              maxLength={100}
              placeholder={t(`${A}.shipmentTemplatePlaceholder`)}
              {...form.register("shipment_template")}
            />
          </Field>
          <Field
            label={t(`${A}.preparingDays`)}
            htmlFor="n11-preparing-days"
            hint={t(`${A}.preparingDaysHint`)}
            error={message(errors.preparing_days?.message)}
          >
            <Input
              id="n11-preparing-days"
              autoComplete="off"
              inputMode="numeric"
              maxLength={2}
              placeholder="3"
              {...form.register("preparing_days")}
            />
          </Field>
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
