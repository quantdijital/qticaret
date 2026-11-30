"use client"

import { startTransition, useActionState, useEffect, useRef, useState } from "react"
import type {
  ActionResult,
  FormAction,
  ForeignAddressStepView,
  ForeignAddressValues,
  SavedForeignAddressView,
} from "@qticaret/ui"
import {
  FOREIGN_ADDRESS_MAX,
  FOREIGN_FIELD_OF_ERROR,
  firstForeignProblem,
  type ForeignAddressField,
} from "@qticaret/ui/lib/foreign-address"
import { SelectField, TextField } from "./fields"
import { SavedAddressPicker } from "./SavedAddressPicker"

const INITIAL: ActionResult = { ok: false, error: null }

export interface ForeignAddressWords {
  contact: string
  delivery: string
  deliveryNote?: string
  email: string
  emailHint: string
  phone: string
  phoneHint: string
  phonePlaceholder: string
  firstName: string
  lastName: string
  country: string
  countryPlaceholder: string
  line1: string
  line1Hint: string
  line2: string
  city: string
  province: string
  postalCode: string
  turkeyQuestion: string
  turkeyLink: string
  /** The saved addresses picker's heading; none: no picker. */
  saved?: string
  submit: string
  saving: string
  errors: Record<string, string>
  fallback: string
}

const LEGEND = "mb-4 text-md font-extrabold tracking-[-0.01em]"

/**
 * A delivery abroad (docs/24 §3 D1): the contact first, then the name,
 * the country among the shop's abroad, the address lines, city, state and
 * postal code typed as the country writes them; no Turkish lists, no ID
 * number. A delivery in Turkey is the Turkish store's (in lira): a link
 * under the country says so. Checked in the browser by the action's own
 * rules (`@qticaret/ui/lib/foreign-address`), the refusal under its field.
 */
export function ForeignAddressForm({
  step,
  save,
  words,
  withEmail = true,
  idPrefix = "",
  addressId,
}: {
  step: ForeignAddressStepView
  save: FormAction
  words: ForeignAddressWords
  withEmail?: boolean
  /** Before every field's id: several forms on one page (the address book's). */
  idPrefix?: string
  /** A saved address being changed: sent as `id`. */
  addressId?: string
}) {
  const [state, dispatch, pending] = useActionState(save, INITIAL)
  const [local, setLocal] = useState<{ field: ForeignAddressField; error: string } | null>(null)
  const [edited, setEdited] = useState(false)
  // A saved address picked: its values fill the fields, drawn again from them
  const [picked, setPicked] = useState<{ id: string; values: ForeignAddressValues } | null>(null)
  const form = useRef<HTMLFormElement>(null)
  const countries = step.countries.map((option) => option.value)
  const saved = step.saved ?? []

  const served =
    state.error && !edited
      ? { field: FOREIGN_FIELD_OF_ERROR[state.error] ?? null, error: state.error }
      : null
  const problem = local ?? served
  const message = problem ? (words.errors[problem.error] ?? words.fallback) : null
  const errorOf = (field: ForeignAddressField) => (problem?.field === field ? message : null)

  useEffect(() => {
    const field = served?.field
    if (field) {
      form.current?.querySelector<HTMLElement>(`[name="${field}"]`)?.focus()
    }
  }, [served?.field, state])

  const pick = ({ id, values }: SavedForeignAddressView) => {
    // The e-mail typed stays: a saved address carries none of its own
    const typed = form.current?.querySelector<HTMLInputElement>('[name="email"]')?.value
    setPicked({ id, values: { ...values, email: typed ?? step.values.email } })
    setLocal(null)
    setEdited(true)
  }

  const v = picked?.values ?? step.values
  return (
    <form
      ref={form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        const found = firstForeignProblem(
          Object.fromEntries(
            [...data.entries()].map(([key, value]) => [key, typeof value === "string" ? value : ""])
          ),
          countries
        )
        setLocal(found)
        setEdited(false)
        if (found) {
          event.currentTarget.querySelector<HTMLElement>(`[name="${found.field}"]`)?.focus()
          return
        }
        startTransition(() => {
          dispatch(data)
        })
      }}
      onChange={() => {
        setLocal(null)
        setEdited(true)
      }}
      className="flex flex-col gap-8"
    >
      {addressId && <input type="hidden" name="id" value={addressId} />}
      {saved.length > 0 && words.saved && (
        <SavedAddressPicker
          heading={words.saved}
          saved={saved}
          picked={picked?.id ?? null}
          onPick={pick}
          legendClassName={LEGEND}
        />
      )}
      <fieldset key={`contact-${picked?.id ?? ""}`} className="grid gap-4 sm:grid-cols-2">
        <legend className={LEGEND}>{words.contact}</legend>
        {withEmail && (
          <TextField
            id={`${idPrefix}email`}
            name="email"
            type="email"
            label={words.email}
            hint={words.emailHint}
            error={errorOf("email")}
            autoComplete="email"
            inputMode="email"
            required
            maxLength={254}
            defaultValue={v.email}
          />
        )}
        <TextField
          id={`${idPrefix}phone`}
          name="phone"
          type="tel"
          label={words.phone}
          placeholder={words.phonePlaceholder}
          hint={words.phoneHint}
          error={errorOf("phone")}
          autoComplete="tel"
          inputMode="tel"
          required
          maxLength={24}
          defaultValue={v.phone}
        />
      </fieldset>
      <fieldset key={`delivery-${picked?.id ?? ""}`} className="grid gap-4 sm:grid-cols-2">
        <legend className={LEGEND}>{words.delivery}</legend>
        {words.deliveryNote && (
          <p className="-mt-2 text-sm text-text-2 sm:col-span-2">{words.deliveryNote}</p>
        )}
        <TextField
          id={`${idPrefix}first_name`}
          name="first_name"
          label={words.firstName}
          error={errorOf("first_name")}
          autoComplete="given-name"
          required
          maxLength={FOREIGN_ADDRESS_MAX.name}
          defaultValue={v.first_name}
        />
        <TextField
          id={`${idPrefix}last_name`}
          name="last_name"
          label={words.lastName}
          error={errorOf("last_name")}
          autoComplete="family-name"
          required
          maxLength={FOREIGN_ADDRESS_MAX.name}
          defaultValue={v.last_name}
        />
        <div className="flex flex-col gap-2 sm:col-span-2">
          <SelectField
            id={`${idPrefix}country`}
            name="country"
            label={words.country}
            autoComplete="country"
            error={errorOf("country")}
            required
            defaultValue={v.country}
          >
            <option value="" disabled>
              {words.countryPlaceholder}
            </option>
            {step.countries.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </SelectField>
          <p className="text-sm text-text-2">
            {words.turkeyQuestion}{" "}
            <a
              href={step.turkeyPath}
              hrefLang="tr"
              className="font-semibold underline underline-offset-4"
            >
              {words.turkeyLink}
            </a>
          </p>
        </div>
        <TextField
          id={`${idPrefix}address_1`}
          name="address_1"
          label={words.line1}
          hint={words.line1Hint}
          error={errorOf("address_1")}
          autoComplete="address-line1"
          required
          minLength={3}
          maxLength={FOREIGN_ADDRESS_MAX.address_1}
          defaultValue={v.address_1}
          className="sm:col-span-2"
        />
        <TextField
          id={`${idPrefix}address_2`}
          name="address_2"
          label={words.line2}
          error={errorOf("address_2")}
          autoComplete="address-line2"
          maxLength={FOREIGN_ADDRESS_MAX.address_2}
          defaultValue={v.address_2}
          className="sm:col-span-2"
        />
        <TextField
          id={`${idPrefix}city`}
          name="city"
          label={words.city}
          error={errorOf("city")}
          autoComplete="address-level2"
          required
          maxLength={FOREIGN_ADDRESS_MAX.city}
          defaultValue={v.city}
        />
        <TextField
          id={`${idPrefix}province`}
          name="province"
          label={words.province}
          error={errorOf("province")}
          autoComplete="address-level1"
          maxLength={FOREIGN_ADDRESS_MAX.province}
          defaultValue={v.province}
        />
        <TextField
          id={`${idPrefix}postal_code`}
          name="postal_code"
          label={words.postalCode}
          error={errorOf("postal_code")}
          autoComplete="postal-code"
          required
          maxLength={FOREIGN_ADDRESS_MAX.postal_code}
          defaultValue={v.postal_code}
        />
      </fieldset>
      <div className="flex flex-col gap-3">
        {problem?.field === null && (
          <p role="alert" className="text-sm font-semibold text-error">
            {message}
          </p>
        )}
        <p role="status" className="sr-only">
          {message}
        </p>
        <button
          type="submit"
          disabled={pending}
          aria-busy={pending || undefined}
          className="gf-btn w-full sm:w-auto sm:self-start"
        >
          {pending ? words.saving : words.submit}
        </button>
      </div>
    </form>
  )
}
