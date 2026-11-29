import { Flag } from "lucide-react"
import { ChoiceRow, FieldError } from "./fields"

export interface ResidencyWords {
  residencyTitle: string
  /** Why it is asked, in a line under the title. */
  residencyNote: string
  citizenQuestion: string
  residentQuestion: string
  yes: string
  no: string
}

/** The refusals that belong to the declaration. */
export const RESIDENCY_ERRORS = [
  "checkout.residency_required",
  "international.residency_required",
  "international.resident_in_lira",
]

function Question({
  name,
  legend,
  words,
}: {
  name: string
  legend: string
  words: ResidencyWords
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-semibold">{legend}</legend>
      <div className="grid grid-cols-2 gap-3">
        <ChoiceRow name={name} value="yes" required>
          {words.yes}
        </ChoiceRow>
        <ChoiceRow name={name} value="no" required>
          {words.no}
        </ChoiceRow>
      </div>
    </fieldset>
  )
}

/**
 * The buyer's citizenship and residence (docs/24 D1-6), asked before
 * paying a foreign-currency cart that holds a service: two yes/no
 * questions, never pre-answered. The storefront sends them to the cart's
 * own route; a resident Turkish citizen is told to pay in lira.
 */
export function ResidencyDeclaration({
  message,
  words,
}: {
  message: string | null
  words: ResidencyWords
}) {
  return (
    <div
      role="group"
      aria-labelledby="ikamet-baslik"
      aria-describedby="ikamet-hata"
      className="flex flex-col gap-4 rounded-media bg-highlight-soft p-4 sm:p-5"
    >
      <p id="ikamet-baslik" className="flex items-center gap-2 text-md font-extrabold">
        <Flag className="size-5 shrink-0" aria-hidden="true" strokeWidth={1.75} />
        {words.residencyTitle}
      </p>
      <p className="-mt-2 text-sm text-text-2">{words.residencyNote}</p>
      <Question name="turkish_citizen" legend={words.citizenQuestion} words={words} />
      <Question name="resident_in_turkey" legend={words.residentQuestion} words={words} />
      <FieldError id="ikamet-hata" message={message} />
    </div>
  )
}
