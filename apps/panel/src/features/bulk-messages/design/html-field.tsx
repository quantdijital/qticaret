import { useTranslation } from "react-i18next"
import { Field } from "@qticaret/admin-ui/patterns/form-section"
import { Textarea } from "@qticaret/admin-ui/ui/textarea"
import { blockProblem } from "./model"
import type { DesignBlock } from "./model"
import { Note } from "./fields"

const D = "bulkMessages.design"

/**
 * The HTML block's settings (docs/27, HTML bloğu): the code in a monospace
 * box and a short warning. The server cleans it (allow list) at save and
 * at send; the live preview beside shows what is left.
 */
export function HtmlField({
  block,
  onChange,
}: {
  block: Extract<DesignBlock, { kind: "html" }>
  onChange: (next: DesignBlock) => void
}) {
  const { t } = useTranslation()
  const problem = blockProblem(block)
  return (
    <div className="flex flex-col gap-3">
      <Note>{t(`${D}.notes.html`)}</Note>
      <Field
        label={t(`${D}.fields.html`)}
        htmlFor="design-html-code"
        hint={t(`${D}.fields.htmlHint`)}
        error={problem ? t(`${D}.problems.${problem}`) : undefined}
      >
        <Textarea
          id="design-html-code"
          value={block.code}
          rows={12}
          spellCheck={false}
          className="font-mono text-xs"
          placeholder={t(`${D}.examples.html`)}
          aria-invalid={problem ? true : undefined}
          onChange={(event) => {
            onChange({ ...block, code: event.target.value })
          }}
        />
      </Field>
    </div>
  )
}
