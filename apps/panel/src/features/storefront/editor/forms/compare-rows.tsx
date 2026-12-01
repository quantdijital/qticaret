import { useTranslation } from "react-i18next"
import { ToggleGroup, ToggleGroupItem } from "@qticaret/admin-ui/ui/toggle-group"
import { ListFooter } from "@/features/settings/components/storefront-rows"
import { COMPARE_CELLS, COMPARE_LIMITS as C } from "@qticaret/types"
import type { CompareCellKind } from "@qticaret/types"
import type {
  CompareCell,
  CompareColumn,
  CompareGroup,
  CompareRow,
} from "@/features/storefront/api/layout"
import type { SectionProblems } from "@/features/storefront/layout/problems"
import { TextField } from "./fields"
import { RowCard } from "./marketing-fields"
import { PREVIEW_IDS } from "./preview-fields"
import { useProblemText } from "./problem-text"

const S = "storefront.editor.compareTable"

/** One answer: yes, no, soon or the shop's own short words, the words' field while chosen. */
function CellField({
  id,
  column,
  cell,
  error,
  onCell,
}: {
  id: string
  column: string
  cell: CompareCell
  error: string | undefined
  onCell: (cell: CompareCell) => void
}) {
  const { t } = useTranslation()
  return (
    <div id={id} className="flex flex-col gap-2">
      <span className="text-sm font-medium">{column}</span>
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        aria-label={column}
        value={cell.kind}
        onValueChange={(next) => {
          if (next) {
            onCell({ kind: next as CompareCellKind, text: next === "text" ? cell.text : null })
          }
        }}
      >
        {COMPARE_CELLS.map((kind) => (
          <ToggleGroupItem key={kind} value={kind}>
            {t(`${S}.cells.${kind}`)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {cell.kind === "text" && (
        <TextField
          id={`${id}-text`}
          label={t(`${S}.cellText`, { column })}
          value={cell.text}
          max={C.cell}
          tokens
          error={error}
          onChange={(text) => {
            onCell({ kind: "text", text })
          }}
        />
      )}
    </div>
  )
}

/**
 * One group's rows: each row's name and short hint, then an answer per
 * column in the columns' order (a column added later reads "no" until
 * set). Twenty rows a group at most, sixty in the table.
 */
export function GroupRows({
  sectionId,
  group,
  index,
  columns,
  total,
  problems,
  onGroup,
}: {
  sectionId: string
  group: CompareGroup
  index: number
  columns: readonly CompareColumn[]
  /** Rows in the whole table, every group's together. */
  total: number
  problems: SectionProblems
  onGroup: (group: CompareGroup, field?: string) => void
}) {
  const { t } = useTranslation()
  const problem = useProblemText()
  const at = `groups.${String(index)}`
  const setRows = (rows: CompareRow[], field?: string) => {
    onGroup({ ...group, rows }, field)
  }
  const blank = (): CompareRow => ({
    label: "",
    hint: null,
    cells: columns.map(() => ({ kind: "no", text: null })),
  })
  return (
    <>
      <ol aria-label={t(`${S}.rows`)} className="flex flex-col gap-3">
        {group.rows.map((row, r) => {
          const place = `${at}.rows.${String(r)}`
          const setRow = (next: Partial<CompareRow>, field: string) => {
            setRows(
              group.rows.map((each, other) => (other === r ? { ...each, ...next } : each)),
              `rows.${String(r)}.${field}`
            )
          }
          const name = t(`${S}.row`, { number: r + 1 })
          return (
            <RowCard key={r} items={group.rows} index={r} name={name} min={1} onItems={setRows}>
              <TextField
                id={PREVIEW_IDS.text(sectionId, `${place}.label`)}
                label={t(`${S}.label`)}
                value={row.label}
                max={C.label}
                tokens
                error={problem(problems[`${place}.label`], C.label)}
                onChange={(label) => {
                  setRow({ label: label ?? "" }, "label")
                }}
              />
              <TextField
                id={PREVIEW_IDS.text(sectionId, `${place}.hint`)}
                label={t(`${S}.rowHint`)}
                value={row.hint}
                max={C.hint}
                tokens
                error={problem(problems[`${place}.hint`], C.hint)}
                onChange={(hint) => {
                  setRow({ hint }, "hint")
                }}
              />
              {columns.map((column, c) => (
                <CellField
                  key={c}
                  id={PREVIEW_IDS.text(sectionId, `${place}.cells.${String(c)}`)}
                  column={column.name || t(`${S}.column`, { number: c + 1 })}
                  cell={row.cells[c] ?? { kind: "no", text: null }}
                  error={problem(problems[`${place}.cells.${String(c)}`], C.cell)}
                  onCell={(cell) => {
                    const cells = columns.map((_, other): CompareCell =>
                      other === c ? cell : (row.cells[other] ?? { kind: "no", text: null })
                    )
                    setRow({ cells }, `cells.${String(c)}`)
                  }}
                />
              ))}
            </RowCard>
          )
        })}
      </ol>
      <ListFooter
        label={t(`${S}.addRow`)}
        hint={t(`${S}.rowsHint`, { max: C.rows.max, total: C.total_rows })}
        full={group.rows.length >= C.rows.max || total >= C.total_rows}
        onAdd={() => {
          setRows([...group.rows, blank()])
        }}
      />
    </>
  )
}
