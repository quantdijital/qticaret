import { useQuery } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { Field } from "@qticaret/admin-ui/patterns/form-section"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@qticaret/admin-ui/ui/select"
import { termsQuery } from "@/features/content/api/terms"

const S = "storefront.editor.postsCategory"
/** The select's value for "every post" (a category id never reads so). */
const EVERY = "all"

/**
 * Which posts the section lists (satış sitesi planı e): every post, or
 * one blog category's (a "Referanslar" category's case studies). The
 * blog's first fifty categories by name; a category deleted since reads
 * as every post on the storefront.
 */
export function PostCategoryField({
  id,
  value,
  onChange,
}: {
  id: string
  value: string | null
  onChange: (categoryId: string | null) => void
}) {
  const { t } = useTranslation()
  const categories = useQuery(termsQuery({ kind: "category", q: "", page: 0 }))
  const terms = categories.data?.terms ?? []
  const gone = value !== null && !terms.some((term) => term.id === value)
  return (
    <Field label={t(`${S}.label`)} term={t(`${S}.term`)} hint={t(`${S}.hint`)} htmlFor={id}>
      <Select
        value={value ?? EVERY}
        onValueChange={(next) => {
          onChange(next === EVERY ? null : next)
        }}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={EVERY}>{t(`${S}.all`)}</SelectItem>
          {gone && <SelectItem value={value}>{t(`${S}.gone`)}</SelectItem>}
          {terms.map((term) => (
            <SelectItem key={term.id} value={term.id}>
              {term.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  )
}
