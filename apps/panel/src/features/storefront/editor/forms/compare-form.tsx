import { useTranslation } from "react-i18next"
import { ListFooter } from "@/features/settings/components/storefront-rows"
import { COMPARE_LIMITS as C } from "@qticaret/types"
import type {
  CompareCell,
  CompareColumn,
  CompareGroup,
  CompareTableSection,
} from "@/features/storefront/api/layout"
import { GroupRows } from "./compare-rows"
import { TextField } from "./fields"
import type { SectionFormProps } from "./form-props"
import { MarketingHeadFields, RowCard, RowSwitch } from "./marketing-fields"
import { PREVIEW_IDS } from "./preview-fields"
import { useProblemText } from "./problem-text"

const S = "storefront.editor.compareTable"

/**
 * The comparison table's content (satış sitesi planı b): the head, two
 * to four columns (one may be highlighted), then the groups of rows, each
 * with an optional name. Adding or removing a column adds or removes its
 * answer in every row, so the rows never fall out of step. The sticky
 * head and the stripes are in "Diziliş".
 */
export function CompareForm({
  section,
  problems,
  onChange,
}: SectionFormProps<CompareTableSection>) {
  const { t } = useTranslation()
  const problem = useProblemText()
  const total = section.groups.reduce((sum, group) => sum + group.rows.length, 0)
  /** New columns, each row's answers following them (`order`: each column's old place, -1 new). */
  const setColumns = (
    columns: CompareColumn[],
    order: readonly number[] | null,
    field?: string
  ) => {
    const groups =
      order === null
        ? section.groups
        : section.groups.map((group) => ({
            ...group,
            rows: group.rows.map((row) => ({
              ...row,
              cells: order.map((old): CompareCell => row.cells[old] ?? { kind: "no", text: null }),
            })),
          }))
    onChange({ ...section, columns, groups }, field)
  }
  const setGroups = (groups: CompareGroup[], field?: string) => {
    onChange({ ...section, groups }, field)
  }
  return (
    <div className="flex flex-col gap-5">
      <MarketingHeadFields
        section={section}
        words={S}
        limits={C}
        problems={problems}
        onChange={onChange}
      />
      <ol aria-label={t(`${S}.columns`)} className="flex flex-col gap-3">
        {section.columns.map((column, index) => {
          const at = `columns.${String(index)}`
          const name = t(`${S}.column`, { number: index + 1 })
          const setColumn = (next: Partial<CompareColumn>, field: string) => {
            setColumns(
              section.columns.map((each, other) => (other === index ? { ...each, ...next } : each)),
              null,
              `${at}.${field}`
            )
          }
          return (
            <RowCard
              key={index}
              items={section.columns}
              index={index}
              name={name}
              min={C.columns.min}
              onItems={(columns) => {
                // A move takes its answers along; a removal drops them
                setColumns(
                  columns,
                  columns.map((each) => section.columns.indexOf(each))
                )
              }}
            >
              <TextField
                id={PREVIEW_IDS.text(section.id, `${at}.name`)}
                label={name}
                value={column.name}
                max={C.column}
                tokens
                error={problem(problems[`${at}.name`], C.column)}
                onChange={(value) => {
                  setColumn({ name: value ?? "" }, "name")
                }}
              />
              <RowSwitch
                id={PREVIEW_IDS.text(section.id, `${at}.highlighted`)}
                label={t(`${S}.highlighted`)}
                checked={column.highlighted}
                onChange={(highlighted) => {
                  setColumn({ highlighted }, "highlighted")
                }}
              />
            </RowCard>
          )
        })}
      </ol>
      <ListFooter
        label={t(`${S}.addColumn`)}
        hint={t(`${S}.columnsHint`, { min: C.columns.min, max: C.columns.max })}
        full={section.columns.length >= C.columns.max}
        onAdd={() => {
          setColumns(
            [...section.columns, { name: "", highlighted: false }],
            [...section.columns.map((_, at) => at), -1]
          )
        }}
      />
      <ol aria-label={t(`${S}.groups`)} className="flex flex-col gap-3">
        {section.groups.map((group, index) => {
          const at = `groups.${String(index)}`
          const setGroup = (next: CompareGroup, field?: string) => {
            setGroups(
              section.groups.map((each, other) => (other === index ? next : each)),
              field && `${at}.${field}`
            )
          }
          return (
            <RowCard
              key={index}
              items={section.groups}
              index={index}
              name={t(`${S}.group`, { number: index + 1 })}
              min={C.groups.min}
              onItems={setGroups}
            >
              <TextField
                id={PREVIEW_IDS.text(section.id, `${at}.title`)}
                label={t(`${S}.groupTitle`)}
                hint={t(`${S}.groupTitleHint`)}
                value={group.title}
                max={C.group}
                tokens
                error={problem(problems[`${at}.title`], C.group)}
                onChange={(title) => {
                  setGroup({ ...group, title }, "title")
                }}
              />
              <GroupRows
                sectionId={section.id}
                group={group}
                index={index}
                columns={section.columns}
                total={total}
                problems={problems}
                onGroup={setGroup}
              />
            </RowCard>
          )
        })}
      </ol>
      <ListFooter
        label={t(`${S}.addGroup`)}
        hint={t(`${S}.groupsHint`, { max: C.groups.max })}
        full={section.groups.length >= C.groups.max || total >= C.total_rows}
        onAdd={() => {
          setGroups([
            ...section.groups,
            {
              title: null,
              rows: [
                {
                  label: "",
                  hint: null,
                  cells: section.columns.map(() => ({ kind: "no", text: null })),
                },
              ],
            },
          ])
        }}
      />
    </div>
  )
}
